import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { advanceDay } from '../src/app/world/clock.ts';
import { payMonthlyFor } from '../src/app/executives.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';
import { fakeEngine } from './world-support.ts';

test('mundo que já existe ganha presidente e diretor em todos os clubes e um mercado, sem bônus e sem repetir', async (t) => {
  fakeEngine(t);
  const db = await freshDb(t), { universeId } = await foundUniverse(db, { ...smallUniverse, clubsPerDivision: 8 }, 13);
  // Simula um mundo feito antes da mudança: nenhum dirigente.
  await db.query('DELETE FROM executives.evaluation WHERE executive_id IN (SELECT id FROM executives.executive WHERE universe_id = $1)', [universeId]);
  await db.query('DELETE FROM executives.executive WHERE universe_id = $1', [universeId]);
  await advanceDay(db, universeId);
  const clubs = Number((await db.query<{ n: string }>('SELECT count(*) n FROM clubs.club WHERE universe_id = $1', [universeId])).rows[0]!.n);
  const filled = await db.query<{ club_id: string; role: string }>(
    `SELECT club_id::text, role FROM executives.executive WHERE universe_id = $1 AND state = 'active'`, [universeId]);
  assert.equal(filled.rows.length, clubs * 2, 'dois cargos por clube');
  for (const role of ['president', 'director']) assert.equal(filled.rows.filter((r) => r.role === role).length, clubs, role);
  const market = Number((await db.query<{ n: string }>(`SELECT count(*) n FROM executives.executive WHERE universe_id = $1 AND state = 'free'`, [universeId])).rows[0]!.n);
  assert.equal(market, 12, 'mercado cheio');
  const bonuses = Number((await db.query<{ n: string }>(`SELECT count(*) n FROM executives.move WHERE universe_id = $1`, [universeId])).rows[0]!.n);
  assert.equal(bonuses, 0, 'quem já estava no cargo não gera movimento nem bônus');
  const postings = Number((await db.query<{ n: string }>(`SELECT count(*) n FROM finance.transaction WHERE idempotency_key LIKE 'executive:%'`)).rows[0]!.n);
  assert.equal(postings, 0, 'nenhum lançamento de dirigente no caixa');
  // Mundo antigo: notas iguais do gerador antigo são refeitas; quem já tem mais de uma avaliação fica como está.
  await db.query(`UPDATE executives.evaluation SET finance = 50, negotiation = 50, youth = 50, fans = 50 WHERE executive_id IN (SELECT id FROM executives.executive WHERE universe_id = $1 AND club_id IS NOT NULL LIMIT 2)`, [universeId]);
  await advanceDay(db, universeId);
  const flat = await db.query<{ n: string }>(`SELECT count(*) n FROM executives.evaluation v JOIN executives.executive e ON e.id = v.executive_id WHERE e.universe_id = $1 AND v.finance = 50 AND v.negotiation = 50 AND v.youth = 50 AND v.fans = 50`, [universeId]);
  assert.equal(Number(flat.rows[0]!.n), 0, 'nenhuma nota igual a 50 repetida depois de refazer');
  // Rodar de novo não cria ninguém.
  await advanceDay(db, universeId);
  const again = Number((await db.query<{ n: string }>(`SELECT count(*) n FROM executives.executive WHERE universe_id = $1`, [universeId])).rows[0]!.n);
  assert.equal(again, clubs * 2 + 12, 'idempotente');

  // Salário mensal: no dia 1 paga o mês anterior, uma vez por dirigente ativo.
  await inTx(db, (tx) => payMonthlyFor(tx, universeId, '2027-02-01'));
  await inTx(db, (tx) => payMonthlyFor(tx, universeId, '2027-02-01'));
  const wages = Number((await db.query<{ n: string }>(`SELECT count(*) n FROM finance.transaction WHERE idempotency_key LIKE 'executive:wages:2027-01:%'`)).rows[0]!.n);
  const active = Number((await db.query<{ n: string }>(`SELECT count(*) n FROM executives.executive WHERE universe_id = $1 AND state = 'active'`, [universeId])).rows[0]!.n);
  assert.equal(wages, active, 'um lançamento de salário por dirigente ativo, sem repetir no mesmo dia');
});
