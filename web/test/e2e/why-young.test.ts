import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { audit, visible, world } from './stack.ts';

test('jovem e bom recusa o clube pequeno: a busca diz que não joga em clube do seu tamanho agora, no celular', async (t) => {
  const s = await world(t, '2027-07-05', { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } }), club = s.u.clubIds.at(-1)!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  // Um atleta de 23 anos, no nível de estrela, de um clube grande; o nosso é pequeno. Reputação e atributos são ajustados direto no banco (o gatilho é desligado).
  const big = (await s.db.query<{ player: string; bigClub: string }>(
    `SELECT c.player_id AS player, c.club_id AS "bigClub" FROM contracts.contract c JOIN clubs.club cl ON cl.id = c.club_id
     WHERE c.club_id <> $1 AND c.period @> '2027-07-05'::date ORDER BY cl.reputation DESC LIMIT 1`, [club])).rows[0]!;
  const c = await s.db.connect();
  try {
    await c.query('SET session_replication_role = replica');
    await c.query('UPDATE clubs.club SET reputation = 20 WHERE id = $1', [club]);
    await c.query('UPDATE clubs.club SET reputation = 85 WHERE id = $1', [big.bigClub]);
    await c.query(`UPDATE players.player SET birth_date = '2004-03-01' WHERE id = $1`, [big.player]);
    await c.query(`UPDATE players.attribute_history SET pace = 78, acceleration = 78, stamina = 78, strength = 78, passing = 78, dribbling = 78, finishing = 78, tackling = 78, positioning = 78, goalkeeping = 78, composure = 78 WHERE player_id = $1`, [big.player]);
  } finally { await c.query('RESET session_replication_role'); c.release(); }
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], club]);
  const page = await s.signedIn('coach0'), shot = async (name: string, at: ReturnType<typeof page.getByText>) => {
    await at.first().evaluate((e) => { e.scrollIntoView({ block: 'center' }); });
    if (process.env['WFE_SHOTS']) await page.screenshot({ path: `${process.env['WFE_SHOTS']}/${name}.png` });
  };
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto(`${s.origin}/club/${club}/transfers`);
  await page.getByRole('button', { name: /^Buscar/ }).first().click();
  await page.getByRole('button', { name: /^Filtros/ }).click();
  await page.getByLabel('Alcance').selectOption('any');
  await visible(page, /Não joga em clube do seu tamanho agora/);
  const looks = await audit(page, 'recusa do jovem 390');
  await shot('recusa-jovem', page.getByText(/Não joga em clube do seu tamanho agora/));
  assert.deepEqual(looks, []);
  assert.deepEqual(s.problems, []);
});
