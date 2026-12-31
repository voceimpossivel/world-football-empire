import type { Tx } from '../../platform/db.ts';
import { exitPromisesOf, grow, promisesOf, quarrelChance, quarrelsOf, recordQuarrel, recordUnrest, sidelinedOn, unrestOf } from '../../modules/squad/contract.ts';
import { Rng } from '../universe/rng.ts';
import { patience, stance } from './ambition.ts';
import { candidates, type Candidate } from './lineup.ts';
import { marketClubs, marketPlayers } from './market.ts';
import { usualWage } from './market-rules.ts';
import { moraleOn } from './morale.ts';
import { compareText } from './season-plan.ts';

/**
 * O vestiário, uma vez por semana, no profissional masculino dos clubes de pessoas. Primeiro cada atleta refaz a queixa dele; depois se sorteia, por nomes, se houve
 * briga. Quem está lesionado não reclama nem briga nesta semana, mas a queixa que tinha continua. Clube da IA não passa por aqui: os atletas dele já saem pela ambição.
 */
export async function unrestDay(tx: Tx, u: { id: string; day: string; seed: string }): Promise<{ felt: number; out: number; quarrels: number }> {
  const done = { felt: 0, out: 0, quarrels: 0 };
  if (new Date(`${u.day}T00:00:00Z`).getUTCDay() !== 1) return done;
  const all = await marketClubs(tx, u.id, false), clubs = [...all.values()].filter((c) => c.control === 'human' && c.teams.has('men_first')).sort((a, b) => compareText(a.name, b.name));
  if (!clubs.length) return done;
  const ids = clubs.map((c) => c.id), teams = clubs.map((c) => c.teams.get('men_first')!), year = Number(u.day.slice(0, 4));
  const squads = await candidates(tx, teams, u.day), morale = await moraleOn(tx, squads, u.day), players = await marketPlayers(tx, u.id, u.day, null, ids);
  const at = (l: readonly { clubId: string; playerId: string }[]) => new Map(l.map((x) => [`${x.clubId}/${x.playerId}`, x])) as Map<string, never>;
  const before: Map<string, Awaited<ReturnType<typeof unrestOf>>[number]> = at(await unrestOf(tx, ids, u.day)), exits: Map<string, Awaited<ReturnType<typeof exitPromisesOf>>[number]> = at(await exitPromisesOf(tx, ids, u.day));
  const aside: Map<string, Awaited<ReturnType<typeof sidelinedOn>>[number]> = at(await sidelinedOn(tx, ids, u.day)), promises = new Map((await promisesOf(tx, teams, u.day)).map((p) => [`${p.teamId}/${p.playerId}`, p]));
  // Proposta de clube maior que uma pessoa recusou; a mais nova de cada atleta.
  const refused = new Map((await tx.query<{ key: string; days: number }>(
    `SELECT n.seller_club_id || '/' || n.player_id "key", min($2::date - m.made_on)::int days FROM transfers.move m JOIN transfers.negotiation n ON n.id = m.negotiation_id
     JOIN clubs.club s ON s.id = n.seller_club_id JOIN clubs.club b ON b.id = n.buyer_club_id
     WHERE n.seller_club_id = ANY($1::bigint[]) AND m.kind = 'reject' AND m.side = 'seller' AND m.control = 'human' AND m.made_on BETWEEN $2::date - 56 AND $2::date AND b.reputation >= s.reputation + 4 GROUP BY 1`, [ids, u.day])).rows.map((r) => [r.key, r.days]));
  const recent = await quarrelsOf(tx, ids, u.day, 7);
  for (const c of clubs) {
    const team = c.teams.get('men_first')!, squad = players.filter((p) => p.clubId === c.id), men = squad.filter((p) => p.category === 'men_first').sort((a, b) => compareText(a.key, b.key)), stages = new Map<string, string>();
    for (const p of men) {
      const key = `${c.id}/${p.id}`, mood = morale.mood(team, p.id), was = before.get(key) ?? null, exit = exits.get(key), promise = promises.get(`${team}/${p.id}`);
      if (!mood) { if (was) await recordUnrest(tx, { ...was, universeId: u.id, week: u.day }); continue; }
      const now = grow(was, {
        gap: mood.expected - mood.share, games: mood.games, promisedDays: promise && ['key', 'regular'].includes(promise.role) ? promise.days : null, offerDays: refused.get(key) ?? null,
        paid: p.wage / usualWage(squad, 'men_first', p.level, p.seasonAge), ambition: stance(u.seed, year, p, c).reason === 'ambition', sidelined: aside.has(key),
        exit: exit ? (exit.until > u.day ? 'waiting' : 'broken') : null, calm: patience(u.seed, year, p.key),
      });
      if (!now.heat) continue;
      await recordUnrest(tx, { universeId: u.id, clubId: c.id, playerId: p.id, week: u.day, ...now });
      stages.set(p.id, now.stage);
      done.felt++; if (now.stage === 'wants_out') done.out++;
    }
    // Uma briga por vez: na semana seguinte a outra, ninguém se atreve.
    if (recent.some((q) => q.clubId === c.id)) continue;
    const fit = new Map(squads.get(team)!.map((x) => [x.playerId, x])), here = men.filter((p) => fit.has(p.id) && p.age >= 18 && !aside.has(`${c.id}/${p.id}`)), captain = morale.captain(team);
    const count = (s: string): number => [...stages.values()].filter((x) => x === s).length, mood = here.length ? morale.mood(team, here[0]!.id)! : null;
    const rng = new Rng(`${u.seed}/quarrel/${u.day}/${c.name}`);
    if (!mood || here.length < 2 || !rng.chance(quarrelChance(mood.team + mood.captain, count('wants_out'), count('complains'), captain?.leadership ?? 0))) continue;
    // Quem perde a calma mais fácil e quem está de moral baixa se envolve mais.
    const pick = (from: typeof here) => {
      const w = from.map((p) => (110 - fit.get(p.id)!.skills.composure) * (1 - .8 * morale.of(team, p.id)));
      let x = rng.unit() * w.reduce((a, b) => a + b, 0);
      return from[Math.max(0, w.findIndex((n) => (x -= n) < 0))]!;
    };
    const rebels = here.filter((p) => stages.get(p.id) === 'wants_out'), coach = rebels.length > 0 && rng.chance(.5), one = pick(coach ? rebels : here);
    await recordQuarrel(tx, { universeId: u.id, clubId: c.id, playerId: one.id, otherId: coach ? null : pick(here.filter((p) => p !== one)).id, on: u.day });
    done.quarrels++;
  }
  return done;
}

/** Quem a pessoa afastou, por equipe do profissional. Se o time ficaria sem gente para jogar, com um goleiro reserva e gente no banco, ninguém fica de fora. */
export async function benchedByClub(tx: Tx, squads: ReadonlyMap<string, readonly Candidate[]>, day: string): Promise<Map<string, ReadonlySet<string>>> {
  const teams = (await tx.query<{ id: string; club: string }>(`SELECT id, club_id club FROM clubs.team WHERE id = ANY($1::bigint[]) AND category = 'men_first' AND club_id IS NOT NULL`, [[...squads.keys()]])).rows;
  const aside = await sidelinedOn(tx, teams.map((t) => t.club), day), out = new Map<string, ReadonlySet<string>>();
  for (const t of teams) {
    const ids = new Set(aside.filter((a) => a.clubId === t.club).map((a) => a.playerId));
    if (!ids.size) continue;
    const left = squads.get(t.id)!.filter((c) => !ids.has(c.playerId));
    if (left.length >= 16 && left.some((c) => c.position === 'GK')) out.set(t.id, ids);
  }
  return out;
}
