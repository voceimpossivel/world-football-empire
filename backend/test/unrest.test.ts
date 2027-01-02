import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse, type UniverseConfig } from '../src/app/universe/generate.ts';
import { clubContracts } from '../src/app/contracts.ts';
import { answerQuarrel, answerRaise, dressingRoom, fineOutburst, letGo, promiseGames, promiseRaiseFor, setSidelined } from '../src/app/dressing-room.ts';
import { checkIntegrity } from '../src/app/integrity.ts';
import { suggestedLineup } from '../src/app/management.ts';
import { squadLife } from '../src/app/squad-life.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { goalOf } from '../src/app/world/pledges.ts';
import { unrestDay } from '../src/app/world/unrest.ts';
import { balance } from '../src/modules/finance/contract.ts';
import { counterTerms, grow, OUTBURST, raiseAsk, outburstEffect, QUARREL, quarrelChance, quarrelEffect, raisePromiseBroken, raisePromisesOf, UNREST, unrestEffect, type Cause, type Stage, satisfied } from '../src/modules/squad/contract.ts';
import { inTx } from '../src/platform/db.ts';
import { AppError } from '../src/platform/errors.ts';
import { start } from './api-support.ts';
import { walkTo } from './support.ts';

const code = (c: string, ...fields: string[]) => (e: unknown) => { assert.ok(e instanceof AppError, String(e)); assert.deepEqual([e.code, e.fields], [c, fields]); return true; };
const CALM = { gap: 0, games: 6, promisedDays: null, offerDays: null, paid: 1, ambition: false, sidelined: false, exit: null, calm: .5 } as const;
/** As semanas de um mesmo motivo. */
function weeks(p: Partial<Parameters<typeof grow>[1]>, n: number, from: { heat: number; stage: Stage; causes: readonly Cause[] } | null = null) {
  const out: ReturnType<typeof grow>[] = []; let now = from;
  for (let i = 0; i < n; i++) { const x = grow(now, { ...CALM, ...p }); out.push(x); now = x; }
  return out;
}

test('insatisfação: cresce por semanas, some quando o motivo some, e quem é explosivo chega antes', () => {
  assert.deepEqual(weeks({}, 1)[0], { heat: 0, stage: 'calm', causes: [] });
  const benched = weeks({ gap: .75 }, 20), first = (l: ReturnType<typeof weeks>, s: Stage) => l.findIndex((x) => x.stage === s) + 1;
  assert.ok(first(benched, 'complains') >= 2 && first(benched, 'complains') <= 4 && first(benched, 'wants_out') >= 5 && first(benched, 'wants_out') <= 10, benched.map((x) => x.heat).join());
  assert.ok(first(weeks({ gap: .75, calm: 0 }, 20), 'wants_out') < first(benched, 'wants_out'));
  // O mais paciente reclama, mas não chega a pedir para sair; o impaciente, no mesmo cenário, pede. (A invariante é de estado: a queixa dele pode passar do limiar antigo.)
  const patient = weeks({ gap: .75, calm: 1 }, 40).at(-1)!, hasty = weeks({ gap: .75, calm: 0 }, 40).at(-1)!;
  assert.ok(patient.heat >= UNREST.complains, 'o mais paciente ainda reclama');
  assert.notEqual(patient.stage, 'wants_out', 'e não pede para sair');
  assert.equal(hasty.stage, 'wants_out', 'o impaciente, no mesmo cenário, pede');
  // Promessa de vaga só pesa quando quebrada, e na medida da quebra: prometida e cumprida não pesa nada.
  assert.ok(weeks({ gap: .75, promisedDays: 40, promiseBreach: 1 }, 3).at(-1)!.heat > weeks({ gap: .75, promisedDays: 40, promiseBreach: .5 }, 3).at(-1)!.heat, 'antes de saturar em 100');
  assert.deepEqual([weeks({ gap: .75, games: 2 }, 9).at(-1)!.heat, weeks({ gap: .15 }, 9).at(-1)!.heat], [0, 0]);
  assert.deepEqual(weeks({}, 1, { heat: 80, stage: 'complains', causes: ['minutes'] })[0]!.causes, ['minutes'], 'o motivo passou, a mágoa ainda não');
  const over = weeks({}, 12, { heat: 100, stage: 'wants_out', causes: ['minutes'] });
  assert.equal(over[0]!.stage, 'wants_out');
  assert.equal(over[4]!.stage, 'calm');
  assert.deepEqual(weeks({ gap: .75, exit: 'waiting' }, 1, { heat: 80, stage: 'wants_out', causes: ['minutes'] })[0]!.causes, [], 'com a saída prometida, ele espera');
  assert.deepEqual(weeks({ paid: .5, exit: 'broken' }, 1)[0]!.causes, ['exit', 'wage']);
  assert.ok(unrestEffect(UNREST.complains - 1) === 0 && unrestEffect(100) === -UNREST.morale);
});

test('briga: rara em vestiário tranquilo, mais comum com má fase e gente querendo sair; o capitão segura', () => {
  assert.ok(quarrelChance(.3, 0, 0, 0) === QUARREL.base && quarrelChance(-.5, 2, 3, 0) > .1 && quarrelChance(-1, 20, 0, 0) === QUARREL.most && quarrelChance(-.5, 2, 3, 1) < quarrelChance(-.5, 2, 3, 0));
  const q = { days: 0, kind: null, worked: null, blamedId: null };
  assert.equal(quarrelEffect(q, 'a'), QUARREL.effect);
  assert.ok(quarrelEffect({ ...q, kind: 'mediate', worked: true }, 'a') > quarrelEffect({ ...q, kind: 'mediate', worked: false }, 'a'));
  const fined = { ...q, kind: 'fine' as const, blamedId: 'a' };
  assert.ok(quarrelEffect(fined, 'a') < QUARREL.effect && quarrelEffect(fined, 'b') > QUARREL.effect);
  assert.ok(quarrelEffect({ ...q, days: QUARREL.fades }, 'a') === 0);
});

const CONFIG: UniverseConfig = { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };
async function setup(t: TestContext) {
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, CONFIG, 7);
  const club = (await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id LIMIT 1', [u])).rows[0]!.id;
  const token = await x.login('treinador'), who = (await x.call('GET', '/v1/me', { token })).body['id'] as string;
  assert.equal((await x.call('POST', `/v1/clubs/${club}/claim`, { token })).status, 200);
  const seed = (await db.query('SELECT seed::text s FROM world.universe WHERE id = $1', [u])).rows[0].s as string;
  const team = (await db.query(`SELECT id FROM clubs.team WHERE club_id = $1 AND category = 'men_first'`, [club])).rows[0].id as string;
  const men = (await clubContracts(db, who, club)).contracts.filter((c) => c.category === 'men_first' && !c.injured && c.player.position !== 'GK' && c.player.age >= 20).map((c) => c.player);
  const week = async (day: string) => { await walkTo(db, u, day); return inTx(db, (tx) => unrestDay(tx, { id: u, day, seed })); };
  const row = (id: string, day: string, heat: number, stage: string) => db.query(`INSERT INTO squad.unrest VALUES ($1,$2,$3,$4,$5,$6,'{wage}')`, [u, club, id, day, heat, stage]);
  return { ...x, u, club, token, who, seed, team, men, week, row };
}

test('vestiário: pedido para sair, saída prometida, afastamento e volta', async (t) => {
  const x = await setup(t), { db, club, who, men } = x, [a, b, c, d] = men as [typeof men[number], typeof men[number], typeof men[number], typeof men[number]];
  await walkTo(db, x.u, '2027-02-01');
  await x.row(a.id, '2027-02-01', 100, 'wants_out'); await x.row(b.id, '2027-02-01', 60, 'complains');
  let room = await dressingRoom(db, who, club);
  assert.deepEqual(room.players.map((p) => [p.player.id, p.stage, p.canSideline]), [[a.id, 'wants_out', true], [b.id, 'complains', true]]);
  assert.deepEqual((await clubContracts(db, who, club)).contracts.filter((y) => y.player.id === a.id).map((y) => [y.will, y.willReason]), [['refuses', 'unhappy']]);
  const mood = async (id: string) => (await squadLife(db, who, x.team)).players.find((p) => p.playerId === id)!.reasons.find((r) => r.code === 'unrest')?.effect ?? 0;
  assert.equal(await mood(a.id), -UNREST.morale);
  assert.equal(await mood(c.id), 0);

  // Só promete a saída a quem pediu; repetir não muda nada.
  await assert.rejects(letGo(db, who, club, b.id), code('invalid_request', 'stage'));
  room = await letGo(db, who, club, a.id);
  assert.equal(room.players[0]!.exitPromisedUntil, '2027-06-01');
  assert.deepEqual(await letGo(db, who, club, a.id), room);

  // Afastado a partir de amanhã; ninguém que está em paz pode ser afastado.
  await assert.rejects(setSidelined(db, who, club, c.id, true), code('invalid_request', 'stage'));
  room = await setSidelined(db, who, club, a.id, true);
  assert.equal(room.players[0]!.sidelinedUntil, '2027-02-16');
  await setSidelined(db, who, club, b.id, true);
  const named = async () => { const l = await suggestedLineup(db, who, x.team); return [...l.starters, ...l.bench].map((p) => p.playerId); };
  await walkTo(db, x.u, '2027-02-02');
  assert.deepEqual((await named()).filter((id) => id === a.id || id === b.id), []);
  await setSidelined(db, who, club, b.id, false);
  assert.equal((await dressingRoom(db, who, club)).players.find((p) => p.player.id === b.id)!.sidelinedUntil, null);
  assert.deepEqual([d.id === a.id, (await checkIntegrity(db, 4)).flatMap((y) => y.problems)], [false, []]);

  // Prometida a saída, a queixa só esfria.
  await setSidelined(db, who, club, a.id, false);
  await walkTo(db, x.u, '2027-02-08');
  const heat = async (id: string, on: string) => (await db.query(`SELECT heat FROM squad.unrest WHERE player_id = $1 AND week = $2`, [id, on])).rows[0]?.heat as number | undefined;
  await x.week('2027-02-08');
  assert.equal(await heat(a.id, '2027-02-08'), 75);
  // O prazo passou e ele continua aqui: volta pior.
  await x.week('2027-06-07');
  assert.ok((await heat(a.id, '2027-06-07'))! >= UNREST.exit * UNREST.temper[1]);
});

test('briga: uma resposta por vez, multa que sai do salário, e quem não tem cargo não vê', async (t) => {
  const x = await setup(t), { db, club, who, men } = x, [a, b] = men as [typeof men[number], typeof men[number]];
  await walkTo(db, x.u, '2027-02-01');
  const fight = async (day: string, one: string, two: string | null) => (await db.query(`INSERT INTO squad.quarrel (universe_id, club_id, player_id, other_id, happened_on) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [x.u, club, one, two, day])).rows[0].id as string;
  const q1 = await fight('2027-01-25', a.id, b.id), q2 = await fight('2027-02-01', a.id, null);
  const room = await dressingRoom(db, who, club), seen = room.quarrels.find((q) => q.id === q1)!;
  assert.deepEqual([room.quarrels.map((q) => q.kind), seen.answerUntil, seen.ruling], [['coach', 'teammates'], '2027-02-07', null]);
  const fine = seen.players.find((p) => p.id === b.id)!.fineCents!, cash = () => inTx(db, (tx) => balance(tx, club, 'cash')), before = await cash();
  await assert.rejects(answerQuarrel(db, who, club, q1, { kind: 'fine', blamedId: b.id, fineCents: '1' }), code('version_conflict'));
  await assert.rejects(answerQuarrel(db, who, club, q1, { kind: 'fine', blamedId: men[5]!.id, fineCents: fine }), code('invalid_request', 'blamedId'));
  const after = await answerQuarrel(db, who, club, q1, { kind: 'fine', blamedId: b.id, fineCents: fine });
  assert.deepEqual(await answerQuarrel(db, who, club, q1, { kind: 'fine', blamedId: b.id, fineCents: fine }), after);
  assert.equal(await cash() - before, BigInt(fine));
  await assert.rejects(answerQuarrel(db, who, club, q1, { kind: 'mediate' }), code('version_conflict'));
  const talked = (await answerQuarrel(db, who, club, q2, { kind: 'mediate' })).quarrels.find((q) => q.id === q2)!.ruling!;
  assert.deepEqual([talked.kind, typeof talked.worked, talked.fineCents], ['mediate', 'boolean', null]);
  const rows = (await squadLife(db, who, x.team)).players.filter((p) => p.reasons.some((r) => r.code === 'row')).map((p) => p.playerId).sort();
  assert.deepEqual(rows, [a.id, b.id].sort());
  const stranger = await x.login('curioso');
  assert.equal((await x.call('GET', `/v1/clubs/${club}/dressing-room`, { token: stranger })).status, 403);
  assert.equal((await x.call('PUT', `/v1/clubs/${club}/quarrels/999999/`.replace(/\/$/, ''), { token: x.token, body: { kind: 'mediate' } })).status, 404);
  await walkTo(db, x.u, '2027-02-20');
  await assert.rejects(answerQuarrel(db, who, club, await fight('2027-02-02', a.id, b.id), { kind: 'mediate' }), code('invalid_request', 'quarrel'));
});

test('o vestiário se repete igual com a mesma semente, e má fase longa acaba em queixa', async (t) => {
  const run = async () => {
    const x = await setup(t);
    // Titulares mal pagos por meses.
    await x.db.query(`UPDATE contracts.contract SET wage_cents_month = 100000 WHERE club_id = $1`, [x.club]);
    for (let day = '2027-02-01'; day <= '2027-04-26'; day = new Date(Date.parse(day) + 7 * 86_400_000).toISOString().slice(0, 10)) await x.week(day);
    return (await x.db.query(`SELECT p.full_name n, u.week::text w, u.heat, u.stage, u.causes FROM squad.unrest u JOIN players.player p ON p.id = u.player_id ORDER BY 1, 2`)).rows;
  };
  const [one, two] = [await run(), await run()];
  assert.deepEqual(one, two);
  assert.ok(one.some((r) => r.stage === 'complains') && one.every((r) => r.causes.includes('wage') || r.causes.includes('ambition') || r.causes.includes('raise') || r.heat < 40), JSON.stringify(one.slice(0, 5)));
});

test('quem quer sair força a saída: o treino mal feito é dele, a declaração pesa no grupo, e afastar quase a apaga', () => {
  const said = [{ playerId: 'a', kind: 'statement' as const, days: 0 }], none = new Set<string>();
  assert.equal(outburstEffect(said, 'b', none), OUTBURST.group);
  assert.ok(outburstEffect(said, 'b', new Set(['a'])) > OUTBURST.group);
  assert.equal(outburstEffect([...said, ...said, ...said], 'b', none), OUTBURST.groupMost);
  assert.equal(outburstEffect([{ playerId: 'a', kind: 'slack', days: 0 }], 'a', none), OUTBURST.slack);
  assert.equal(outburstEffect([{ playerId: 'a', kind: 'slack', days: 0 }], 'b', none), 0);
  assert.equal(outburstEffect([{ playerId: 'a', kind: 'slack', days: OUTBURST.slackFades }], 'a', none), 0);
});

test('empresário pede aumento: aceitar troca o salário a partir de amanhã, uma resposta só, e o valor é o que a pessoa leu', async (t) => {
  const { db, u, club, who } = await setup(t);
  const p = (await db.query<{ id: string; w: string }>(`SELECT c.player_id id, c.wage_cents_month::text w FROM contracts.contract c JOIN academy.squad_member s ON s.player_id = c.player_id AND s.period @> '2027-03-01'::date
    JOIN clubs.team t ON t.id = s.team_id AND t.category = 'men_first' WHERE c.club_id = $1 AND c.period @> (SELECT current_day FROM world.universe WHERE id = $2) ORDER BY c.wage_cents_month LIMIT 2`, [club, u])).rows;
  const ask = async (id: string, wage: number) => (await db.query<{ id: string }>(`INSERT INTO squad.raise_request (universe_id, club_id, player_id, made_on, reason, wage_cents_month)
    SELECT id, $2, $3, current_day, 'valued', $4 FROM world.universe WHERE id = $1 RETURNING id`, [u, club, id, wage])).rows[0]!.id;
  const [a, b] = p, wage = Number(a!.w) + 1000, one = await ask(a!.id, wage), two = await ask(b!.id, Number(b!.w) + 1000);
  const before = await dressingRoom(db, who, club);
  assert.equal(before.raises.length, 2);
  await assert.rejects(answerRaise(db, who, club, one, { accept: true, wageCentsMonth: String(wage + 1) }), code('version_conflict'));
  const after = await answerRaise(db, who, club, one, { accept: true, wageCentsMonth: String(wage) });
  assert.equal(after.raises.find((r) => r.id === one)!.accepted, true);
  assert.equal((await db.query(`SELECT wage_cents_month::text w FROM contracts.contract WHERE club_id = $1 AND player_id = $2 AND period @> (SELECT current_day + 1 FROM world.universe WHERE id = $3)`, [club, a!.id, u])).rows[0].w, String(wage));
  await answerRaise(db, who, club, one, { accept: true, wageCentsMonth: String(wage) });
  await assert.rejects(answerRaise(db, who, club, one, { accept: false, wageCentsMonth: String(wage) }), code('version_conflict'));
  assert.equal((await answerRaise(db, who, club, two, { accept: false, wageCentsMonth: String(Number(b!.w) + 1000) })).raises.find((r) => r.id === two)!.accepted, false);
  await checkIntegrity(db);
});

test('quem pede para ficar: aceitar estende o contrato por mais temporadas, sem contraproposta', async (t) => {
  const { db, u, club, who } = await setup(t);
  const p = (await db.query<{ id: string; w: string; until: string }>(`SELECT c.player_id id, c.wage_cents_month::text w, upper(c.period)::text "until" FROM contracts.contract c JOIN academy.squad_member s ON s.player_id = c.player_id AND s.period @> '2027-03-01'::date
    JOIN clubs.team t ON t.id = s.team_id AND t.category = 'men_first' WHERE c.club_id = $1 AND c.period @> (SELECT current_day FROM world.universe WHERE id = $2) AND upper(c.period) <= '2029-01-01' ORDER BY c.wage_cents_month LIMIT 1`, [club, u])).rows[0]!;
  const asked = String(raiseAsk('loyal', Number(p.w), 0, Number(p.w) * 10));
  const id = (await db.query<{ id: string }>(`INSERT INTO squad.raise_request (universe_id, club_id, player_id, made_on, reason, wage_cents_month)
    SELECT id, $2, $3, current_day, 'loyal', $4 FROM world.universe WHERE id = $1 RETURNING id`, [u, club, p.id, asked])).rows[0]!.id;
  const ask = (await dressingRoom(db, who, club)).raises[0]!;
  assert.ok(ask.reason === 'loyal' && ask.seasons === 2 && ask.counters.length === 0);
  await assert.rejects(answerRaise(db, who, club, id, { accept: true, wageCentsMonth: asked, counter: 'middle' }), code('invalid_request', 'counter'));
  await answerRaise(db, who, club, id, { accept: true, wageCentsMonth: asked });
  const now = (await db.query<{ w: string; until: string }>(`SELECT wage_cents_month::text w, upper(period)::text "until" FROM contracts.contract WHERE club_id = $1 AND player_id = $2 AND period @> (SELECT current_day + 1 FROM world.universe WHERE id = $3)`, [club, p.id, u])).rows[0]!;
  assert.equal(now.w, asked);
  assert.equal(Number(now.until.slice(0, 4)), Number(p.until.slice(0, 4)) + 2);
});

test('o pedido tem teto, e a contraproposta custa menos que o pedido', () => {
  assert.equal(raiseAsk('valued', 1_000_000, 9_000_000, 9_000_000), 2_000_000, 'nunca mais que o dobro');
  assert.equal(raiseAsk('valued', 1_000_000, 9_000_000, 1_200_000), 1_440_000, 'nem muito acima do maior salário do elenco');
  assert.equal(raiseAsk('offer', 1_000_000, 500_000, 5_000_000), 1_300_000);
  assert.deepEqual(counterTerms('middle', '1000000', '2000000'), { wageCentsMonth: '1500000', bonusCents: null });
  for (const [now, asked] of [[121_574_000, 121_774_000], [121_574_000, 158_047_000], [500_000, 500_002]] as const)
    for (const kind of ['middle', 'longer'] as const) assert.equal(counterTerms(kind, String(now), String(asked)).wageCentsMonth, String((now + asked) / 2), `${kind}: a média do salário de hoje e do pedido`);
  assert.deepEqual(counterTerms('bonus', '1000000', '2000000'), { wageCentsMonth: '1000000', bonusCents: '6000000' });
});

test('contraproposta: o empresário responde na hora, uma vez, e o contrato e o caixa só mudam se ele aceitar', async (t) => {
  const { db, u, club, who } = await setup(t);
  const men = (await db.query<{ id: string; w: string }>(`SELECT c.player_id id, c.wage_cents_month::text w FROM contracts.contract c JOIN academy.squad_member s ON s.player_id = c.player_id AND s.period @> '2027-03-01'::date
    JOIN clubs.team t ON t.id = s.team_id AND t.category = 'men_first' WHERE c.club_id = $1 AND c.period @> (SELECT current_day FROM world.universe WHERE id = $2) ORDER BY c.wage_cents_month LIMIT 3`, [club, u])).rows;
  const contract = async (id: string) => (await db.query<{ w: string; until: string }>(`SELECT wage_cents_month::text w, upper(period)::text until FROM contracts.contract WHERE club_id = $1 AND player_id = $2 ORDER BY lower(period) DESC LIMIT 1`, [club, id])).rows[0]!;
  const cashOf = () => inTx(db, (tx) => balance(tx, club, 'cash'));
  for (const [n, kind] of (['middle', 'longer', 'bonus'] as const).entries()) {
    const p = men[n]!, asked = String(Number(p.w) + 2000), was = await contract(p.id), cash = await cashOf();
    const id = (await db.query<{ id: string }>(`INSERT INTO squad.raise_request (universe_id, club_id, player_id, made_on, reason, wage_cents_month)
      SELECT id, $2, $3, current_day, 'valued', $4 FROM world.universe WHERE id = $1 RETURNING id`, [u, club, p.id, asked])).rows[0]!.id;
    const terms = (await dressingRoom(db, who, club)).raises.find((r) => r.id === id)!.counters.find((x) => x.kind === kind)!;
    const r = (await answerRaise(db, who, club, id, { accept: true, wageCentsMonth: asked, counter: kind })).raises.find((x) => x.id === id)!;
    assert.equal(r.offer, kind);
    const now = await contract(p.id);
    assert.equal(now.w, r.accepted ? terms.wageCentsMonth : was.w, kind);
    assert.equal(now.until > was.until, r.accepted === true && kind === 'longer', kind);
    assert.equal(cash - await cashOf(), r.accepted && kind === 'bonus' ? BigInt(terms.bonusCents!) : 0n, kind);
    await answerRaise(db, who, club, id, { accept: true, wageCentsMonth: asked, counter: kind });
    await assert.rejects(answerRaise(db, who, club, id, { accept: true, wageCentsMonth: asked }), code('version_conflict'));
  }
  assert.deepEqual((await checkIntegrity(db)).flatMap((c) => c.problems), []);
});

test('o atleta feliz: liderança satisfeita acalma, e quem joga o que espera pode pedir para ficar', () => {
  const m = { expected: .7, share: .7, games: 6 };
  assert.ok(satisfied(m, 'calm') && !satisfied(m, 'complains') && !satisfied({ ...m, share: .4 }, 'calm') && !satisfied({ ...m, expected: .2 }, 'calm') && !satisfied({ ...m, games: 2 }, 'calm'));
  assert.ok(weeks({ gap: .75, led: true }, 8).at(-1)!.heat < weeks({ gap: .75 }, 8).at(-1)!.heat);
  assert.equal(raiseAsk('loyal', 100_000, 500_000, 1_000_000), 105_000);
});

test('mais jogos prometidos aliviam por um tempo e voltam piores se não vierem', () => {
  const at = (play: 'waiting' | 'broken' | null, gap = .75) => weeks({ gap, play }, 8).at(-1)!;
  assert.ok(at('waiting').heat < at(null).heat * .5 && at('broken').heat > at(null).heat, `${at('waiting').heat} ${at(null).heat} ${at('broken').heat}`);
  // Meta não cumprida pesa mesmo em quem esperava pouco.
  assert.ok(at('broken', 0).heat > 0);
  assert.deepEqual([goalOf(.3, 8), goalOf(.5, 4), goalOf(.3, 0), goalOf(.3, 1)], [3, 2, 0, 1]);
});

test('vestiário: prometer mais jogos e multar quem força a saída, uma vez cada', async (t) => {
  const x = await setup(t), { db, club, who, men } = x, [a, b] = men as [typeof men[number], typeof men[number]];
  await walkTo(db, x.u, '2027-02-01');
  await db.query(`INSERT INTO squad.unrest VALUES ($1,$2,$3,'2027-02-01',60,'complains','{minutes}'), ($1,$2,$4,'2027-02-01',80,'wants_out','{ambition}')`, [x.u, club, a.id, b.id]);
  await assert.rejects(promiseGames(db, who, club, b.id), code('invalid_request', 'promise'));
  const after = await promiseGames(db, who, club, a.id), mine = after.players.find((p) => p.player.id === a.id)!;
  assert.ok(mine.promisedUntil === '2027-04-02' && !mine.canPromise);
  assert.ok(mine.pledge?.until === '2027-04-02' && mine.pledge.played <= mine.pledge.games && mine.pledge.left > 0);
  // Há sempre meta, mesmo para quem esperava jogar pouco.
  assert.ok(mine.pledge.need >= 1 && mine.promiseGoal === null);
  await promiseGames(db, who, club, a.id);
  assert.equal((await db.query('SELECT 1 FROM squad.play_promise')).rowCount, 1);
  await db.query(`INSERT INTO squad.outburst (universe_id, club_id, player_id, happened_on, kind) VALUES ($1,$2,$3,'2027-02-01','slack')`, [x.u, club, b.id]);
  const burst = (await dressingRoom(db, who, club)).outbursts[0]!;
  await assert.rejects(fineOutburst(db, who, club, b.id, burst.on, '1'), code('version_conflict'));
  const fined = (await fineOutburst(db, who, club, b.id, burst.on, burst.fineCents!)).outbursts[0]!;
  assert.ok(fined.fineCents === null && fined.fined?.cents === burst.fineCents);
  await fineOutburst(db, who, club, b.id, burst.on, burst.fineCents!);
  assert.equal((await db.query('SELECT 1 FROM squad.outburst_fine')).rowCount, 1);
});

test('promessa de aumento: com pedido aberto, prazo de 30, 60 ou 90 dias; quebra só se o salário não chegou ao prometido', async (t) => {
  const x = await setup(t), { db, men, u, club, who } = x, [a] = men as [typeof men[number]];
  await walkTo(db, u, '2027-02-01');
  await x.row(a.id, '2027-02-01', 50, 'complains');
  const current = Number((await db.query<{ w: string }>(`SELECT wage_cents_month::text w FROM contracts.contract WHERE club_id = $1 AND player_id = $2 AND period @> '2027-02-01'::date`, [club, a.id])).rows[0]!.w);
  await db.query(`INSERT INTO squad.raise_request (universe_id, club_id, player_id, made_on, reason, wage_cents_month) VALUES ($1,$2,$3,'2027-02-01','valued',$4)`, [u, club, a.id, String(Math.round(current * 1.2))]);
  await assert.rejects(promiseRaiseFor(db, who, club, a.id, 45), code('invalid_request', 'days'));
  await promiseRaiseFor(db, who, club, a.id, 60);
  await promiseRaiseFor(db, who, club, a.id, 30);
  const rows = (await db.query<{ until: string; wage: string }>(`SELECT until::text until, wage_cents_month::text wage FROM squad.raise_promise WHERE club_id = $1 AND player_id = $2`, [club, a.id])).rows;
  assert.deepEqual(rows.map((r) => r.until), ['2027-04-02'], 'uma promessa por atleta por temporada: a segunda não entra');
  const [promise] = await raisePromisesOf(db, [club], '2027-04-03');
  assert.ok(promise && promise.wage === Number(rows[0]!.wage));
  assert.equal(raisePromiseBroken({ until: promise!.until, wage: promise!.wage }, promise!.wage - 1, '2027-04-03'), true, 'passou o prazo e o salário não subiu');
  assert.equal(raisePromiseBroken({ until: promise!.until, wage: promise!.wage }, promise!.wage, '2027-04-03'), false, 'salário subiu: cumprida');
  assert.equal(raisePromiseBroken({ until: promise!.until, wage: promise!.wage }, promise!.wage - 1, '2027-03-30'), false, 'no prazo ainda não quebrou');
});

