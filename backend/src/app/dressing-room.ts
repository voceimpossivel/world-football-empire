import type { Db, Tx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { clubHeads } from '../modules/clubs/contract.ts';
import { contractsOn, dealOn, offersOf, recordOffer, replaceContract } from '../modules/contracts/contract.ts';
import { balance, lockAccounts, openAccounts, postTransaction } from '../modules/finance/contract.ts';
import { permissionsOf } from '../modules/permissions/contract.ts';
import { playersOn } from '../modules/players/contract.ts';
import { COUNTER, counterTerms, type Counter, answerRaiseRow, exitPromisesOf, promiseRaise, openRaise, OUTBURST, outburstsOf, promiseExit, LOYAL, LEADER, satisfied, type Stage, RAISE, raisesOf, QUARREL, quarrelsOf, reinstate, ruleQuarrel, SIDELINE, sidelinedOn, sidelinePlayer, UNREST, unrestOf, type Quarrel, DISCIPLINE, playPromisesOf, promisePlay, outburstFinesOf, fineRow } from '../modules/squad/contract.ts';
import { act, affordable, manages, own, type Desk } from './contracts.ts';
import { mustSee, snapshot } from './reads.ts';
import { patience } from './world/ambition.ts';
import { Rng } from './universe/rng.ts';
import { candidates } from './world/lineup.ts';
import { moraleOn } from './world/morale.ts';
import { goalOf, pledgeKey, pledgesProgress } from './world/pledges.ts';

/**
 * O vestiário do profissional: quem está insatisfeito e por quê, as brigas e o que a pessoa responde. Conversar com um atleta e combinar o papel dele
 * ficam no dia a dia (squad-life.ts). Prometer a saída e multar mexem no contrato e pedem contracts.manage; mediar e afastar, lineup.edit.
 */
const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const leads = (can: string[]): boolean => can.includes('lineup.edit');
const open = (q: Quarrel): boolean => q.kind === null && q.days < QUARREL.answer;
const disciplineOf = (wage: string): string => String(BigInt(Math.max(100, Math.round(Number(wage) * DISCIPLINE.fine))));
const fineOf = (wage: string): string => String(BigInt(Math.max(100, Math.round(Number(wage) * QUARREL.fine))));

/** O que uma promessa feita hoje pediria de cada atleta: em quantos dos jogos já marcados até o prazo ele precisa entrar. A parte é a que ele espera jogar, menos a folga, com um mínimo para a reserva. */
async function promiseGoals(tx: Tx, clubId: string, day: string) {
  const team = (await tx.query<{ id: string; u: string }>(`SELECT id, universe_id u FROM clubs.team WHERE club_id = $1 AND category = 'men_first'`, [clubId])).rows[0]!;
  const mood = await moraleOn(tx, await candidates(tx, [team.id], day), day);
  const games = (await tx.query<{ n: number }>(`SELECT count(*)::int n FROM calendar.team_day d WHERE d.team_id = $1 AND d.world_day >= $2::date AND d.world_day <= $3::date
    AND NOT EXISTS (SELECT 1 FROM matches.match m WHERE m.fixture_id = d.fixture_id AND m.status = 'completed')`, [team.id, day, shift(day, UNREST.play.days)])).rows[0]!.n;
  return (playerId: string) => {
    const share = Math.round(Math.min(1, Math.max(UNREST.play.floor, (mood.mood(team.id, playerId)?.expected ?? 0) - UNREST.slack)) * 100) / 100;
    return { share, games, need: goalOf(share, games) };
  };
}

async function leadersOf(tx: Tx, clubId: string, day: string, felt: readonly { playerId: string; stage: Stage }[]): Promise<string[]> {
  const team = (await tx.query<{ id: string }>(`SELECT id FROM clubs.team WHERE club_id = $1 AND category = 'men_first'`, [clubId])).rows[0]!.id;
  const squads = await candidates(tx, [team], day), mood = await moraleOn(tx, squads, day);
  return (squads.get(team) ?? []).map((p) => ({ id: p.playerId, lead: mood.leadership(team, p.playerId) ?? 0, m: mood.mood(team, p.playerId) }))
    .filter((p) => p.m && p.lead >= LEADER.min && satisfied(p.m, felt.find((f) => f.playerId === p.id)?.stage ?? 'calm'))
    .sort((a, b) => b.lead - a.lead || (BigInt(a.id) < BigInt(b.id) ? -1 : 1)).slice(0, 2).map((p) => p.id);
}

async function roomView(tx: Tx, clubId: string, day: string, can: string[]) {
  const [felt, exits, quarrels, aside] = [await unrestOf(tx, [clubId], day), await exitPromisesOf(tx, [clubId], day), await quarrelsOf(tx, [clubId], day, 60), await sidelinedOn(tx, [clubId], shift(day, 1))];
  const [bursts, raises] = [await outburstsOf(tx, [clubId], day), await raisesOf(tx, [clubId], day, RAISE.shown)];
  const [pledges, fines] = [await playPromisesOf(tx, [clubId], day), await outburstFinesOf(tx, [clubId], day)];
  // Quem tem promessa valendo aparece mesmo que a queixa tenha baixado.
  const leading = await leadersOf(tx, clubId, day, felt);
  const progress = await pledgesProgress(tx, pledges, day), goalFor = await promiseGoals(tx, clubId, day);
  const tracked = new Map(pledges.filter((p) => p.until >= day).map((p) => [p.playerId, progress.get(pledgeKey(clubId, p.playerId))!]));
  const ids = [...new Set([...leading, ...tracked.keys(), ...bursts.map((b) => b.playerId), ...raises.map((r) => r.playerId), ...felt.filter((f) => f.stage !== 'calm').map((f) => f.playerId), ...aside.map((a) => a.playerId), ...quarrels.flatMap((q) => [q.playerId, ...(q.otherId ? [q.otherId] : [])])])];
  const people = new Map((await playersOn(tx, ids, day)).map((p) => [p.id, { id: p.id, name: p.name, position: p.position }])), deals = new Map((await contractsOn(tx, clubId, ids, day)).map((c) => [c.playerId, c]));
  const mine = new Set((await tx.query<{ id: string }>(`SELECT s.player_id id FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id WHERE t.club_id = $1 AND t.category = 'men_first' AND s.period @> $2::date`, [clubId, day])).rows.map((r) => r.id));
  const canAside = (id: string): boolean => leads(can) && mine.has(id) && !aside.some((a) => a.playerId === id) && aside.length < SIDELINE.perClub;
  const wages = new Map((await tx.query<{ id: string; w: string; until: string }>('SELECT player_id id, wage_cents_month::text w, upper(period)::text until FROM contracts.contract WHERE club_id = $1 AND player_id = ANY($2::bigint[]) AND period @> $3::date', [clubId, ids, day])).rows.map((r) => [r.id, r]));
  // O que dá para propor em troca, com o contrato de hoje. Mais um ano só para quem não tem contrato longo.
  const countersOf = (r: { playerId: string; wageCentsMonth: string }) => {
    const c = wages.get(r.playerId)!, long = Number(c.until.slice(0, 4)) - Number(day.slice(0, 4)) >= COUNTER.longest;
    return (['middle', 'longer', 'bonus'] as const).filter((k) => k !== 'longer' || !long).map((kind) => ({ kind, ...counterTerms(kind, c.w, r.wageCentsMonth), seasons: kind === 'longer' ? 1 : 0 }));
  };
  const daysSince = (from: string): number => (Date.parse(day) - Date.parse(from)) / 86_400_000;
  const broke = (p: { playerId: string; until: string } | undefined): boolean => { const done = p && p.until < day ? progress.get(pledgeKey(clubId, p.playerId)) : undefined; return !!done && done.played < done.need; };
  return {
    // Liderança: quem segura o vestiário hoje. No máximo dois, para a lista não virar o elenco.
    leaders: leading.map((id) => people.get(id)!),
    clubId, currentDay: day, promiseDays: UNREST.play.days, canLead: leads(can), canManage: manages(can), sidelineDays: SIDELINE.days, exitDays: UNREST.exitDays,
    players: ids.filter((id) => mine.has(id) && deals.has(id)).map((id) => {
      const f = felt.find((x) => x.playerId === id), exit = exits.find((x) => x.playerId === id), a = aside.find((x) => x.playerId === id), pledge = pledges.find((x) => x.playerId === id), goal = goalFor(id);
      // Só quem reclama de jogar pouco, sem promessa nos últimos meses e com jogo marcado para cumprir.
      const canPromise = leads(can) && f !== undefined && f.stage !== 'calm' && (f.causes.includes('minutes') || f.causes.includes('promise')) && goal.games > 0 && (!pledge || daysSince(pledge.madeOn) >= UNREST.play.again) && !broke(pledge);
      return { player: people.get(id)!, stage: f?.stage ?? 'calm' as const, causes: f?.causes ?? [], exitPromisedUntil: exit && exit.until > day ? exit.until : null, sidelinedUntil: a?.until ?? null, canSideline: canAside(id), heat: f?.heat ?? 0,
        promisedUntil: pledge && pledge.until >= day ? pledge.until : null, pledge: tracked.get(id) ?? null,
        // brokeTrust: viu uma quebrada e não acredita em outra.
        canPromise, promiseGoal: canPromise ? { need: goal.need, games: goal.games } : null, brokeTrust: broke(pledge) };
    }).sort((a, b) => b.heat - a.heat || (BigInt(a.player.id) < BigInt(b.player.id) ? -1 : 1)).map(({ heat: _, ...x }) => x),
    outbursts: bursts.filter((b) => mine.has(b.playerId)).map((b) => {
      const done = fines.find((f) => f.playerId === b.playerId && f.on === b.on);
      // fineCents: quanto sai do salário dele se for multado agora.
      return { player: people.get(b.playerId)!, on: b.on, kind: b.kind, fineCents: !done && manages(can) && wages.has(b.playerId) ? disciplineOf(wages.get(b.playerId)!.w) : null, fined: done ? { cents: done.cents, worked: done.worked } : null };
    }),
    // Só quem ainda é do clube. answerUntil nulo: respondido, ou o prazo passou e valeu como não.
    raises: raises.filter((r) => mine.has(r.playerId) && wages.has(r.playerId)).map((r) => ({
      id: r.id, player: people.get(r.playerId)!, on: r.madeOn, reason: r.reason, wageCentsMonth: r.wageCentsMonth, currentCentsMonth: wages.get(r.playerId)!.w,
      answerUntil: openRaise(r) ? shift(r.madeOn, RAISE.answer - 1) : null, accepted: r.accepted, offer: r.offer, counters: openRaise(r) && r.reason !== 'loyal' ? countersOf(r) : [], seasons: r.reason === 'loyal' ? LOYAL.years : 0,
    })),
    quarrels: quarrels.map((q) => ({
      id: q.id, on: q.happenedOn, kind: q.otherId ? 'teammates' as const : 'coach' as const, answerUntil: open(q) ? shift(q.happenedOn, QUARREL.answer - 1) : null,
      // Só multa quem ainda é do clube. fineCents: quanto sai do salário dele.
      players: [q.playerId, ...(q.otherId ? [q.otherId] : [])].map((id) => ({ ...people.get(id)!, fineCents: open(q) && wages.has(id) && mine.has(id) ? fineOf(wages.get(id)!.w) : null })),
      ruling: q.kind && { on: q.ruledOn!, kind: q.kind, worked: q.worked, blamedId: q.blamedId, fineCents: q.fineCents },
    })),
  };
}
export type DressingRoom = Awaited<ReturnType<typeof roomView>>;

export const dressingRoom = (db: Db, userId: string, clubId: string): Promise<DressingRoom> => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  const can = await permissionsOf(tx, userId, clubId);
  if (!can.includes('contracts.view')) throw new AppError('forbidden'); // o que se passa no vestiário é segredo do clube
  return roomView(tx, clubId, c.currentDay, can);
});
const fresh = (d: Desk) => roomView(d.tx, d.club.id, d.day, d.can);
/** O atleta é do profissional do clube e o contrato dele é daqui. */
const member = (d: Desk, playerId: string) => {
  const p = d.squad.find((x) => x.id === playerId && x.category === 'men_first');
  if (!p) throw new AppError('player_not_found');
  return p;
};

/** O clube se compromete a vendê-lo em até quatro meses: a queixa para de crescer. Se ele ainda estiver aqui depois, volta pior. Repetir não muda nada. */
/** Promete o aumento pedido em 30, 60 ou 90 dias: uma por atleta por temporada, só com pedido de aumento aberto e quando ele reclama ou quer sair. */
export const promiseRaiseFor = (db: Db, userId: string, clubId: string, playerId: string, days: number) => act(db, userId, clubId, playerId, manages, async (d) => {
  member(d, playerId);
  if (![30, 60, 90].includes(days)) throw new AppError('invalid_request', ['days']);
  const stage = (await unrestOf(d.tx, [clubId], d.day)).find((x) => x.playerId === playerId)?.stage;
  if (stage !== 'complains' && stage !== 'wants_out') throw new AppError('invalid_request', ['stage']);
  const open = (await raisesOf(d.tx, [clubId], d.day, RAISE.answer)).find((r) => r.playerId === playerId && openRaise(r));
  if (!open) throw new AppError('invalid_request', ['raise']);
  const season = (await d.tx.query<{ n: number }>(`SELECT count(*)::int n FROM squad.raise_promise WHERE club_id = $1 AND player_id = $2 AND made_on >= make_date(extract(year FROM $3::date)::int, 1, 1)`, [clubId, playerId, d.day])).rows[0]!.n;
  if (season > 0) return fresh(d);
  await promiseRaise(d.tx, { universeId: d.universeId, clubId, playerId, madeOn: d.day, until: shift(d.day, days), wage: Number(open.wageCentsMonth) });
  await audit(d.tx, userId, 'squad.raise_promise', `player:${playerId}`, { clubId, days });
  return fresh(d);
});
export const letGo = (db: Db, userId: string, clubId: string, playerId: string) => act(db, userId, clubId, playerId, manages, async (d) => {
  member(d, playerId);
  if ((await exitPromisesOf(d.tx, [clubId], d.day)).some((x) => x.playerId === playerId)) return fresh(d);
  if (!(await unrestOf(d.tx, [clubId], d.day)).some((x) => x.playerId === playerId && x.stage === 'wants_out')) throw new AppError('invalid_request', ['stage']);
  await promiseExit(d.tx, { universeId: d.universeId, clubId, playerId, madeOn: d.day, until: shift(d.day, UNREST.exitDays) });
  await audit(d.tx, userId, 'squad.exit_promise', `player:${playerId}`, { clubId });
  return fresh(d);
});

/** Mais jogos até o prazo. Sem custo hoje; se ele continuar de fora, volta pior e passa um ano sem acreditar. */
export const promiseGames = (db: Db, userId: string, clubId: string, playerId: string) => act(db, userId, clubId, playerId, leads, async (d) => {
  member(d, playerId);
  const view = await fresh(d), who = view.players.find((p) => p.player.id === playerId);
  if (who?.promisedUntil) return view;
  if (!who?.canPromise) throw new AppError('invalid_request', ['promise']);
  await promisePlay(d.tx, { universeId: d.universeId, clubId, playerId, madeOn: d.day, until: shift(d.day, UNREST.play.days), share: (await promiseGoals(d.tx, clubId, d.day))(playerId).share });
  await audit(d.tx, userId, 'squad.play_promise', `player:${playerId}`, { clubId });
  return fresh(d);
});

/** Multa por forçar a saída. Pode fazê-lo baixar a cabeça ou piorar tudo: depende do temperamento, que ninguém vê. fineCents é o que a pessoa leu. */
export const fineOutburst = (db: Db, userId: string, clubId: string, playerId: string, happenedOn: string, fineCents: string) => act(db, userId, clubId, playerId, manages, async (d) => {
  const p = member(d, playerId);
  if ((await outburstFinesOf(d.tx, [clubId], d.day)).some((f) => f.playerId === playerId && f.on === happenedOn)) return fresh(d);
  if (!(await outburstsOf(d.tx, [clubId], d.day)).some((b) => b.playerId === playerId && b.on === happenedOn)) throw new AppError('invalid_request', ['outburst']);
  const cents = disciplineOf(String(p.wage));
  if (cents !== fineCents) throw new AppError('version_conflict');
  const worked = new Rng(`${d.seed}/discipline/${happenedOn}/${d.club.name}/${p.key}`).chance(DISCIPLINE.base + DISCIPLINE.calm * patience(d.seed, Number(d.day.slice(0, 4)), p.key));
  await openAccounts(d.tx, [clubId]);
  await postTransaction(d.tx, { clubId, worldDay: d.day, description: `Multa disciplinar de ${p.name}`, idempotencyKey: `outburst:${happenedOn}:${p.key}`, entries: [{ account: 'cash', cents: BigInt(cents) }, { account: 'wages', cents: -BigInt(cents) }] });
  await fineRow(d.tx, { universeId: d.universeId, clubId, playerId, happenedOn, on: d.day, cents, worked });
  await audit(d.tx, userId, 'squad.outburst_fine', `player:${playerId}`, { clubId, happenedOn });
  return fresh(d);
});

export interface Ruling { kind: 'mediate' | 'fine'; blamedId?: string | undefined; fineCents?: string | undefined }
/** Uma resposta por briga. fineCents é o que a pessoa leu. */
export const answerQuarrel = async (db: Db, userId: string, clubId: string, quarrelId: string, r: Ruling) => {
  const who = (await db.query<{ p: string }>('SELECT player_id p FROM squad.quarrel WHERE id = $1 AND club_id = $2', [quarrelId, clubId])).rows[0]?.p ?? '0';
  return act(db, userId, clubId, who, r.kind === 'fine' ? manages : leads, async (d) => {
    const q = (await quarrelsOf(d.tx, [clubId], d.day)).find((x) => x.id === quarrelId);
    if (!q) throw new AppError('invalid_request', ['quarrel']);
    if (q.kind) { if (q.kind === r.kind && (r.kind === 'mediate' || q.blamedId === r.blamedId)) return fresh(d); throw new AppError('version_conflict'); }
    if (!open(q)) throw new AppError('invalid_request', ['quarrel']);
    const both = [q.playerId, ...(q.otherId ? [q.otherId] : [])];
    if (r.kind === 'mediate') {
      const team = d.club.teams.get('men_first')!, captain = (await moraleOn(d.tx, await candidates(d.tx, [team], d.day), d.day)).captain(team), names = d.squad.filter((p) => both.includes(p.id)).map((p) => p.key).sort().join('|');
      const chance = QUARREL.mediate + (captain && !both.includes(captain.playerId) ? QUARREL.helper * captain.leadership : 0);
      await ruleQuarrel(d.tx, { quarrelId, on: d.day, kind: 'mediate', worked: new Rng(`${d.seed}/mediate/${q.happenedOn}/${d.club.name}/${names}`).chance(chance), blamedId: null, fineCents: null });
    } else {
      if (!r.blamedId || !both.includes(r.blamedId)) throw new AppError('invalid_request', ['blamedId']);
      const p = member(d, r.blamedId), cents = fineOf(String(p.wage));
      if (cents !== r.fineCents) throw new AppError('version_conflict');
      await openAccounts(d.tx, [clubId]);
      await postTransaction(d.tx, { clubId, worldDay: d.day, description: `Multa disciplinar de ${p.name}`, idempotencyKey: `quarrel:${q.happenedOn}:${p.key}`, entries: [{ account: 'cash', cents: BigInt(cents) }, { account: 'wages', cents: -BigInt(cents) }] });
      await ruleQuarrel(d.tx, { quarrelId, on: d.day, kind: 'fine', worked: null, blamedId: r.blamedId, fineCents: cents });
    }
    await audit(d.tx, userId, 'squad.quarrel', `quarrel:${quarrelId}`, { clubId, kind: r.kind, blamedId: r.blamedId ?? null });
    return fresh(d);
  });
};

/** Afastar vale a partir de amanhã, por duas semanas, e só para quem reclama ou acabou de brigar. Reintegrar também vale a partir de amanhã. */
export const setSidelined = (db: Db, userId: string, clubId: string, playerId: string, on: boolean) => act(db, userId, clubId, playerId, leads, async (d) => {
  const aside = await sidelinedOn(d.tx, [clubId], d.tomorrow), is = aside.some((a) => a.playerId === playerId);
  if (is === on) return fresh(d);
  if (on) {
    member(d, playerId);
    const why = (await unrestOf(d.tx, [clubId], d.day)).some((x) => x.playerId === playerId && x.stage !== 'calm') || (await quarrelsOf(d.tx, [clubId], d.day, SIDELINE.recent)).some((q) => q.playerId === playerId || q.otherId === playerId);
    if (!why) throw new AppError('invalid_request', ['stage']);
    if (aside.length >= SIDELINE.perClub) throw new AppError('invalid_request', ['sidelined']);
    await sidelinePlayer(d.tx, { universeId: d.universeId, clubId, playerId, on: d.tomorrow, until: shift(d.tomorrow, SIDELINE.days) });
  } else await reinstate(d.tx, clubId, playerId, d.tomorrow);
  await audit(d.tx, userId, 'squad.sideline', `player:${playerId}`, { clubId, on });
  return fresh(d);
});


/**
 * A resposta ao empresário, uma por pedido. Aceitar troca o salário a partir de amanhã, com o mesmo prazo, dentro dos tetos de uma renovação.
 * wageCentsMonth é o que a pessoa leu.
 */
export const answerRaise = async (db: Db, userId: string, clubId: string, raiseId: string, r: { accept: boolean; wageCentsMonth: string; counter?: Counter | undefined }) => {
  const who = (await db.query<{ p: string }>('SELECT player_id p FROM squad.raise_request WHERE id = $1 AND club_id = $2', [raiseId, clubId])).rows[0]?.p ?? '0';
  return act(db, userId, clubId, who, manages, async (d) => {
    const q = (await raisesOf(d.tx, [clubId], d.day, RAISE.every)).find((x) => x.id === raiseId);
    if (!q) throw new AppError('invalid_request', ['raise']);
    const offer = r.counter ?? 'full';
    if (q.accepted !== null) { if (q.offer === offer && (r.counter !== undefined || q.accepted === r.accept)) return fresh(d); throw new AppError('version_conflict'); }
    if (!openRaise(q)) throw new AppError('invalid_request', ['raise']);
    if (q.wageCentsMonth !== r.wageCentsMonth) throw new AppError('version_conflict');
    let accepted = r.accept;
    if (r.accept) {
      const { p, deal } = await own(d, who, (await dealOn(d.tx, who, d.tomorrow))?.id ?? '0');
      const terms = r.counter ? counterTerms(r.counter, deal.wageCentsMonth, q.wageCentsMonth) : { wageCentsMonth: q.wageCentsMonth, bonusCents: null };
      if (r.counter === 'longer' && Number(deal.until.slice(0, 4)) - Number(d.day.slice(0, 4)) >= COUNTER.longest) throw new AppError('invalid_request', ['counter']);
      // O empresário responde na hora, e cada pedido tem uma resposta só: não dá para tentar de novo.
      if (r.counter) accepted = new Rng(`${d.seed}/raise-counter/${q.madeOn}/${p.key}/${r.counter}`).chance(COUNTER[r.counter]);
      // Quem pediu para ficar ganha mais temporadas, até o contrato mais longo; não há contraproposta a esse pedido.
      if (q.reason === 'loyal' && r.counter) throw new AppError('invalid_request', ['counter']);
      const more = q.reason === 'loyal' ? Math.max(0, Math.min(LOYAL.years, COUNTER.longest - (Number(deal.until.slice(0, 4)) - Number(d.day.slice(0, 4))))) : r.counter === 'longer' ? 1 : 0;
      const until = `${Number(deal.until.slice(0, 4)) + more}${deal.until.slice(4)}`;
      const bonus = BigInt(terms.bonusCents ?? 0);
      if (bonus > 0n) {
        await openAccounts(d.tx, [clubId]);
        await lockAccounts(d.tx, [clubId]);
        if ((await balance(d.tx, clubId, 'cash')) < bonus) throw new AppError('insufficient_funds');
        if (accepted) await postTransaction(d.tx, { clubId, worldDay: d.day, description: `Bônus ao atleta no lugar de aumento`, idempotencyKey: `raise-bonus:${q.madeOn}:${p.key}`, entries: [{ account: 'cash', cents: -bonus }, { account: 'wages', cents: bonus }] });
      }
      const raised = BigInt(terms.wageCentsMonth) > BigInt(deal.wageCentsMonth);
      if (raised) await affordable(d, BigInt(deal.wageCentsMonth), BigInt(terms.wageCentsMonth));
      if (accepted && (raised || until !== deal.until)) {
        const past = (await offersOf(d.tx, clubId, [who], d.day)).filter((o) => o.kind === 'renewal');
        if (past.length >= 3) throw new AppError('offer_limit', ['retry_on:next_month']);
        const wage = raised ? terms.wageCentsMonth : deal.wageCentsMonth;
        await recordOffer(d.tx, {
          universeId: d.universeId, clubId, playerId: who, kind: 'renewal', madeOn: d.day, attempt: past.length + 1, contractId: deal.id, category: p.category,
          oldWageCentsMonth: deal.wageCentsMonth, wageCentsMonth: wage, contractUntil: until, outcome: 'accepted', reason: null, askedWageCentsMonth: null, askedUntil: null,
        });
        await replaceContract(d.tx, { universeId: d.universeId, playerId: who, from: clubId, to: clubId, on: d.tomorrow, until, wageCentsMonth: wage });
      }
    }
    await answerRaiseRow(d.tx, raiseId, d.day, accepted, offer);
    await audit(d.tx, userId, 'squad.raise', `player:${who}`, { clubId, accept: r.accept, ...(r.counter ? { counter: r.counter, accepted } : {}) });
    return fresh(d);
  });
};
