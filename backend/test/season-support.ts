import { inTx, type Db } from '../src/platform/db.ts';
import { ATTRIBUTES, recordAttributes, type AttributeValues } from '../src/modules/players/contract.ts';
import { createGrowthProfiles } from '../src/modules/academy/contract.ts';
import { advanceWeek, constant, drawCeiling, rating, type Athlete } from '../src/modules/academy/growth.ts';
import { generateUniverse, type UniverseConfig } from '../src/app/universe/generate.ts';
import { saveUniverse } from '../src/app/universe/save.ts';
import { levelOf, seedOf } from '../src/app/world/season-plan.ts';
import { turnSeason } from '../src/app/world/season.ts';
import { walkTo } from './support.ts';

/** Universo salvo com semente do mundo e perfis de crescimento, pronto para virar temporadas. */
export async function world(db: Db, config: UniverseConfig, seed: number) {
  const plan = generateUniverse(config, seed), saved = await saveUniverse(db, plan);
  await inTx(db, (tx) => createGrowthProfiles(tx, saved.universeId, config.startDay, plan.players.map((p, i) => ({
    playerId: saved.playerIds[i]!, seed: seedOf(String(seed), 'growth', `${p.fullName}|${p.birthDate}`), goalkeeper: p.position === 'GK',
  }))));
  return saved;
}

/**
 * Um ano de evolução pelo modelo real, gravado de uma vez em dezembro: 52 semanas por atleta sem os 365 dias do relógio.
 * O resto abaixo de um ponto se perde na virada do ano; minutos iguais para todos os que têm equipe.
 */
export async function develop(db: Db, universeId: string, year: number, minutes: number): Promise<void> {
  const { rows } = await db.query<{ player_id: string; age: number; team: boolean } & Record<string, unknown>>(
    `SELECT g.player_id, make_date($2, 1, 4) - p.birth_date age, EXISTS (SELECT 1 FROM academy.squad_member s WHERE s.player_id = p.id AND s.period @> make_date($2, 12, 1)) team,
       g.seed::float8 seed, g.goalkeeper, g.maturation_days "maturationDays", g.learning_days "learningDays", g.physical, g.technical, g.mental, g.longevity, top.ceiling::float8 ceiling, ${ATTRIBUTES.map((a) => `h.${a}`).join(', ')}
     FROM academy.growth_profile g JOIN players.player p ON p.id = g.player_id LEFT JOIN academy.growth_ceiling top ON top.player_id = g.player_id
     JOIN LATERAL (SELECT * FROM players.attribute_history h WHERE h.player_id = p.id ORDER BY effective_on DESC LIMIT 1) h ON true
     WHERE g.universe_id = $1 AND (p.retired_on IS NULL OR p.retired_on > make_date($2, 12, 1)) ORDER BY 1`, [universeId, year]);
  const first = Math.floor(Date.UTC(year, 0, 4) / 86_400_000 / 7);
  const ceilings: [string, number][] = [];
  const changes = rows.map((r) => {
    let values = Object.fromEntries(ATTRIBUTES.map((a) => [a, r[a]])) as AttributeValues, carry = constant(0);
    const athlete = r as unknown as Athlete;
    if (r['ceiling'] === null) { athlete.ceiling = drawCeiling(athlete, rating(values, athlete.goalkeeper), r.age); ceilings.push([r.player_id, athlete.ceiling]); }
    for (let w = 0; w < 52; w++)
      ({ values, carry } = advanceWeek(athlete, { ageDays: r.age + 7 * w, week: first + w, focus: 'balanced', intensity: r.team ? 50 : 0, minutes: r.team ? minutes : 0, environment: 1, motivation: 1 }, values, carry));
    return { playerId: r.player_id, values };
  });
  await db.query('INSERT INTO academy.growth_ceiling (universe_id, player_id, ceiling) SELECT $1, * FROM unnest($2::bigint[], $3::numeric[])', [universeId, ceilings.map((c) => c[0]), ceilings.map((c) => c[1])]);
  await inTx(db, (tx) => recordAttributes(tx, `${year}-12-01`, changes));
}

export const turn = (db: Db, universeId: string, day: string) => inTx(db, (tx) => turnSeason(tx, universeId, day));
/** Leva o relógio ao fim do ano, vira a temporada e entra no ano novo. */
export async function liveYear(db: Db, universeId: string, year: number, minutes = 45) {
  await develop(db, universeId, year, minutes);
  await walkTo(db, universeId, `${year}-12-31`);
  const from = performance.now(), summary = await turn(db, universeId, `${year}-12-31`), ms = Math.round(performance.now() - from);
  await walkTo(db, universeId, `${year + 1}-01-01`);
  return { summary, ms };
}

/** Retrato do universo em 1º de janeiro, para conferir por fora do código da virada. */
export async function census(db: Db, universeId: string, day: string) {
  const { rows } = await db.query<{ id: string; category: string | null; club: string | null; team: string | null; position: 'GK'; age: number; deals: number; wage: string | null; foreign: boolean } & Record<string, number>>(
    `SELECT p.id, t.category, c.name club, t.id team, p.position, (extract(year FROM $2::date) - extract(year FROM p.birth_date))::int age, c.country_id <> p.country_id "foreign", p.height_cm,
       (SELECT count(*)::int FROM contracts.contract k WHERE k.player_id = p.id AND k.period @> $2::date) deals,
       (SELECT k.wage_cents_month FROM contracts.contract k WHERE k.player_id = p.id AND k.club_id = c.id AND k.period @> $2::date) wage, h.*
     FROM players.player p LEFT JOIN academy.squad_member s ON s.player_id = p.id AND s.period @> $2::date
     LEFT JOIN clubs.team t ON t.id = s.team_id LEFT JOIN clubs.club c ON c.id = t.club_id
     JOIN LATERAL (SELECT ${ATTRIBUTES.join(', ')} FROM players.attribute_history h WHERE h.player_id = p.id AND h.effective_on <= $2::date ORDER BY effective_on DESC LIMIT 1) h ON true
     WHERE p.universe_id = $1 AND (p.retired_on IS NULL OR p.retired_on > $2::date) ORDER BY p.id`, [universeId, day]);
  return rows.map((r) => ({ ...r, wage: Number(r.wage ?? 0), height: r['height_cm']!, level: levelOf(r as never, r.position) }));
}
export const mean = (l: readonly number[]): number => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length);
