import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { audit, visible, world } from './stack.ts';

test('a estrela recusa: o motivo e o que dá para fazer aparecem antes de propor, na busca e nos contratos, no celular', async (t) => {
  const s = await world(t, '2027-07-05', { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } }), club = s.u.clubIds.at(-1)!;
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  // Cenário: um clube pequeno com elenco grande demais para ele. A reputação normalmente só muda na virada, então o gatilho é desligado aqui.
  const c = await s.db.connect();
  try { await c.query('SET session_replication_role = replica'); await c.query('UPDATE clubs.club SET reputation = 20 WHERE id = $1', [club]); }
  finally { await c.query('RESET session_replication_role'); c.release(); }
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], club]);
  const page = await s.signedIn('coach0'), shot = async (name: string, at: ReturnType<typeof page.getByText>) => {
    await at.first().evaluate((e) => { e.scrollIntoView({ block: 'center' }); });
    if (process.env['WFE_SHOTS']) await page.screenshot({ path: `${process.env['WFE_SHOTS']}/${name}.png` });
  };
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto(`${s.origin}/club/${club}/contracts`);
  await visible(page, /Não quer renovar: quer jogar em um clube maior/);
  await page.locator('.will summary').first().click();
  await visible(page, /Salário não resolve\./);
  const looks = await audit(page, 'recusa nos contratos 390');
  await shot('recusa-renovar', page.getByText(/Salário não resolve\./));
  // A ficha do mesmo atleta diz por que ele quer sair.
  await page.locator('.risk a').first().click();
  await visible(page, /Não quer renovar: quer jogar em um clube maior\./);
  await visible(page, /Venda antes do fim do contrato, ou ele sai de graça\./);
  looks.push(...await audit(page, 'ficha de quem recusa 390'));
  await shot('recusa-ficha', page.getByText(/Venda antes do fim/));
  await page.goto(`${s.origin}/club/${club}/transfers`);
  // Com uma conversa esperando resposta a tela abre nas propostas: vai para a busca.
  await page.getByRole('button', { name: /^Buscar/ }).first().click();
  await visible(page, /Não joga em clube do seu tamanho agora|Só viria por um salário bem maior|Não viria: quer um clube maior|[Aa]cha o clube pequeno/);
  looks.push(...await audit(page, 'recusa na busca 390'));
  await shot('recusa-contratar', page.getByText(/Não joga em clube do seu tamanho agora|Só viria por um salário bem maior|Não viria: quer um clube maior|[Aa]cha o clube pequeno/));
  if (await page.getByText(/Não joga em clube do seu tamanho agora/).count()) await shot('recusa-jovem', page.getByText(/Não joga em clube do seu tamanho agora/));
  await page.getByRole('button', { name: /^Filtros/ }).click();
  await page.getByLabel('Alcance').selectOption('any');
  await shot('recusa-craque', page.getByText(/Não joga em clube do seu tamanho agora|Só viria por um salário bem maior|Não viria: quer um clube maior/));
  assert.deepEqual(looks, []);
  assert.deepEqual(s.problems, []);
});
