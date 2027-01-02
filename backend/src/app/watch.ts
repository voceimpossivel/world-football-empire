import type { Db, Tx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { addWatch, outlookOf, spotOf, WATCH, watchBand, watchCost, watchesOf, widthAfter, type Watched } from '../modules/academy/contract.ts';
import { periodCost } from '../modules/academy/watch.ts';
import { balance, lockAccounts, openAccounts, postTransaction, recoveries } from '../modules/finance/contract.ts';
import { manage, shift } from './academy.ts';

interface Kid { seed: string; universeId: string; playerId: string; name: string; birthDate: string; age: number; clubId: string | null; day: string }

/** A faixa que o clube lê depois de n períodos. Mundo criado antes da regra nova: a que o teto antigo cumpre, mesmo mais larga que 10 no primeiro ano. */
async function bandOf(outlook: { ceiling: number; level: number; legacy: boolean; target: () => number }, kid: Pick<Kid, 'seed' | 'name' | 'birthDate'>, clubName: string, n: number): Promise<{ low: number; high: number }> {
  const b = watchBand(outlook.ceiling, n, spotOf(kid.seed, clubName, `${kid.name}|${kid.birthDate}`), outlook.level);
  if (!outlook.legacy) return b;
  const low = Math.min(b.low, Math.floor(outlook.target())), high = Math.max(b.high, low + widthAfter(n));
  return { low, high };
}

const days = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
const done = (list: readonly Watched[], day: string): number => list.filter((w) => w.endsOn <= day).length;

/** O que o clube vê do potencial de um garoto, e o que custa ver mais. Null para quem já passou da idade de observar. */
const ATTRIBUTE_NAMES = ['pace', 'acceleration', 'stamina', 'strength', 'passing', 'dribbling', 'finishing', 'tackling', 'positioning', 'goalkeeping', 'composure'] as const;
export async function watchView(tx: Tx, kid: Kid, clubId: string, mayScout: boolean) {
  if (kid.age > WATCH.oldest) return null;
  const club = (await tx.query<{ name: string }>('SELECT name FROM clubs.club WHERE id = $1', [clubId])).rows[0]!;
  const list = await watchesOf(tx, clubId, kid.playerId), seen = done(list, kid.day), until = list.find((w) => w.endsOn > kid.day)?.endsOn ?? null;
  const outlook = await outlookOf(tx, kid.universeId, kid.playerId, kid.day);
  if (!outlook) return null;
  const now = seen ? await bandOf(outlook, kid, club.name, seen) : null, reach = now ? outlook.reach() : null, cost = watchCost(kid.clubId === clubId, outlook.level, kid.age);
  // A faixa inicial é a gravada na primeira compra: não muda com o teto depois.
  const first = list[0] && list[0].firstLow !== null ? { low: list[0].firstLow, high: list[0].firstHigh! } : null;
  const standing = (await tx.query<{ active: boolean }>('SELECT active FROM academy.potential_watch_standing WHERE club_id = $1 AND player_id = $2', [clubId, kid.playerId])).rows[0]?.active ?? false;
  const blocked = seen >= WATCH.periods ? 'narrowest' as const : !mayScout ? 'permission' as const : (await balance(tx, clubId, 'cash')) < periodCost(cost) ? 'money' as const : null;
  return {
    clubId, low: now?.low ?? null, high: now?.high ?? null, initialLow: first?.low ?? null, initialHigh: first?.high ?? null,
    daysWatched: list.reduce((n, w) => n + days(w.startedOn, w.endsOn < kid.day ? w.endsOn : kid.day), 0), periodDays: WATCH.periodDays,
    costCents: String(periodCost(cost)), narrowsBy: now && seen < WATCH.periods ? Math.round(widthAfter(seen)) - Math.round(widthAfter(seen + 1)) : now ? 0 : null,
    periodsToNarrowest: Math.max(0, WATCH.periods - seen), watchingUntil: until, blocked,
    watching: standing && seen < WATCH.periods, nextReportOn: until,
    onPace: now && reach! < now.low ? Math.floor(reach!) : null, legacy: outlook.legacy,
    // Atributos como faixa: cada relatório estreita a largura, igual ao potencial. Nulos antes do primeiro relatório.
    attributes: seen ? ATTRIBUTE_NAMES.map((attribute) => {
      const width = widthAfter(seen), v = outlook.values[attribute] ?? 50, spot = spotOf(kid.seed, club.name, `${attribute}|${kid.playerId}`);
      const low = Math.max(1, Math.min(100 - Math.round(width), Math.round(v - width * (.3 + .4 * spot))));
      return { attribute, low, high: Math.min(100, low + Math.round(width)) };
    }) : null,
    lastReportOn: list.filter((w) => w.endsOn <= kid.day).map((w) => w.endsOn).sort().at(-1) ?? null,
  };
}

/** Compra um período de observação. costCents é o preço que a pessoa viu. */
export const watchPotential = (db: Db, userId: string, clubId: string, playerId: string, o: { costCents: string }) => manage(db, userId, clubId, 'academy.scout', async ({ tx, universeId, day }) => {
  const kid = (await tx.query<{ name: string; birthDate: string; age: number; clubId: string | null }>(
    `SELECT p.full_name name, p.birth_date::text "birthDate", extract(year FROM age($3::date, p.birth_date))::int age,
       (SELECT c.club_id FROM contracts.contract c WHERE c.universe_id = $1 AND c.player_id = p.id AND c.period @> $3::date + 1 LIMIT 1) "clubId"
     FROM players.player p JOIN academy.growth_profile g ON g.player_id = p.id WHERE g.universe_id = $1 AND p.id = $2 AND (p.retired_on IS NULL OR p.retired_on > $3::date)`, [universeId, playerId, day])).rows[0];
  if (!kid) throw new AppError('player_not_found');
  if (kid.age > WATCH.oldest) throw new AppError('invalid_request', ['over_20']);
  const clubName = (await tx.query<{ name: string }>('SELECT name FROM clubs.club WHERE id = $1', [clubId])).rows[0]!.name;
  const list = await watchesOf(tx, clubId, playerId), running = list.find((w) => w.endsOn > day);
  if (running) { await setStanding(tx, universeId, clubId, playerId, true, day); return { watchingUntil: running.endsOn, paidCents: '0', replayed: true }; }
  if (done(list, day) >= WATCH.periods) throw new AppError('invalid_request', ['narrowest']);
  // O teto, se ainda não existia, nasce agora.
  const outlook = await outlookOf(tx, universeId, playerId, day, true);
  if (!outlook) throw new AppError('player_not_found');
  const seed = (await tx.query<{ seed: string }>('SELECT seed::text seed FROM world.universe WHERE id = $1', [universeId])).rows[0]!.seed;
  const firstBand = list[0]?.firstLow != null ? { low: list[0].firstLow!, high: list[0].firstHigh! } : await bandOf(outlook, { seed, name: kid.name, birthDate: kid.birthDate }, clubName, 0);
  const cost = periodCost(watchCost(kid.clubId === clubId, outlook.level, kid.age));
  if (BigInt(o.costCents) !== cost) throw new AppError('version_conflict', [`cost:${cost}`]);
  if ((await recoveries(tx, [clubId], { open: true })).length) throw new AppError('insufficient_funds', ['debt_agreement']);
  await openAccounts(tx, [clubId]);
  await lockAccounts(tx, [clubId]);
  if ((await balance(tx, clubId, 'cash')) < cost) throw new AppError('insufficient_funds');
  const ends = shift(day, list.length === 0 ? WATCH.firstDays : WATCH.periodDays);
  const paid = await postTransaction(tx, { clubId, worldDay: day, description: `Observação de ${kid.name}`, idempotencyKey: `watch:${day}:${kid.name}|${kid.birthDate}`, entries: [{ account: 'academy', cents: cost }, { account: 'cash', cents: -cost }] });
  if (paid.replayed) throw new Error(`watch of ${kid.name} was already paid`);
  await addWatch(tx, universeId, clubId, playerId, day, ends, cost, firstBand);
  await setStanding(tx, universeId, clubId, playerId, true, day);
  await audit(tx, userId, 'academy.watch', `player:${playerId}`, { clubId, until: ends });
  return { watchingUntil: ends, paidCents: String(cost), replayed: false };
});

/** Observações de potencial em andamento ou recém-terminadas, para o aviso no Início: quando sai o próximo relatório e quando chegou o último. */
export const potentialWatches = (db: Db, userId: string, clubId: string) => manage(db, userId, clubId, 'academy.scout', async ({ tx, day }) => {
  const rows = (await tx.query<{ playerId: string; name: string; startedOn: string; endsOn: string }>(
    `SELECT w.player_id "playerId", p.full_name name, w.started_on::text "startedOn", w.ends_on::text "endsOn"
     FROM academy.potential_watch w JOIN players.player p ON p.id = w.player_id
     WHERE w.club_id = $1 AND w.ends_on > $2::date - 60 ORDER BY w.player_id, w.started_on`, [clubId, day])).rows;
  const byPlayer = new Map<string, { playerId: string; name: string; reports: string[]; watchingUntil: string | null }>();
  for (const r of rows) {
    const e = byPlayer.get(r.playerId) ?? { playerId: r.playerId, name: r.name, reports: [], watchingUntil: null };
    if (r.endsOn <= day) e.reports.push(r.endsOn);
    if (r.endsOn > day) e.watchingUntil = r.endsOn;
    byPlayer.set(r.playerId, e);
  }
  return { watches: [...byPlayer.values()].map((e) => ({
    playerId: e.playerId, name: e.name, reportsDone: e.reports.length, lastReportOn: e.reports.at(-1) ?? null,
    watchingUntil: e.watchingUntil, nextReportOn: e.watchingUntil,
  })) };
});

/** Liga a observação: o clube fica inscrito, e cada período acabado é cobrado de novo até parar. */
async function setStanding(tx: Tx, universeId: string, clubId: string, playerId: string, active: boolean, day: string): Promise<void> {
  await tx.query(`INSERT INTO academy.potential_watch_standing (universe_id, club_id, player_id, active, since) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (club_id, player_id) DO UPDATE SET active = EXCLUDED.active, since = EXCLUDED.since`, [universeId, clubId, playerId, active, day]);
}

/** Dia da virada: quem está inscrito e teve período acabando hoje paga o próximo, ou para (parou, caixa curto ou faixa no mínimo). */
export async function renewWatches(tx: Tx, universeId: string, day: string): Promise<void> {
  const due = (await tx.query<{ clubId: string; playerId: string }>(
    `SELECT s.club_id "clubId", s.player_id "playerId" FROM academy.potential_watch_standing s
     JOIN academy.potential_watch w ON w.club_id = s.club_id AND w.player_id = s.player_id AND w.ends_on = $2::date
     WHERE s.universe_id = $1 AND s.active GROUP BY s.club_id, s.player_id`, [universeId, day])).rows;
  for (const { clubId, playerId } of due) {
    const list = await watchesOf(tx, clubId, playerId);
    if (done(list, day) >= WATCH.periods) { await setStanding(tx, universeId, clubId, playerId, false, day); continue; }
    const kid = (await tx.query<{ name: string; birthDate: string; age: number; clubId: string | null }>(
      `SELECT p.full_name name, p.birth_date::text "birthDate", extract(year FROM age($3::date, p.birth_date))::int age,
         (SELECT c.club_id FROM contracts.contract c WHERE c.universe_id = $1 AND c.player_id = p.id AND c.period @> $3::date + 1 LIMIT 1) "clubId"
       FROM players.player p WHERE p.id = $2`, [universeId, playerId, day])).rows[0];
    const outlook = kid ? await outlookOf(tx, universeId, playerId, day, true) : null;
    const cost = outlook && kid ? periodCost(watchCost(kid.clubId === clubId, outlook.level, kid.age)) : null;
    if (!kid || !cost || (await balance(tx, clubId, 'cash')) < cost) { await setStanding(tx, universeId, clubId, playerId, false, day); continue; }
    const ends = shift(day, WATCH.periodDays);
    await openAccounts(tx, [clubId]); await lockAccounts(tx, [clubId]);
    await postTransaction(tx, { clubId, worldDay: day, description: `Observação de ${kid.name}`, idempotencyKey: `watch-renew:${day}:${kid.name}|${kid.birthDate}`, entries: [{ account: 'academy', cents: cost }, { account: 'cash', cents: -cost }] });
    await addWatch(tx, universeId, clubId, playerId, day, ends, cost, list[0]?.firstLow != null ? { low: list[0].firstLow!, high: list[0].firstHigh! } : { low: 0, high: 0 });
  }
}

/** Para de observar: o período já pago vai até o fim, e nada mais é cobrado. */
export const stopWatch = (db: Db, userId: string, clubId: string, playerId: string) => manage(db, userId, clubId, 'academy.scout', async ({ tx, universeId, day }) => {
  await setStanding(tx, universeId, clubId, playerId, false, day);
  const list = await watchesOf(tx, clubId, playerId), running = list.find((w) => w.endsOn > day);
  return { stopped: true, watchingUntil: running?.endsOn ?? null };
});
