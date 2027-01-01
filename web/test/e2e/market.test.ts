import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../../../backend/src/app/universe/generate.ts';
import { audit, toast, visible, world } from './stack.ts';

const CONFIG = { ...smallUniverse, clubsPerDivision: 4, squads: { men_first: 24, men_u20: 20, men_u17: 20 } };

test('mercado: proposta, contraproposta, aceite e recusa do atleta, com contrato e caixa conferidos no banco', async (t) => {
  const s = await world(t, '2027-01-11', CONFIG), [mine, theirs] = s.u.clubIds as [string, string];
  for (const [i, c] of [mine, theirs].entries()) {
    await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [c]);
    await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[i], c]);
  }
  const names = (await s.db.query<{ id: string; name: string }>('SELECT id, name FROM clubs.club WHERE id = ANY($1) ORDER BY id', [[mine, theirs]])).rows.map((r) => r.name);
  const targets = (await s.db.query<{ id: string; name: string; wage: string }>(`SELECT p.id, p.full_name name, c.wage_cents_month::text wage FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id JOIN players.player p ON p.id = m.player_id JOIN contracts.contract c ON c.player_id = p.id
    WHERE t.club_id = $1 AND t.category = 'men_first' AND p.position <> 'GK' AND p.birth_date < '2005-01-01' ORDER BY p.id LIMIT 2`, [theirs])).rows as [{ id: string; name: string; wage: string }, { id: string; name: string; wage: string }];
  const cash = (c: string) => s.one(`SELECT balance_cents::text v FROM finance.account WHERE club_id = $1 AND code = 'cash'`, [c]);
  const before = [BigInt(await cash(mine)), BigInt(await cash(theirs))] as const;
  const buyer = await s.signedIn('coach0'), seller = await s.signedIn('coach1');
  const whole = (s: string) => Number(s.replace(/\./g, '').replace(',', '.'));
  const text = (n: number) => n.toLocaleString('pt-BR');
  let fee = 0;
  const propose = async (p: { id: string }, wage: string) => {
    await buyer.goto(`${s.origin}/player/${p.id}`);
    await buyer.getByRole('button', { name: 'Fazer proposta' }).click();
    await buyer.getByLabel('Valor pago ao clube').fill('10.000');
    await buyer.getByLabel('Salário por mês').fill('1,50');
    await visible(buyer, 'Digite um número inteiro maior que zero.');
    assert.ok(await buyer.getByRole('button', { name: 'Enviar proposta' }).isDisabled());
    await buyer.getByLabel('Salário por mês').fill(wage);
    await buyer.getByRole('button', { name: 'Enviar proposta' }).click();
    await buyer.getByRole('button', { name: /^Confirmar compra por/ }).click();
    // Dez mil é pouco para uma pessoa vender: a recusa diz os limites, e a proposta seguinte usa o menor.
    const [, min] = /Ofereça entre ([\d.,]+) e /.exec((await buyer.getByText(/Ofereça entre/).textContent())!)!;
    fee = whole(min!);
    await buyer.getByLabel('Valor pago ao clube').fill(text(fee));
    await buyer.getByRole('button', { name: 'Enviar proposta' }).click();
    await buyer.getByRole('button', { name: /^Confirmar compra por/ }).click();
    await toast(buyer).getByText(`Proposta enviada a ${names[1]}.`).waitFor();
  };
  // Pelo celular: o motivo do botão apagado está escrito, "Fechar" cabe em uma linha e o aviso não cobre os atalhos de baixo.
  await buyer.setViewportSize({ width: 390, height: 844 });
  await buyer.goto(`${s.origin}/player/${targets[0].id}`);
  await buyer.getByRole('button', { name: 'Fazer proposta' }).click();
  // Pela ficha a proposta já vem com o valor de referência; sem ele, o motivo do botão apagado aparece.
  assert.notEqual(await buyer.getByLabel('Valor pago ao clube').inputValue(), '');
  await buyer.getByLabel('Valor pago ao clube').fill('');
  await buyer.getByLabel('Salário por mês').fill('');
  await visible(buyer, 'Escreva os valores para enviar.');
  assert.equal(await buyer.getByRole('dialog').getByRole('button', { name: 'Fechar' }).evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getClientRects().length; }), 1);
  await propose(targets[0], String(BigInt(targets[0].wage) * 3n / 100n));
  const [notice, tabs] = [await toast(buyer).locator('p').boundingBox(), await buyer.locator('.tabbar').boundingBox()];
  assert.ok(notice!.y + notice!.height <= tabs!.y, `o aviso cobre os atalhos: ${notice!.y + notice!.height} e ${tabs!.y}`);
  // A proposta aparece em Propostas, com o passo em que está.
  await buyer.goto(`${s.origin}/club/${mine}/transfers`);
  await buyer.getByRole('button', { name: /^Propostas/ }).click();
  await buyer.locator('.offers > li', { hasText: targets[0].name }).locator('.steps [aria-current="step"]', { hasText: 'Resposta do clube' }).waitFor();
  // A ordem escolhida vale na lista inteira: "Mais novos" começa pelo mais novo.
  await buyer.getByRole('button', { name: /^Buscar/ }).click();
  await buyer.getByLabel('Ordenar por').selectOption('age');
  await buyer.waitForFunction(() => {
    const ages = [...document.querySelectorAll('.market .card-who')].map((c) => Number(/(\d+) anos/.exec(c.textContent ?? '')?.[1]));
    return ages.length > 3 && ages.every((n, i) => i === 0 || ages[i - 1]! <= n);
  });
  await buyer.setViewportSize({ width: 1280, height: 800 });

  // O vendedor é avisado ao entrar, não vê o salário e pede mais.
  await seller.reload();
  await seller.getByRole('link', { name: 'Ver propostas' }).click();
  const offer = seller.locator('.offers > li', { hasText: targets[0].name });
  await offer.getByText('Histórico da negociação').click();
  assert.doesNotMatch((await offer.textContent())!, /salário/i);
  const looks = await audit(seller, 'proposta recebida');
  await offer.getByRole('button', { name: `Contrapropor por ${targets[0].name}` }).click();
  await seller.getByLabel('Valor pago ao clube').fill(text(fee + 10_000));
  looks.push(...await audit(seller, 'contraproposta'));
  await seller.getByRole('button', { name: 'Contrapropor', exact: true }).click();
  await toast(seller).getByText('Resposta enviada.').waitFor();

  // O comprador aceita, o atleta também, e tudo muda de uma vez.
  await buyer.goto(`${s.origin}/club/${mine}/transfers`);
  await buyer.getByRole('button', { name: `Aceitar a proposta por ${targets[0].name}` }).click();
  await buyer.getByRole('dialog').getByRole('button', { name: 'Aceitar', exact: true }).click();
  await toast(buyer).getByText(/Os clubes acertaram/).waitFor();
  await buyer.getByRole('button', { name: `Negociar contrato de ${targets[0].name}` }).click();
  await buyer.getByRole('button', { name: 'Oferecer contrato' }).click();
  await toast(buyer).getByText(/Negócio fechado: .* é seu a partir de amanhã\./).waitFor();
  const paid = BigInt(fee + 10_000) * 100n, extra = BigInt(await s.one('SELECT (signing_cents + agent_cents)::text v FROM transfers.talk WHERE paid_transaction_id IS NOT NULL'));
  assert.deepEqual([BigInt(await cash(mine)), BigInt(await cash(theirs))], [before[0] - paid - extra, before[1] + paid]);
  assert.equal(await s.one(`SELECT club_id v FROM contracts.contract WHERE player_id = $1 AND period @> '2027-01-12'::date`, [targets[0].id]), mine);

  // Salário baixo: o clube aceita, o atleta não, e só o comprador vê quanto ele queria.
  await propose(targets[1], '1000');
  await seller.reload();
  await seller.getByRole('button', { name: `Aceitar a proposta por ${targets[1].name}` }).click();
  await seller.getByRole('dialog').getByRole('button', { name: 'Aceitar', exact: true }).click();
  await toast(seller).getByText('Resposta enviada.').waitFor();
  await buyer.goto(`${s.origin}/club/${mine}/transfers`);
  await buyer.getByRole('button', { name: `Negociar contrato de ${targets[1].name}` }).click();
  await buyer.getByLabel('Salário por mês').fill('1000');
  await buyer.getByRole('button', { name: 'Oferecer contrato' }).click();
  await toast(buyer).getByText(/Recusada: o atleta quer salário maior/).waitFor();
  await buyer.goto(`${s.origin}/club/${mine}/transfers`);
  await buyer.getByRole('button', { name: /^Propostas/ }).click();
  const refused = buyer.locator('.offers > li', { hasText: targets[1].name });
  await refused.getByText('Histórico da negociação').click();
  await refused.getByText(/queria/).waitFor();

  // Busca: só atletas da posição, de outros clubes.
  // Sem proposta esperando resposta, o mercado abre na busca; a posição fica à vista.
  await buyer.goto(`${s.origin}/club/${mine}/transfers`);
  await buyer.getByRole('button', { name: 'GOL, Goleiro' }).click();
  const rows = buyer.locator('.panel', { hasText: 'Procurar atletas' }).locator('.market > li');
  const wanted = Number(await s.one(`SELECT count(*)::text v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id JOIN clubs.club c ON c.id = t.club_id JOIN players.player p ON p.id = m.player_id WHERE c.universe_id = $1 AND c.id <> $2 AND p.position = 'GK' AND m.period @> '2027-01-11'::date`, [s.u.universeId, mine]));
  // Abre em quem é do tamanho do clube, do próprio país; ampliar mostra o que cabe, e depois todos.
  const search = buyer.locator('.panel', { hasText: 'Procurar atletas' }), scope = search.getByLabel('Alcance');
  const limits = async () => [...(await scope.locator('option:checked').textContent())!.matchAll(/\d[\d.,]*/g)].map((x) => whole(x[0].replace(/[.,]$/, '')));
  const within = async () => {
    await buyer.waitForFunction(() => !document.querySelector('.loading'));
    const [fee, wage = Infinity] = await limits() as [number, number?], prices = await rows.locator('.card-price strong').allTextContents(), notes = await rows.locator('.card-note').allTextContents();
    assert.equal(notes.length, prices.length);
    assert.ok(prices.every((x) => whole(x) <= fee), `${prices.join(' ')} em ${fee}`);
    // Cada ficha diz o que o atleta responderia, com o número do servidor.
    for (const n of notes) { assert.match(n, /^Salário: (o empresário deve pedir perto de|acha o clube pequeno, só viria por perto de) [\d.,]+ por mês\.|^Não viria/); const w = /(?:por|perto de) ([\d.,]+) por mês/.exec(n); assert.ok(!w || whole(w[1]!) <= wage, `${n} em ${wage}`); }
    return fee;
  };
  assert.match((await scope.locator('option:checked').textContent())!, /^Do nosso tamanho/);
  const small = await within();
  await search.getByLabel('País').selectOption({ label: 'Todos' });
  await scope.selectOption('affordable');
  await rows.first().waitFor();
  assert.ok(await within() > small);
  // A proposta já vem com o salário que basta, e a ficha diz quanto do clube ele leva.
  const willing = rows.filter({ hasText: /deve pedir perto de/ }).first(), [, asked] = /(?:por|perto de) ([\d.,]+) por mês/.exec((await willing.locator('.card-note').textContent())!)!;
  await willing.getByText(/^\d+% do caixa$/).waitFor();
  // O que o distingue dos outros da mesma faixa: pé e altura do banco, e o ano dele.
  const id = (await willing.locator('h3 a').getAttribute('href'))!.split('/').pop();
  const body = await s.one(`SELECT (CASE preferred_foot WHEN 'left' THEN 'Canhoto' WHEN 'right' THEN 'Destro' ELSE 'Ambidestro' END) || ', ' || height_cm || ' cm' v FROM players.player WHERE id = $1`, [id]);
  await willing.getByText(body, { exact: true }).waitFor();
  assert.equal(await willing.locator('.card-year').or(willing.getByText('Ainda não jogou neste ano.')).count(), 1);
  assert.match((await willing.locator('.card-note').textContent())!, /É \d+% da folha\./);
  await willing.getByRole('button', { name: /^Fazer proposta/ }).click();
  assert.equal(whole(await buyer.getByLabel('Salário por mês').inputValue()), whole(asked!));
  looks.push(...await audit(buyer, 'proposta com o salário sugerido'));
  await buyer.keyboard.press('Escape');
  await scope.selectOption('any');
  // Doze por vez, para não encher a tela do celular; "Mostrar mais" traz os seguintes, sem repetir.
  const PAGE = 12, more = buyer.locator('.panel', { hasText: 'Procurar atletas' }).getByRole('button', { name: 'Mostrar mais' });
  await rows.nth(Math.min(wanted, PAGE) - 1).waitFor();
  assert.equal(await rows.count(), Math.min(wanted, PAGE));
  if (wanted > PAGE) { await more.click(); await rows.nth(Math.min(wanted, 2 * PAGE) - 1).waitFor(); }
  const ids = await rows.locator('h3 a').evaluateAll((l) => l.map((x) => x.getAttribute('href')));
  assert.equal(new Set(ids).size, Math.min(wanted, 2 * PAGE));
  looks.push(...await audit(buyer, 'mercado'));
  // Pelo nome: acha o atleta seja qual for a posição e o país escolhidos, e os filtros saem da frente.
  const found = (await rows.locator('h3 a').first().textContent())!.trim();
  await search.getByLabel('Ou procure pelo nome').fill(found);
  await rows.filter({ hasText: found }).first().waitFor();
  assert.equal(await search.getByLabel('Alcance').count(), 0);
  await search.getByLabel('Ou procure pelo nome').fill('');
  await search.getByLabel('Alcance').waitFor();
  await buyer.setViewportSize({ width: 320, height: 700 });
  looks.push(...await audit(buyer, 'mercado a 320 px'));
  assert.deepEqual(looks, []);
  assert.deepEqual([s.problems, s.logged], [[], []]);
});

test('cargos: convidar, aceitar, tirar e transferir o clube', async (t) => {
  const s = await world(t, '2027-01-10'), club = s.u.clubIds[0]!, name = await s.one('SELECT name v FROM clubs.club WHERE id = $1', [club]);
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [s.s.users[0], club]);
  const roles = async () => (await s.db.query<{ r: string }>(`SELECT user_id || ':' || role r FROM permissions.club_role WHERE club_id = $1 ORDER BY 1`, [club])).rows.map((x) => x.r);
  const [a, b] = s.s.users as [string, string];
  const owner = await s.signedIn('coach0'), guest = await s.signedIn('coach1');
  const invite = async (role: string) => {
    await owner.goto(`${s.origin}/club/${club}`);
    await owner.getByLabel('Apelido').fill('coach1');
    await owner.getByRole('button', { name: 'Buscar' }).click();
    await owner.getByLabel('Cargo').selectOption({ label: role });
    assert.ok(!(await owner.getByLabel('Pessoa').textContent())!.includes('coach0'), 'ninguém convida a si mesmo');
    await owner.getByRole('button', { name: 'Enviar convite' }).click();
  };
  await invite('Diretor esportivo');
  await toast(owner).getByText('Convite enviado a coach1.').waitFor();
  await owner.getByRole('button', { name: 'Cancelar convite de coach1' }).waitFor();
  const looks = await audit(owner, 'cargos');
  assert.deepEqual(await roles(), [`${a}:owner`], 'ninguém ganha cargo antes de aceitar');

  await guest.reload();
  await visible(guest, 'Convites para você');
  looks.push(...await audit(guest, 'convite recebido'));
  await guest.getByRole('button', { name: `Aceitar o convite de ${name}` }).click();
  await toast(guest).getByText(`Você agora trabalha no ${name}.`).waitFor();
  assert.deepEqual(await roles(), [`${a}:owner`, `${b}:sporting_director`]);
  await guest.goto(`${s.origin}/club/${club}/transfers`);
  await visible(guest, 'Procurar atletas');

  looks.push(...await audit(guest, 'mercado de outro cargo'));
  await owner.reload();
  await owner.getByRole('button', { name: /^Tirar cargo/ }).waitFor();
  looks.push(...await audit(owner, 'quem administra'));
  await owner.getByRole('button', { name: 'Tirar cargo Diretor esportivo de coach1' }).click();
  await owner.getByRole('dialog').getByRole('button', { name: 'Tirar cargo' }).click();
  await toast(owner).getByText('Cargo retirado.').waitFor();
  assert.deepEqual(await roles(), [`${a}:owner`]);

  // Transferir pede confirmação e só acontece no aceite.
  await invite('Proprietário');
  await owner.getByRole('dialog').getByRole('button', { name: 'Convidar para proprietário' }).click();
  await toast(owner).getByText('Convite enviado a coach1.').waitFor();
  await guest.goto(s.origin);
  await visible(guest, 'Ao aceitar, o clube passa a ser seu.');
  await guest.getByRole('button', { name: `Aceitar o convite de ${name}` }).click();
  await toast(guest).getByText(`Você agora trabalha no ${name}.`).waitFor();
  assert.deepEqual(await roles(), [`${b}:owner`]);
  assert.deepEqual(looks, []);
  assert.deepEqual([s.problems, s.logged], [[], []]);
});
