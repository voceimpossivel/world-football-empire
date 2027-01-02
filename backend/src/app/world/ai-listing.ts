import type { Tx } from '../../platform/db.ts';
import type { Position } from '../universe/generate.ts';
import { listedOf, recordListing } from '../../modules/transfers/listing.ts';
import { compareText } from './season-plan.ts';
import { AMBITION, merit } from './ambition.ts';
import { marketClubs, marketPlayers } from './market.ts';

/**
 * Regra leve dos clubes da IA, uma vez por mês: o atleta que quer sair aparece como "à venda" (transfers.listing), e a pessoa vê o sinal na watchlist.
 * (a) ambição: está bem acima do que o clube merece (merit do nível menos a reputação do clube passa de AI_LISTING.reach) e é dos melhores do elenco;
 * (b) pouco jogo: nos últimos dois meses jogou como titular em pouco dos jogos, sendo dos melhores do elenco.
 * Poucos por clube, e sai da lista quando deixa de valer. Sem vestiário, sem motivo e sem pedida menor: isso fica para depois.
 */
export const AI_LISTING = { perClub: 1, reach: 22, lookback: 60, minGames: 8, starts: 1, topRank: 3, above: 5 } as const;

export type AiReason = 'ambition' | 'minutes';
export interface AiPerson { level: number; seasonAge: number; position: Position }
export interface AiForm { games: number; starts: number; rank: number; meanLevel: number; reputation: number }

/** Quem está nesta regra hoje, e por qual motivo; null se não está. Função pura: o mesmo resultado para o mesmo atleta e clube. */
export function aiListingReason(p: AiPerson, f: AiForm): AiReason | null {
  const prime = p.seasonAge >= AMBITION.youngest && p.seasonAge <= AMBITION.prime + (p.position === 'GK' ? 3 : 0);
  if (prime && f.rank <= AI_LISTING.topRank && p.level >= f.meanLevel + AI_LISTING.above && merit(p.level) - f.reputation > AI_LISTING.reach) return 'ambition';
  if (f.rank <= AI_LISTING.topRank && f.games >= AI_LISTING.minGames && f.starts <= AI_LISTING.starts) return 'minutes';
  return null;
}

/** Roda no primeiro dia de cada mês, depois das vendas do dia. Devolve quantos entraram e quantos saíram da lista. */
export async function aiListingDay(tx: Tx, u: { id: string; day: string }): Promise<{ listed: number; unlisted: number }> {
  const out = { listed: 0, unlisted: 0 };
  // Só para medir o antes: WFE_AI_LISTING=off desliga a regra no bench, sem mudar o resto do mundo.
  if (!u.day.endsWith('-01') || process.env.WFE_AI_LISTING === 'off') return out;
  const clubs = [...(await marketClubs(tx, u.id, false)).values()].filter((c) => c.control === 'ai' && c.teams.has('men_first') && !c.recovering);
  if (!clubs.length) return out;
  const ids = clubs.map((c) => c.id), teams = clubs.map((c) => c.teams.get('men_first')!);
  const players = (await marketPlayers(tx, u.id, u.day, null, ids)).filter((p) => p.category === 'men_first' && p.age >= 18);
  const form = new Map((await tx.query<{ team: string; player: string; games: number; starts: number }>(
    `SELECT p.team, s.player_id player, count(*)::int games, count(*) FILTER (WHERE coalesce(n.minutes, 0) >= 45)::int starts
     FROM unnest($1::bigint[]) p (team) JOIN calendar.team_day d ON d.team_id = p.team AND d.world_day >= $2::date - $3::int AND d.world_day < $2::date
     JOIN calendar.fixture f ON f.id = d.fixture_id JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed'
     JOIN academy.squad_member s ON s.team_id = p.team AND s.player_id = ANY($4::bigint[]) AND (s.period @> f.world_day) IS TRUE
     JOIN academy.match_minutes n ON n.match_id = m.id AND n.player_id = s.player_id
     GROUP BY p.team, s.player_id`, [teams, u.day, AI_LISTING.lookback, players.map((x) => x.id)])).rows.map((r) => [`${r.team}:${r.player}`, r] as const));
  const listed = await listedOf(tx, ids);
  for (const c of clubs) {
    const squad = players.filter((p) => p.clubId === c.id).sort((a, b) => b.level - a.level || compareText(a.key, b.key));
    if (!squad.length) continue;
    const meanLevel = squad.reduce((s, p) => s + p.level, 0) / squad.length, team = c.teams.get('men_first')!;
    const formOf = (p: (typeof squad)[number], rank: number): AiForm => { const r = form.get(`${team}:${p.id}`); return { games: r?.games ?? 0, starts: r?.starts ?? 0, rank, meanLevel, reputation: c.reputation }; };
    const now = listed.get(c.id) ?? new Map<string, string>();
    let count = 0;
    for (const [i, p] of squad.entries()) {
      const why = aiListingReason(p, formOf(p, i + 1));
      if (now.has(p.id)) {
        if (why && count < AI_LISTING.perClub) { count++; continue; }
        await recordListing(tx, { universeId: u.id, clubId: c.id, playerId: p.id, on: u.day, listed: false }); out.unlisted++;
      }
    }
    for (const [i, p] of squad.entries()) {
      if (count >= AI_LISTING.perClub || now.has(p.id)) continue;
      if (!aiListingReason(p, formOf(p, i + 1))) continue;
      await recordListing(tx, { universeId: u.id, clubId: c.id, playerId: p.id, on: u.day, listed: true }); out.listed++; count++;
    }
  }
  return out;
}
