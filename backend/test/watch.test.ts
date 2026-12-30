import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { inTx, type Db } from '../src/platform/db.ts';
import { deliverAlerts, recordAlerts, webhook } from '../src/app/alert-delivery.ts';
import { evaluate, type Alert } from '../src/app/alerts.ts';
import { watchIntegrity } from '../src/app/integrity-watch.ts';
import { summary } from '../src/app/ops.ts';
import { completeMatch } from '../src/modules/matches/contract.ts';
import { freshDb, seed } from './support.ts';

const url = (db: Db): string => (db.options as { connectionString: string }).connectionString;
const alert = (rule: string, subject: string): Alert => ({ rule, severity: 'critical', subject, value: 3, threshold: 3, detail: 'parado' });
const rows = async (db: Db) => (await db.query(`SELECT rule, subject, resolved_at IS NOT NULL resolved, fired_sent_at IS NOT NULL told, resolved_sent_at IS NOT NULL "toldEnd" FROM platform.alert ORDER BY id`)).rows;

test('conferência automática: uma por dia e por vez, e o que ela acha vira alerta crítico', async (t) => {
  const db = await freshDb(t), s = await seed(db);
  await completeMatch(db, s.match);
  assert.equal((await summary(db)).integrity, null);
  // Dois servidores ao mesmo tempo: uma conferência só.
  const both = await Promise.all([watchIntegrity(url(db)), watchIntegrity(url(db))]);
  assert.equal(both.filter(Boolean).length, 1);
  let r = await summary(db);
  assert.deepEqual([r.integrity!.error, r.integrity!.problems, evaluate(r)], [null, [], []]);
  assert.equal(await watchIntegrity(url(db)), null, 'ainda não é hora');

  await inTx(db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query('UPDATE matches.match SET home_score = home_score + 1'); });
  const tomorrow = () => new Date(Date.now() + 25 * 3_600_000);
  assert.ok(await watchIntegrity(url(db), tomorrow));
  r = await summary(db);
  assert.deepEqual(r.integrity!.problems.map((p) => [p.check, p.count]), [['replay_mismatch', 1]]);
  assert.deepEqual(evaluate(r).map((a) => [a.rule, a.severity, a.subject]), [['integrity_problem', 'critical', 'check:replay_mismatch']]);
  await assert.rejects(db.query('DELETE FROM platform.integrity_run'), /append-only/);
});

test('sem conseguir conferir, avisa, tenta de novo em uma hora e não apaga o que já sabia', async (t) => {
  const db = await freshDb(t), runner = process.env['WFE_MATCH_RUNNER'];
  await seed(db);
  assert.ok(await watchIntegrity(url(db)));
  const later = (h: number) => () => new Date(Date.now() + h * 3_600_000);
  process.env['WFE_MATCH_RUNNER'] = '/nao/existe';
  try { assert.ok('error' in (await watchIntegrity(url(db), later(25)))!); } finally { process.env['WFE_MATCH_RUNNER'] = runner; }
  const r = await summary(db);
  assert.match(r.integrity!.error!, /WFE_MATCH_RUNNER/);
  assert.ok(r.integrity!.checkedAt, 'a conferência anterior continua valendo');
  assert.deepEqual(evaluate(r).map((a) => [a.rule, a.severity]), [['integrity_failing', 'warning']]);
  assert.equal(await watchIntegrity(url(db), later(25.5)), null);
  assert.ok(await watchIntegrity(url(db), later(26.5)));
  assert.deepEqual(evaluate(await summary(db)), []);
  assert.deepEqual(evaluate({ ...r, integrity: { checkedAt: new Date(), ageHours: 72, error: null, problems: [] } }).map((a) => a.rule), ['integrity_late']);
});

async function inbox(t: TestContext) {
  const got: { text: string; content: string; alerts: { rule: string; state: string }[] }[] = [], state = { status: 200 };
  const server = createServer((q, a) => { let b = ''; q.on('data', (c) => { b += c; }); q.on('end', () => { if (state.status === 200) got.push(JSON.parse(b)); a.writeHead(state.status, state.status === 302 ? { location: 'http://127.0.0.1:1/' } : {}).end(); }); });
  await new Promise<void>((ok) => { server.listen(0, '127.0.0.1', ok); });
  t.after(() => server.close());
  return { got, state, to: webhook(`http://127.0.0.1:${(server.address() as AddressInfo).port}/segredo`) };
}

test('alerta: um por assunto, enviado quando surge e quando passa, e repetido até o destino aceitar', async (t) => {
  const db = await freshDb(t), box = await inbox(t), a = alert('world_failing', 'universe:1'), b = alert('match_failing', 'match:2');
  await Promise.all([recordAlerts(db, [a, b]), recordAlerts(db, [a, b])]); // dois servidores
  assert.equal((await rows(db)).length, 2);
  for (const status of [500, 302]) {
    box.state.status = status;
    await assert.rejects(deliverAlerts(db, box.to), (e: Error) => { assert.match(e.message, /envio de alertas/); assert.ok(!e.message.includes('segredo')); return true; });
  }
  box.state.status = 200;
  assert.equal(await deliverAlerts(db, box.to), 2);
  assert.equal(await deliverAlerts(db, box.to), 0, 'o que já saiu não se repete');
  await recordAlerts(db, [b]);
  assert.equal(await deliverAlerts(db, box.to), 1);
  assert.deepEqual(box.got.map((g) => g.alerts.map((x) => [x.rule, x.state])), [[['world_failing', 'firing'], ['match_failing', 'firing']], [['world_failing', 'resolved']]]);
  assert.match(box.got[0]!.text, /^CRÍTICO world_failing em universe:1: parado\n/);
  assert.deepEqual(await rows(db), [
    { rule: 'world_failing', subject: 'universe:1', resolved: true, told: true, toldEnd: true }, { rule: 'match_failing', subject: 'match:2', resolved: false, told: true, toldEnd: false }]);
  // Voltou: é outro alerta. O que surgiu e passou antes de sair chega uma vez, já resolvido.
  await recordAlerts(db, [a, b]); await recordAlerts(db, [b]);
  assert.equal(await deliverAlerts(db, box.to), 1);
  assert.equal(box.got[2]!.alerts[0]!.state, 'resolved');
  assert.equal(await deliverAlerts(db, box.to), 0);
  // Ligar o envio hoje não despeja alertas antigos que nunca saíram.
  await db.query(`INSERT INTO platform.alert (rule, subject, severity, value, threshold, detail, server, fired_at) VALUES ('x', 'y', 'warning', 1, 1, '', 's', now() - interval '2 days')`);
  assert.equal(await deliverAlerts(db, box.to), 0);
  await assert.rejects(db.query('DELETE FROM platform.alert'), /append-only/);
});

test('o endereço dos alertas só vale por HTTPS ou na própria máquina', () => {
  assert.equal(webhook('https://exemplo.test/x').hostname, 'exemplo.test');
  for (const bad of ['http://exemplo.test/x', 'ftp://exemplo.test', 'segredo']) assert.throws(() => webhook(bad), (e: Error) => /WFE_ALERT_WEBHOOK/.test(e.message) && !e.message.includes(bad));
});
