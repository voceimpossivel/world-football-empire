import type { Tx } from '../../platform/db.ts';
import type { Position } from '../universe/generate.ts';
import { listedReasonOf, recordListing, type ListingReason } from '../../modules/transfers/contract.ts';
import { compareText } from './season-plan.ts';
import { AMBITION, merit } from './ambition.ts';
import { marketClubs, marketPlayers } from './market.ts';
import type { MarketClub } from './market-rules.ts';

/**
 * Regra leve dos clubes da IA, uma vez por mês: o atleta que quer sair aparece como "à venda" (transfers.listing), com o motivo, e a pessoa vê o sinal na watchlist e na busca.
 * ambition: bem acima do que o clube merece (merit do nível menos a reputação passa de reach) e entre os melhores do elenco, acima da média do elenco;
 * minutes: entre os melhores do elenco, com pelo menos 8 jogos nos últimos 60 dias, e somou menos de 180 minutos neles (dois jogos inteiros). Jogo perdido por lesão não conta.
 * Poucos por clube, e sai da lista quando deixa de valer. Sem motivo em palavras e sem pedida menor: isso fica para depois.
 */
export const AI_LISTING = { perClub: 1, reach: 22, lookback: 60, minGames: 8, minutes: 180, topRank: 3, tiers: 10 } as const;

export interface AiPerson { level: number; seasonAge: number; position: Position }
/** games e minutes: jogos do período e minutos somados neles, sem os dias de lesão. tierLevel: média dos titulares (11 melhores) dos clubes de reputação maior no mesmo país, os AI_LISTING.tiers mais perto; nulo se não há clube maior. */
export interface AiForm { games: number; minutes: number; rank: number; tierLevel: number | null; reputation: number }

/** Por que está nesta regra hoje; null se não está. Função pura. */
export function aiListingReason(p: AiPerson, f: AiForm): ListingReason | null {
  const prime = p.seasonAge >= AMBITION.youngest && p.seasonAge <= AMBITION.prime + (p.position === 'GK' ? 3 : 0);
  // Ambição: seria titular num clube de um degrau acima, e é um dos melhores do próprio elenco.
  if (prime && f.rank <= AI_LISTING.topRank && f.tierLevel !== null && p.level >= f.tierLevel && merit(p.level) - f.reputation > AI_LISTING.reach) return 'ambition';
  if (f.rank <= AI_LISTING.topRank && f.games >= AI_LISTING.minGames && f.minutes < AI_LISTING.minutes) return 'minutes';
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
  const form = new Map((await tx.query<{ team: string; player: string; games: number; minutes: number }>(
    `SELECT p.team, s.player_id player, count(*)::int games, sum(coalesce(n.minutes, 0))::int minutes
     FROM unnest($1::bigint[]) p (team) JOIN calendar.team_day d ON d.team_id = p.team AND d.world_day >= $2::date - $3::int AND d.world_day < $2::date
     JOIN calendar.fixture f ON f.id = d.fixture_id JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed'
     JOIN academy.squad_member s ON s.team_id = p.team AND s.player_id = ANY($4::bigint[]) AND (s.period @> f.world_day) IS TRUE
     JOIN academy.match_minutes n ON n.match_id = m.id AND n.player_id = s.player_id
     WHERE NOT EXISTS (SELECT 1 FROM medical.injury i WHERE i.player_id = s.player_id AND i.injured_on < f.world_day AND (i.returned_on IS NULL OR i.returned_on > f.world_day))
     GROUP BY p.team, s.player_id`, [teams, u.day, AI_LISTING.lookback, players.map((x) => x.id)])).rows.map((r) => [`${r.team}:${r.player}`, r] as const));
  // Titulares de cada clube (11 melhores) e os clubes de cada país, para medir o degrau de cima.
  const everyone = [...(await marketClubs(tx, u.id, false)).values()].filter((c) => c.teams.has('men_first'));
  const all = await marketPlayers(tx, u.id, u.day, null, everyone.map((c) => c.id));
  const starters = new Map<string, number>();
  for (const c of everyone) {
    const levels = all.filter((p) => p.clubId === c.id && p.category === 'men_first').map((p) => p.level).sort((a, b) => b - a).slice(0, 11);
    if (levels.length) starters.set(c.id, levels.reduce((s, x) => s + x, 0) / levels.length);
  }
  const tierOf = (c: MarketClub): number | null => {
    const above = everyone.filter((x) => x.country === c.country && x.reputation > c.reputation && starters.has(x.id)).sort((a, b) => a.reputation - b.reputation || compareText(a.name, b.name)).slice(0, AI_LISTING.tiers);
    return above.length ? above.reduce((s, x) => s + starters.get(x.id)!, 0) / above.length : null;
  };
  const listed = await listedReasonOf(tx, ids);
  for (const c of clubs) {
    const squad = players.filter((p) => p.clubId === c.id).sort((a, b) => b.level - a.level || compareText(a.key, b.key));
    if (!squad.length) continue;
    const tierLevel = tierOf(c), team = c.teams.get('men_first')!;
    const formOf = (p: (typeof squad)[number], rank: number): AiForm => { const r = form.get(`${team}:${p.id}`); return { games: r?.games ?? 0, minutes: r?.minutes ?? 0, rank, tierLevel, reputation: c.reputation }; };
    const now = listed.get(c.id) ?? new Map<string, ListingReason | null>();
    let count = 0;
    // Quem já está à venda continua enquanto a regra valer (até o limite); o resto sai da lista.
    for (const [i, p] of squad.entries()) {
      if (!now.has(p.id)) continue;
      const why = aiListingReason(p, formOf(p, i + 1));
      if (why && count < AI_LISTING.perClub) { count++; continue; }
      await recordListing(tx, { universeId: u.id, clubId: c.id, playerId: p.id, on: u.day, listed: false, reason: null }); out.unlisted++;
    }
    for (const [i, p] of squad.entries()) {
      if (count >= AI_LISTING.perClub || now.has(p.id)) continue;
      const why = aiListingReason(p, formOf(p, i + 1));
      if (!why) continue;
      await recordListing(tx, { universeId: u.id, clubId: c.id, playerId: p.id, on: u.day, listed: true, reason: why }); out.listed++; count++;
    }
  }
  return out;
}
