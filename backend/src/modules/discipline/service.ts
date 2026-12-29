import type { Tx } from '../../platform/db.ts';
import { publish } from '../../platform/events.ts';
import { conductOf, periodOf, type Regulation } from '../competitions/contract.ts';

/**
 * Fim do dia, com as partidas encerradas. Primeiro cumpre quem estava fora hoje, depois anota os cartões de hoje: a punição nunca vale para o próprio jogo.
 * Pode ser repetida: o que já foi anotado não é anotado de novo.
 */
export async function processCards(tx: Tx, universeId: string, day: string): Promise<void> {
  // Um jogo cumpre uma suspensão por atleta, a mais antiga.
  await tx.query(
    `UPDATE discipline.suspension s SET served_match_id = x.match_id FROM (
       SELECT DISTINCT ON (s.player_id, m.id) s.id, m.id match_id
       FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed'
       JOIN clubs.team t ON t.id IN (f.home_team_id, f.away_team_id)
       JOIN discipline.suspension s ON s.edition_id = f.edition_id AND s.served_match_id IS NULL
       JOIN contracts.contract c ON c.player_id = s.player_id AND c.club_id = t.club_id AND c.period @> $2::date
       JOIN matches.match om ON om.id = s.match_id JOIN calendar.fixture o ON o.id = om.fixture_id AND o.world_day < f.world_day
       WHERE f.universe_id = $1 AND f.world_day = $2 ORDER BY s.player_id, m.id, s.id) x WHERE x.id = s.id`, [universeId, day]);

  // player=N é a posição na lista da partida. O segundo amarelo do mesmo jogo vira vermelho, e então nenhum dos dois entra na série.
  const { rows } = await tx.query<{ match_id: string; edition_id: string; stage: string | null; regulation: Regulation | null; player_id: string; yellow: boolean; red: boolean }>(
    `SELECT m.id match_id, f.edition_id, f.stage, g.body regulation, l.player_id,
       bool_or(v.type = 'yellow_card') AND NOT bool_or(v.type = 'red_card' AND v.detail ~ 'reason=second_yellow') yellow, bool_or(v.type = 'red_card') red
     FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed'
     JOIN competitions.edition e ON e.id = f.edition_id LEFT JOIN competitions.regulation g ON g.id = e.regulation_id
     JOIN matches.match_event v ON v.match_id = m.id AND v.type IN ('yellow_card', 'red_card')
     JOIN matches.lineup l ON l.match_id = m.id AND l.side = v.side AND l.roster_index = substring(v.detail FROM '(?:^| )player=([0-9]{1,3})(?: |$)')::int
     WHERE f.universe_id = $1 AND f.world_day = $2 AND NOT EXISTS (SELECT 1 FROM discipline.booking b WHERE b.match_id = m.id)
     GROUP BY m.id, f.edition_id, f.stage, g.id, l.player_id ORDER BY m.id, l.player_id`, [universeId, day]);
  for (const r of rows) {
    const period = periodOf(r.regulation, r.stage);
    await tx.query('INSERT INTO discipline.booking (match_id, player_id, universe_id, edition_id, period, yellow, red) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [r.match_id, r.player_id, universeId, r.edition_id, period, r.yellow, r.red]);
    const causes: string[] = r.red ? ['red'] : [];
    if (r.yellow) {
      const { n } = (await tx.query<{ n: number }>('SELECT count(*)::int n FROM discipline.booking WHERE edition_id = $1 AND player_id = $2 AND period = $3 AND yellow', [r.edition_id, r.player_id, period])).rows[0]!;
      if (n % conductOf(r.regulation).yellows === 0) causes.push('yellows');
    }
    for (const cause of causes) {
      await tx.query('INSERT INTO discipline.suspension (match_id, player_id, cause, edition_id) VALUES ($1,$2,$3,$4)', [r.match_id, r.player_id, cause, r.edition_id]);
      await publish(tx, { type: 'discipline.player_suspended', version: 1, source: 'discipline', universeId, data: { playerId: r.player_id, matchId: r.match_id, editionId: r.edition_id, cause }, dedupeKey: `player-suspended:${r.match_id}:${r.player_id}:${cause}` });
    }
  }
}
