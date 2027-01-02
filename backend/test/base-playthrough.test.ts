import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { start } from './api-support.ts';

// Jogar a base como pessoa, pelas rotas que a tela chama: academia, observação de um garoto de 17 e pedido de empréstimo.
test('base como pessoa: academia abre, observação de garoto da base começa e empréstimo de menor é recusado com motivo', async (t) => {
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 4 }, 21);
  const club = (await db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id LIMIT 1', [u])).rows[0]!.id;
  const token = await x.login('pessoa');
  assert.equal((await x.call('POST', `/v1/clubs/${club}/claim`, { token })).status, 200);
  const academy = await x.call('GET', `/v1/clubs/${club}/academy`, { token });
  assert.equal(academy.status, 200);
  assert.equal(academy.body.canScout, true, 'o dono pode observar');
  const kid = (await db.query<{ id: string }>(`SELECT p.id FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id JOIN players.player p ON p.id = s.player_id
    WHERE t.club_id = $1 AND t.category = 'men_u17' AND upper_inf(s.period) ORDER BY p.id LIMIT 1`, [club])).rows[0]!.id;
  const before = await x.call('GET', `/v1/players/${kid}`, { token });
  assert.ok(['normal', 'prodigy', 'late'].includes(before.body.growth.pace) && before.body.growth.paceSpread === 15, 'o dono vê o ritmo do próprio garoto sem observação, com faixa de 15');
  const buy = await x.call('POST', `/v1/clubs/${club}/players/${kid}/watch`, { token, body: { costCents: String(before.body.watch?.costCents ?? 300000) } });
  assert.equal(buy.status, 200);
  assert.ok(buy.body.watchingUntil > '2027-01-10', 'a observação segue até uma data depois de hoje');
  const loan = await x.call('GET', `/v1/clubs/${club}/players/${kid}/loan-options`, { token });
  assert.equal(loan.status, 200);
  assert.equal(loan.body.blocked.code, 'loan_refused');
  assert.deepEqual(loan.body.blocked.fields, ['under_18'], 'menor de 18 não empresta, e a resposta diz o motivo');
});
