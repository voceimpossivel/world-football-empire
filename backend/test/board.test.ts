import test from 'node:test';
import assert from 'node:assert/strict';
import { inTx, type Db } from '../src/platform/db.ts';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { standingOf } from '../src/app/world/board.ts';
import { claimClub, retireUser } from '../src/app/claims.ts';
import { answerJob, career, clubBoard } from '../src/app/board.ts';
import { BOARD, confidenceOf, goalFor, judge } from '../src/modules/board/contract.ts';
import { freshDb } from './support.ts';
import { fakeEngine, runTo } from './world-support.ts';

test('a meta sai do tamanho do clube na divisão', () => {
  assert.deepEqual([1, 5, 10, 18].map((rank) => goalFor(rank, 20, 1).goal), ['title', 'top', 'upper_half', 'survive']);
  assert.deepEqual(goalFor(1, 20, 2), { goal: 'promotion', target: 5 });
  assert.deepEqual(goalFor(20, 20, 1), { goal: 'survive', target: 16 });
  for (const teams of [4, 8, 20, 24]) for (let rank = 1; rank <= teams; rank++) {
    const { target } = goalFor(rank, teams, 1);
    assert.ok(target >= 1 && target <= teams, `${rank}/${teams}: ${target}`);
  }
});

test('campanha na meta não é cobrada; demitir pede três reuniões seguidas', () => {
  const at = (position: number, points: number) => confidenceOf({ target: 10, teams: 20, position, played: 20, points, games: 5, money: 'ok' });
  assert.ok(at(10, 7) >= BOARD.calm, 'o clube mediano na meta');
  assert.ok(at(13, 5) >= BOARD.angry, 'um pouco abaixo e sem embalo ainda não é cobrança');
  assert.ok(at(19, 1) < BOARD.angry, 'perto da lanterna e sem ganhar');
  assert.ok(at(3, 13) >= BOARD.happy);
  assert.equal(judge('ok', 10, false), 'warning');
  assert.equal(judge('warning', 10, false), 'ultimatum');
  assert.equal(judge('ultimatum', 10, false), 'dismissed');
  assert.equal(judge('warning', 35, false), 'warning', 'entre as faixas nada anda');
  assert.equal(judge('ultimatum', 55, false), 'ok');
  assert.equal(judge('ultimatum', 5, true), 'ok');
});

const one = async <T extends Record<string, unknown>>(db: Db, sql: string, args: unknown[] = []): Promise<T> => (await db.query<T>(sql, args)).rows[0]!;

test('a diretoria demite, outro clube convida, e o currículo guarda as duas passagens', async (t) => {
  // Com a chave desligada a demissão não acontece: o teste liga só aqui, para cobrir o caminho que a chave guarda.
  (BOARD as { dismissals: boolean }).dismissals = true;
  t.after(() => { (BOARD as { dismissals: boolean }).dismissals = false; });
  fakeEngine(t);
  const db = await freshDb(t), { universeId } = await foundUniverse(db, { ...smallUniverse, clubsPerDivision: 8 }, 13);
  await runTo(db, universeId, '2027-09-30');
  // O clube em que a diretoria está mais brava hoje.
  const clubs = (await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY id', [universeId])).rows;
  const moods = await inTx(db, async (tx) => {
    const out = [];
    for (const c of clubs) { const s = await standingOf(tx, c.id, '2027-09-30'); if (s) out.push({ id: c.id, ...s }); }
    return out.sort((a, b) => a.confidence - b.confidence);
  });
  // A trava: só quem está fora da metade de cima pode ser demitido.
  const worst = moods.find((m) => m.position !== null && m.position > Math.ceil(m.teams / 2))!;
  assert.ok(worst.confidence < BOARD.angry, `ninguém mal o bastante: ${worst.confidence}`);
  const user = (await one<{ id: string }>(db, `INSERT INTO identity.app_user (handle) VALUES ('tecnico') RETURNING id`)).id;
  await claimClub(db, user, worst.id);
  // Como quem chegou em janeiro e já levou o ultimato em abril.
  await db.query(`UPDATE board.spell SET from_day = '2027-01-10' WHERE club_id = $1`, [worst.id]);
  await db.query(`INSERT INTO board.review (spell_id, day, goal, target, teams, position, confidence, verdict) SELECT id, '2027-08-31', 'survive', 6, 8, 8, 10, 'ultimatum' FROM board.spell WHERE club_id = $1`, [worst.id]);
  await advanceDay(db, universeId);

  assert.equal((await one<{ control: string }>(db, 'SELECT control FROM clubs.club WHERE id = $1', [worst.id])).control, 'ai');
  assert.equal((await db.query(`SELECT 1 FROM press.news WHERE code = 'manager_dismissed' AND club_id = $1`, [worst.id])).rowCount, 1);
  const after = await career(db, user);
  assert.deepEqual(after.spells.map((s) => [s.club.id, s.ended]), [[worst.id, 'dismissed']]);
  assert.ok(after.spells[0]!.won + after.spells[0]!.drawn + after.spells[0]!.lost > 0);
  assert.ok(after.offers.length >= 1 && after.offers.every((o) => o.reason === 'dismissed' && o.club.id !== worst.id), JSON.stringify(after.offers));
  await assert.rejects(claimClub(db, user, worst.id), { code: 'club_not_claimable' });

  const offer = after.offers[0]!;
  await assert.rejects(answerJob(db, '999999', offer.id, true));
  assert.deepEqual(await answerJob(db, user, offer.id, true), { accepted: true, clubId: offer.club.id });
  const now = await career(db, user);
  assert.deepEqual([now.offers.length, now.spells.map((s) => [s.club.id, s.to === null])], [0, [[offer.club.id, true], [worst.id, false]]]);
  const board = await clubBoard(db, user, offer.club.id);
  assert.ok(board.standing && board.verdict === 'ok');

  await inTx(db, (tx) => retireUser(tx, user));
  assert.equal((await db.query('SELECT 1 FROM board.spell')).rowCount, 0);
});
