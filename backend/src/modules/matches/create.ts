import { randomUUID } from 'node:crypto';
import type { Tx } from '../../platform/db.ts';
import { rulesVersion } from '../engine/contract.ts';

export interface LineupPlayer {
  playerId: string; maxSpeed: number; accel: number; stamina: number;
  /** De 0 a 1; altura em metros. O motor de regras 1 não os usa, mas ficam congelados do mesmo jeito. */
  skills: { strength: number; passing: number; dribbling: number; finishing: number; tackling: number; positioning: number; goalkeeping: number; composure: number; height: number };
  /** Moral de -1 a 1 e fôlego de 0 a 1. Sem eles, o motor usa o normal: 0 e 1. */
  morale?: number; condition?: number;
}
export interface NewMatch {
  fixtureId: string; seed: string; halfSeconds: number; maxSubstitutions: number; pitchLength: number; pitchWidth: number;
  /** Torcida: 1 casa cheia do mandante, 0 campo neutro, -1 torcida toda do visitante. */
  crowd?: number;
  /** Árbitro de vídeo, conforme o regulamento da competição. Sem isto, não há. */
  var?: boolean;
  /** Mandante e visitante: os onze titulares na ordem do motor, depois os reservas. */
  lineups: [LineupPlayer[], LineupPlayer[]];
  /** Ordens deixadas por quem administra a equipe ou pelo treinador da IA. Sem tick, entram no primeiro instante. */
  orders: [Orders | null, Orders | null];
}
/** userId nulo: o treinador da IA. */
export interface Orders { userId: string | null; commands: { type: number; a: number; b: number; tick?: number }[] }

/** Cria as partidas prontas para jogar, em lote. Quem chama garante que os jogos ainda não têm partida; o banco também recusa. Devolve a partida de cada jogo. */
export async function createMatches(tx: Tx, matches: NewMatch[]): Promise<Map<string, string>> {
  if (!matches.length) return new Map();
  const rules = await rulesVersion();
  const { rows } = await tx.query<{ id: string; fixture_id: string }>(
    `INSERT INTO matches.match (fixture_id, engine_rules_version, seed, half_seconds, max_substitutions, pitch_length_m, pitch_width_m, surface, crowd, var)
     SELECT x.f, $1, x.s, x.h, x.m, x.l, x.w, 'dry_grass', x.c, x.v FROM unnest($2::bigint[], $3::bigint[], $4::int[], $5::int[], $6::float8[], $7::float8[], $8::float8[], $9::boolean[]) WITH ORDINALITY x (f, s, h, m, l, w, c, v, n) ORDER BY n
     RETURNING id, fixture_id`,
    [rules, matches.map((m) => m.fixtureId), matches.map((m) => m.seed), matches.map((m) => m.halfSeconds), matches.map((m) => m.maxSubstitutions), matches.map((m) => m.pitchLength), matches.map((m) => m.pitchWidth), matches.map((m) => m.crowd ?? null), matches.map((m) => m.var ?? false)]);
  const id = new Map(rows.map((r) => [r.fixture_id, r.id]));
  const line = matches.flatMap((m) => m.lineups.flatMap((l, side) => l.map((p, i) => ({
    match_id: id.get(m.fixtureId)!, side, roster_index: i, player_id: p.playerId, max_speed: p.maxSpeed, accel: p.accel, stamina: p.stamina, morale: p.morale ?? null, condition: p.condition ?? null,
    ...Object.fromEntries(Object.entries(p.skills).map(([k, v]) => [k === 'height' ? 'height_m' : k, v])),
  }))));
  const cols = Object.keys(line[0]!).join(', '); // nomes vêm deste arquivo
  await tx.query(`INSERT INTO matches.lineup (${cols}) SELECT ${cols} FROM json_populate_recordset(NULL::matches.lineup, $1::json)`, [JSON.stringify(line)]);
  const orders = matches.flatMap((m) => m.orders.flatMap((o, side) => (o ? o.commands.map(({ tick, ...c }, i) => ({
    match_id: id.get(m.fixtureId)!, side, seq: i + 1, user_id: o.userId, client_key: randomUUID(), received_tick: tick ?? 0, ...c })) : [])));
  if (orders.length) await tx.query(
    `INSERT INTO matches.command (match_id, side, seq, user_id, client_key, received_tick, type, a, b)
     SELECT match_id, side, seq, user_id, client_key, received_tick, type, a, b FROM json_populate_recordset(NULL::matches.command, $1::json)`, [JSON.stringify(orders)]);
  return id;
}

/** Minutos de cada atleta que entrou em campo, pelas substituições que o motor aplicou de fato. */
export async function minutesPlayed(tx: Tx, matchIds: string[]): Promise<Map<string, { playerId: string; minutes: number }[]>> {
  const out = new Map<string, { playerId: string; minutes: number }[]>(matchIds.map((m) => [m, []]));
  const line = (await tx.query<{ m: string; s: number; i: number; p: string; ticks: number }>(
    `SELECT l.match_id m, l.side s, l.roster_index i, l.player_id p, m.final_tick::int ticks FROM matches.lineup l JOIN matches.match m ON m.id = l.match_id
     WHERE l.match_id = ANY($1) ORDER BY 1, 2, 3`, [matchIds])).rows;
  const subs = (await tx.query<{ m: string; s: number; off: number; on: number; tick: number }>(
    `SELECT e.match_id m, e.side s, c.a "off", c.b "on", e.tick::int tick FROM matches.match_event e
     JOIN matches.command c ON (c.match_id, c.side, c.seq) = (e.match_id, e.side, e.command_seq)
     WHERE e.match_id = ANY($1) AND e.type = 'command_applied' AND c.type = 4 ORDER BY e.match_id, e.ordinal`, [matchIds])).rows;
  const change = new Map<string, { on?: number; off?: number }>();
  const mark = (m: string, s: number, i: number, v: { on?: number; off?: number }) => change.set(`${m}:${s}:${i}`, { ...change.get(`${m}:${s}:${i}`), ...v });
  for (const x of subs) { mark(x.m, x.s, x.off, { off: x.tick }); mark(x.m, x.s, x.on, { on: x.tick }); }
  for (const l of line) {
    const c = change.get(`${l.m}:${l.s}:${l.i}`), from = l.i < 11 ? 0 : c?.on;
    if (from === undefined) continue;
    out.get(l.m)!.push({ playerId: l.p, minutes: Math.round(((c?.off ?? l.ticks) - from) / 3000) });
  }
  return out;
}
