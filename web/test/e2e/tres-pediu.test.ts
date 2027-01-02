/** Três pessoas; ninguém marca o terceiro como ausente. O dia espera os 30 minutos depois do primeiro pronto, e só então anda. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { paceFor } from '../../../backend/src/app/universe/requests.ts';
import { foundUniverse } from '../../../backend/src/app/world/found.ts';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { claimClub } from '../../../backend/src/app/claims.ts';
import { registerWorld } from '../../../backend/src/modules/permissions/contract.ts';
import { setPace } from '../../../backend/src/modules/world/contract.ts';
import { inTx } from '../../../backend/src/platform/db.ts';
import { Pacer } from '../../../backend/src/app/world/pacer.ts';
import { PASSWORD, stack } from './stack.ts';
import { setReady } from '../../../backend/src/modules/permissions/worlds.ts';

const PHONE = { viewport: { width: 390, height: 844 } };
const shot = async (page: import('playwright-core').Page, name: string) => { if (process.env['SHOT']) await page.screenshot({ path: `${process.env['SHOT']}-${name}.png` }); };

test('captura: barra com quem pediu mais tempo, 390 de largura', async (t) => {
  process.env['WFE_MATCH_RUNNER'] = new URL('../../../backend/test/fake-engine.mjs', import.meta.url).pathname;
  const s = await stack(t);
  const u = (await foundUniverse(s.db, { ...smallUniverse, countries: 1, confederations: 1, squads: { men_first: 24, men_u20: 20, men_u17: 20 } }, 5, { name: 'Prazo', kind: 'custom' })).universeId;
  await inTx(s.db, async (tx) => { await registerWorld(tx, { universeId: u, mode: 'shared', hostUserId: s.s.users[0]!, maxMembers: 4 }); await setPace(tx, u, paceFor(null)); });
  const third = (await s.db.query<{ id: string }>(`INSERT INTO identity.app_user (handle) VALUES ('coach2') RETURNING id`)).rows[0]!.id;
  await s.db.query(`INSERT INTO identity.external_identity (issuer, subject, user_id) VALUES ('test','coach2',$1)`, [third]);
  s.login.users.set('coach2@teste.local', { sub: 'coach2', password: PASSWORD });
  (s.s.users as string[]).push(third);
  const clubs = (await s.db.query<{ id: string }>('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY id LIMIT 3', [u])).rows.map((r) => r.id);
  for (const i of [1, 2]) await s.db.query('INSERT INTO permissions.world_member (universe_id, user_id) VALUES ($1,$2)', [u, s.s.users[i]]);
  for (const i of [0, 1, 2]) await claimClub(s.db, s.s.users[i]!, clubs[i]!);
  const pacer = new Pacer(s.db, { onError: (_, e) => s.logged.push(e) });
  pacer.start(300);
  t.after(() => pacer.stop());
  const day = async () => (await s.db.query<{ d: string }>('SELECT current_day::text d FROM world.universe WHERE id = $1', [u])).rows[0]!.d;

  const host = await s.signedIn('coach0', PHONE);
  await host.goto(`${s.origin}/`);
  const start = await day();
  await host.locator('.world-bar').getByRole('button', { name: /Avançar um dia|Jogar a partida|Avançar duas semanas|Ir ao jogo/ }).first().click();
  const p1 = await s.signedIn('coach1', PHONE);
  await p1.goto(`${s.origin}/`);
  await p1.locator('.world-bar').getByRole('button', { name: /Avançar um dia|Jogar a partida|Avançar duas semanas|Ir ao jogo/ }).first().click();
  await host.waitForTimeout(1500);
  assert.equal(await day(), start, 'o dia andou antes dos 30 minutos');
  await shot(host, 'prazo-espera');
  const gone = await s.signedIn('coach2', PHONE);
  await gone.goto(`${s.origin}/`);
  // coach2 pede mais tempo (esperem por mim).
  await inTx(s.db, (tx) => setReady(tx, u, s.s.users[2]!, null, true));
  await host.goto(`${s.origin}/`);
  await host.locator('.world-bar').waitFor({ timeout: 20_000 });
  await host.waitForTimeout(800);
  if (process.env['SHOT']) await host.screenshot({ path: `${process.env['SHOT']}-pediu-mais-tempo.png` });
  console.log('BARRA ' + (await host.locator('.world-bar').innerText()).slice(0, 400));
  assert.deepEqual([s.problems, s.logged], [[], []]);
});
