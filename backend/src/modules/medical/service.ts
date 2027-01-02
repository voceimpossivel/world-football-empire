import type { Tx } from '../../platform/db.ts';
import { publishMany } from '../../platform/events.ts';
import { seedOf } from '../../platform/seed.ts';
import { loadsOn } from '../academy/contract.ts';
import { baseRisk, diagnose, FLOODED, SYNTHETIC, MAX_PAST_FACTOR, maxRisk, outlook, pastFactor, type InjuryType, type Outlook, type Past, ENGINE, FRIENDLY } from './risk.ts';
import { OUT } from './read.ts';

const uniform = (...key: string[]): number => seedOf(...key) / 2 ** 53;
const NEVER: Past = { recent: 0, lastReturn: null };

export interface InjuryDay {
  /** Atletas que passaram o dia fora: não jogaram nem treinaram. Quem se machucou hoje só entra amanhã. */
  absent: string[];
  injured: number; returned: number;
}
/**
 * Fecha o dia do departamento médico: sorteia quem se machucou com a carga de hoje e devolve quem estará bom amanhã.
 * inMatch: quem a partida já mostrou machucado; para eles só se sorteia o diagnóstico. careOf: o que o fisioterapeuta do clube poupa a cada um, de 0 a 1.
 * flooded e synthetic: partidas em campo alagado ou de grama sintética, onde o risco é maior.
 * Chamar dentro da transação que fecha o dia, com os minutos já registrados e antes de academy.processDay, que muda o cansaço usado aqui.
 * O sorteio sai da semente do universo, do dia e do nome com a data de nascimento: ids não entram. Repetir não muda nada.
 */
export async function processInjuries(tx: Tx, u: { id: string; day: string; seed: string }, inMatch: readonly string[] = [], careOf: (playerIds: readonly string[]) => Promise<ReadonlyMap<string, number>> = async () => new Map(), flooded: readonly string[] = [], synthetic: readonly string[] = [], friendly: readonly string[] = []): Promise<InjuryDay> {
  const absent = (await tx.query<{ id: string }>(`SELECT i.player_id id FROM medical.injury i WHERE i.universe_id = $1 AND ${OUT('$2::date')} ORDER BY 1`, [u.id, u.day])).rows.map((r) => r.id);
  const away = new Set(absent);
  // O sorteio vem primeiro: só quem se machucaria no pior caso precisa ter carga, cansaço e passado consultados.
  const luckOf = (key: string): number => uniform(u.seed, 'injury', u.day, key);
  const seen = new Set(inMatch), soaked = new Set(flooded), plastic = new Set(synthetic), worst = (soaked.size ? FLOODED : 1) * (plastic.size ? SYNTHETIC : 1);
  const friend = new Set(friendly), friendOf = (matchId: string | null): number => (matchId !== null && friend.has(matchId) ? FRIENDLY.risk : 1);
  const pitchOf = (matchId: string | null): number => matchId === null ? 1 : (soaked.has(matchId) ? FLOODED : 1) * (plastic.has(matchId) ? SYNTHETIC : 1);
  const hurtOnPitch = (key: string, id: string): boolean => seen.has(id) && luckOf(`${key}|knock`) < ENGINE;
  const near = (await loadsOn(tx, u.id, u.day, (key, minutes, id) => hurtOnPitch(key, id) || luckOf(key) < maxRisk(minutes) * worst * MAX_PAST_FACTOR))
    .filter((l) => !away.has(l.playerId)).map((l) => ({ ...l, risk: baseRisk(l) * pitchOf(l.matchId) * friendOf(l.matchId), luck: luckOf(l.key) })).filter((l) => hurtOnPitch(l.key, l.playerId) || l.luck < l.risk * MAX_PAST_FACTOR);
  const past = await pastOf(tx, near.map((n) => n.playerId), u.day), care = await careOf(near.map((n) => n.playerId));
  const hurt = near.flatMap((n) => {
    const before = past.get(n.playerId) ?? NEVER, origin = n.minutes > 0 || hurtOnPitch(n.key, n.playerId) ? 'match' as const : 'training' as const;
    return hurtOnPitch(n.key, n.playerId) || n.luck < n.risk * pastFactor(before, care.get(n.playerId)) ? [{ ...n, origin, ...diagnose(origin, before, (k) => uniform(u.seed, 'injury', u.day, n.key, k), care.get(n.playerId), friendOf(n.matchId) < 1 ? FRIENDLY.maxSeverity : undefined) }] : [];
  });
  const made = !hurt.length ? [] : (await tx.query<{ id: string; player_id: string; origin: string; type: string; severity: string; from: string; to: string }>(
    `INSERT INTO medical.injury (universe_id, player_id, origin, match_id, type, severity, recurrence, injured_on, expected_from, expected_to, heals_on)
     SELECT $1, p, o, m, t, s, r, $2::date, $2::date + 1 + f, $2::date + 1 + e, $2::date + 1 + d
     FROM unnest($3::bigint[], $4::text[], $5::bigint[], $6::text[], $7::text[], $8::boolean[], $9::int[], $10::int[], $11::int[]) WITH ORDINALITY x (p, o, m, t, s, r, f, e, d, n) ORDER BY n
     ON CONFLICT DO NOTHING RETURNING id, player_id, origin, type, severity, expected_from::text "from", expected_to::text "to"`,
    [u.id, u.day, hurt.map((h) => h.playerId), hurt.map((h) => h.origin), hurt.map((h) => h.matchId), hurt.map((h) => h.type), hurt.map((h) => h.severity),
      hurt.map((h) => h.recurrence), hurt.map((h) => h.expected[0]), hurt.map((h) => h.expected[1]), hurt.map((h) => h.daysOut)])).rows;
  const back = (await tx.query<{ id: string; player_id: string; on: string }>(
    `UPDATE medical.injury SET returned_on = heals_on WHERE universe_id = $1 AND returned_on IS NULL AND heals_on <= $2::date + 1 RETURNING id, player_id, returned_on::text "on"`, [u.id, u.day])).rows;
  const head = { version: 1, source: 'medical', universeId: u.id };
  await publishMany(tx, [
    ...made.map((i) => ({ ...head, type: 'medical.player_injured', dedupeKey: `injured:${i.id}`,
      data: { injuryId: i.id, playerId: i.player_id, origin: i.origin, type: i.type, severity: i.severity, injuredOn: u.day, expectedFrom: i.from, expectedTo: i.to } })),
    ...back.sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1)).map((i) => ({ ...head, type: 'medical.player_returned', dedupeKey: `returned:${i.id}`, data: { injuryId: i.id, playerId: i.player_id, returnedOn: i.on } })),
  ]);
  return { absent, injured: made.length, returned: back.length };
}

export async function outlooks(tx: Tx, people: readonly { playerId: string; ageDays: number; fatigue: number }[], day: string): Promise<Map<string, Outlook>> {
  const past = await pastOf(tx, people.map((p) => p.playerId), day);
  return new Map(people.map((p) => [p.playerId, outlook(p.ageDays, p.fatigue, past.get(p.playerId) ?? NEVER)]));
}

async function pastOf(tx: Tx, playerIds: string[], day: string): Promise<Map<string, Past>> {
  if (!playerIds.length) return new Map();
  const { rows } = await tx.query<{ id: string; recent: number; days: number; type: InjuryType }>(
    `SELECT DISTINCT ON (player_id) player_id id, $2::date - returned_on days, type, (count(*) FILTER (WHERE returned_on > $2::date - 365) OVER (PARTITION BY player_id))::int recent
     FROM medical.injury WHERE player_id = ANY($1) AND returned_on <= $2::date ORDER BY player_id, returned_on DESC`, [playerIds, day]);
  return new Map(rows.map((r) => [r.id, { recent: r.recent, lastReturn: { days: r.days, type: r.type } }]));
}

/** Dias que cada atleta passou fora, de from a to. Quem não faltou nenhum não aparece. */
export async function daysOut(tx: Tx, universeId: string, from: string, to: string): Promise<Map<string, number>> {
  const { rows } = await tx.query<{ id: string; n: number }>(
    `SELECT player_id id, sum(least(returned_on, $3::date + 1) - greatest(injured_on + 1, $2::date))::int n FROM medical.injury
     WHERE universe_id = $1 AND injured_on < $3::date AND (returned_on IS NULL OR returned_on > $2::date) GROUP BY 1 ORDER BY 1`, [universeId, from, to]);
  return new Map(rows.map((r) => [r.id, r.n]));
}
