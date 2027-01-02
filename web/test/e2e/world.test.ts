import test from 'node:test';
import assert from 'node:assert/strict';
import type { Page } from 'playwright-core';
import { createI18n } from '../../src/i18n/index.ts';
import { toast, visible, world } from './stack.ts';

const i18n = createI18n('pt-BR');
const go = (page: Page, section: string) => page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: section, exact: true }).click();
const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name }).waitFor();

test('do primeiro acesso a comandar um clube em um universo que anda', async (t) => {
  const s = await world(t, '2027-03-02');
  s.login.users.set('nova@teste.local', { sub: 'nova', password: 'senha-de-teste' });
  const page = await s.signedIn('nova');
  await visible(page, 'Você ainda não comanda nenhum clube');

  // Escolher e assumir.
  await page.getByRole('link', { name: 'Escolher um clube' }).click();
  await page.getByLabel('Universo').selectOption({ label: 'Mundo de teste' });
  await visible(page, /hoje é 2 de mar/);
  const table = page.getByRole('table');
  await table.getByRole('row').nth(16).waitFor();
  assert.equal(await table.getByRole('row').count(), 17, '16 clubes e o cabeçalho');
  const country = await s.one('SELECT name v FROM world.country WHERE id = $1', [s.u.countryIds[1]]);
  await page.getByLabel('País').selectOption({ label: country });
  // O país abre na primeira divisão; "Todos" mostra o país inteiro.
  await page.waitForFunction(() => document.querySelectorAll('main tbody tr').length === 4);
  await page.getByRole('group', { name: 'Divisão' }).getByRole('button', { name: 'Todos' }).click();
  await page.waitForFunction(() => document.querySelectorAll('main tbody tr').length === 8);
  const club = (await table.getByRole('row').nth(1).locator('.club-name > span').textContent())!;
  await table.getByRole('link', { name: club }).click();
  await h1(page, club);
  const clubId = page.url().split('/').at(-1)!;
  await page.goto(`${s.origin}/club/${clubId}/finance`);
  await visible(page, 'Você não tem cargo neste clube.');
  await page.goBack();
  const [coach] = (await s.db.query<{ name: string }>('SELECT name FROM staff.coach WHERE club_id = $1', [clubId])).rows;
  await visible(page, new RegExp(`Treinador: ${coach!.name}\\. Estilo: `));
  await page.getByRole('button', { name: 'Assumir este clube' }).click();
  await page.getByRole('button', { name: 'Assumir clube', exact: true }).click();
  await toast(page).getByText(`${club} agora é seu.`).waitFor();
  assert.equal(await s.one('SELECT control v FROM clubs.club WHERE id = $1', [clubId]), 'human');
  // Quem assume cai no Início, com os primeiros passos; o cargo continua na página do clube.
  await page.getByRole('heading', { name: 'Primeiros passos' }).waitFor();
  await page.goto(`${s.origin}/club/${clubId}`);
  await page.getByRole('row', { name: /você/ }).getByText('Disponível').waitFor();

  // Resumo das equipes conferido no banco.
  const ending = await s.one(`SELECT count(*)::text v FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id AND t.club_id = $1 AND t.category = 'men_first' LEFT JOIN contracts.contract c ON c.player_id = m.player_id AND c.club_id = $1 AND c.period @> '2027-03-02'::date
    WHERE m.period @> '2027-03-02'::date AND (c.id IS NULL OR upper(c.period) - 1 <= '2027-03-02'::date + 180)`, [clubId]);
  const first = page.getByRole('row', { name: /^Principal masculino/ });
  await first.getByText('A comissão técnica escolhe').waitFor();
  // O elenco chega em outra resposta, às vezes depois da escalação.
  await first.locator('td').first().getByText(/^\d+$/).waitFor();
  assert.deepEqual([await first.locator('td').nth(0).textContent(), await first.locator('td').nth(2).textContent()], ['18', ending]);

  // Outro clube do mesmo universo é recusado com o motivo.
  const other = await s.one('SELECT id v FROM clubs.club WHERE universe_id = $1 AND id <> $2 ORDER BY id LIMIT 1', [s.u.universeId, clubId]);
  await page.goto(`${s.origin}/club/${other}`);
  await page.getByRole('button', { name: 'Assumir este clube' }).click();
  await page.getByRole('button', { name: 'Assumir clube', exact: true }).click();
  await visible(page, /Você já tem um clube neste universo/);
  await page.keyboard.press('Escape');

  // Elenco: busca, ordenação e contratos conferidos no banco.
  await go(page, 'Elenco');
  await visible(page, '18 de 18 atletas');
  await page.getByRole('button', { name: 'Finalização' }).click();
  const top = await s.one(`SELECT p.full_name v FROM academy.squad_member m JOIN players.player p ON p.id = m.player_id JOIN clubs.team t ON t.id = m.team_id
    JOIN LATERAL (SELECT finishing FROM players.attribute_history a WHERE a.player_id = p.id AND a.effective_on <= '2027-03-02' ORDER BY effective_on DESC LIMIT 1) a ON true
    WHERE t.club_id = $1 AND t.category = 'men_first' AND m.period @> '2027-03-02'::date ORDER BY a.finishing DESC, p.full_name LIMIT 1`, [clubId]);
  assert.equal(await page.locator('.squad tbody th').first().textContent(), top);
  await page.getByLabel('Mostrar').selectOption({ label: 'Contratos' });
  const wage = await s.one(`SELECT c.wage_cents_month::text v FROM contracts.contract c JOIN players.player p ON p.id = c.player_id WHERE p.full_name = $1 AND c.club_id = $2 AND c.period @> '2027-03-02'::date`, [top, clubId]);
  await page.getByRole('row', { name: top }).getByText(i18n.money(wage), { exact: true }).waitFor();
  await page.getByLabel('Buscar atleta').fill(top.toUpperCase());
  await visible(page, '1 de 18 atletas');
  await page.getByRole('navigation', { name: 'Equipes' }).getByRole('link', { name: 'Sub-17 masculino' }).click();
  await visible(page, '16 de 16 atletas');
  // Comparação: a diferença mostrada é a do banco.
  const pair = (await s.db.query<{ id: string; passing: number }>(`SELECT p.id, a.passing FROM academy.squad_member m JOIN players.player p ON p.id = m.player_id JOIN clubs.team t ON t.id = m.team_id
    JOIN LATERAL (SELECT passing FROM players.attribute_history x WHERE x.player_id = p.id AND x.effective_on <= '2027-03-02' ORDER BY effective_on DESC LIMIT 1) a ON true WHERE t.club_id = $1 AND t.category = 'men_u17' AND m.period @> '2027-03-02'::date ORDER BY a.passing DESC, p.id`, [clubId])).rows;
  const [best, worst] = [pair[0]!, pair.at(-1)!];
  await page.getByLabel('Primeiro atleta').selectOption(best.id);
  await page.getByLabel('Segundo atleta').selectOption(worst.id);
  const passing = page.locator('.compare tbody tr', { has: page.getByRole('rowheader', { name: 'Passe', exact: true }) });
  const [one, two] = await passing.locator('.bar').evaluateAll((bars) => bars.map((x) => x.getBoundingClientRect().width));
  assert.ok(Math.abs(one! - two!) < 1, `barras na mesma escala: ${one} e ${two}`);
  assert.equal(await passing.locator('td').last().textContent(), i18n.signed(best.passing - worst.passing));
  await page.locator('.squad tbody a').first().click();
  await visible(page, 'Potencial estimado');
  await visible(page, 'Frieza');

  // Jogos e súmula.
  await go(page, 'Jogos');
  await page.getByRole('button', { name: 'Mês anterior' }).click();
  await visible(page, 'fevereiro de 2027');
  // O calendário abre no principal; a conta abaixo é de todas as equipes.
  await page.getByLabel('Equipe').selectOption('');
  const played = (await s.db.query<{ id: string; score: string }>(`SELECT m.id, m.home_score || '–' || m.away_score || coalesce(' (' || m.home_penalties || '–' || m.away_penalties || ' nos pênaltis)', '') score FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id JOIN clubs.team t ON t.id IN (f.home_team_id, f.away_team_id) WHERE t.club_id = $1 AND f.world_day < '2027-03-01' ORDER BY f.world_day, f.id`, [clubId])).rows;
  assert.ok(played.length >= 3);
  // O placar vem entre os dois nomes: sem eles não se sabe de quem é cada número.
  for (const m of played) assert.match((await page.locator(`a[href="/match/${m.id}"]`).textContent())!, new RegExp(`^\\D.* ${m.score.replace(/[()]/g, '\\$&')} .*\\D$`));
  await page.locator(`a[href="/match/${played[0]!.id}"]`).click();
  await visible(page, 'Fim de jogo');
  assert.equal(await page.locator('.result .big [aria-hidden]').textContent(), played[0]!.score);
  assert.equal(await page.locator('.events strong', { hasText: 'Gol' }).count(), played[0]!.score.split('–').reduce((n, x) => n + Number(x), 0));

  // Classificação.
  await go(page, 'Competições');
  await page.locator('.comps :is(h2, h3) a').first().click();
  await page.getByRole('row', { name: /seu clube/ }).waitFor();
  assert.equal(await page.locator('main tbody tr').count(), 4);
  // As faixas pintadas são as que o servidor manda para esta tabela.
  const answer = page.waitForResponse((r) => r.url().endsWith('/standings'));
  await page.reload();
  const { zones } = await (await answer).json() as { zones: { from: number; to: number; key: string | null }[] }, down = zones.find((z) => z.key === 'relegated' || z.key === 'promoted')!;
  await page.locator('.legend li').first().waitFor();
  assert.equal(await page.locator(`.league tr[data-tone=${down.key === 'relegated' ? 'down' : 'up'}]`).count(), down.to - down.from + 1 - (down.from === 1 ? 1 : 0), JSON.stringify(zones));
  // O destaque do topo é quem a tabela põe em primeiro.
  const leader = page.locator('.league tbody tr').first();
  assert.equal(await page.locator('.champion a').getAttribute('href'), await leader.locator('a').first().getAttribute('href'));

  // Finanças: o caixa é o do razão.
  await go(page, 'Finanças');
  await page.getByText('Contabilidade completa').click();
  // Conta sem movimento não some: fica em uma linha só, e nenhuma linha da tabela mostra zero ao lado de contas com valor.
  await page.getByText(/^Sem movimento: /).first().waitFor();
  assert.deepEqual((await page.locator('.books tbody td').allTextContents()).filter((v) => v === '0'), []);
  const cash = await s.one(`SELECT sum(e.amount_cents)::text v FROM finance.entry e JOIN finance.account a ON a.id = e.account_id WHERE a.club_id = $1 AND a.code = 'cash'`, [clubId]);
  assert.equal(await page.locator('.cash-now strong').textContent(), i18n.money(cash));
  const chart = page.getByRole('img', { name: /Caixa ao longo do tempo/ });
  await chart.press('Home');
  await page.locator('.timeline-now').getByText('10 de jan. de 2027').waitFor();
  const opening = await s.one(`SELECT sum(e.amount_cents)::text v FROM finance.entry e JOIN finance.account a ON a.id = e.account_id JOIN finance.transaction x ON x.id = e.transaction_id WHERE a.club_id = $1 AND a.code = 'cash' AND x.world_day = '2027-01-10'`, [clubId]);
  assert.equal(await page.locator('.timeline-now strong').textContent(), i18n.short(opening), 'o saldo refeito para trás bate com o da abertura');
  // As movimentações estão recolhidas por mês: abre o mês, depois a folha.
  await page.locator('details.month-group > summary').first().click();
  await page.locator('details.month-group[open]').getByText('Folha salarial').first().click();
  await page.locator('details.month-group[open] tr details[open]').first().getByText(/^débito/).first().waitFor();

  // Deixar o clube.
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Visão geral' }).click();
  await page.getByRole('button', { name: 'Deixar o clube…' }).click();
  await page.getByRole('button', { name: 'Deixar e devolver' }).click();
  await visible(page, 'Você ainda não comanda nenhum clube');
  assert.equal(await s.one('SELECT control v FROM clubs.club WHERE id = $1', [clubId]), 'ai');
  assert.deepEqual(s.problems, []);
  assert.deepEqual(s.logged, []);

  // Jogo de outros clubes: a tela explica, em vez de falar em permissão.
  const foreign = await s.one(`SELECT id v FROM matches.match WHERE status = 'completed' ORDER BY id LIMIT 1`);
  await page.goto(`${s.origin}/match/${foreign}`);
  await visible(page, 'Esta partida é de outros clubes');
});

test('escalação e treino: salvar, conflito, recusa por vaga e permissão', async (t) => {
  const s = await world(t, '2027-01-12');
  const clubId = s.u.clubIds[0]!;
  const teamId = await s.one(`SELECT id v FROM clubs.team WHERE club_id = $1 AND category = 'men_first'`, [clubId]);
  for (const [i, role] of ['coach', 'youth_coordinator'].entries()) await s.db.query('INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,$3)', [s.s.users[i], clubId, role]);
  const saved = async () => (await s.db.query<{ version: number; formation: number | null; line: number | null; players: string[] }>(`SELECT version, formation, line, (SELECT array_agg(player_id::text ORDER BY slot) FROM matches.preferred_player p WHERE p.team_id = l.team_id) players FROM matches.preferred_lineup l WHERE team_id = $1`, [teamId])).rows[0];
  const a = await s.signedIn('coach0');
  await a.goto(`${s.origin}/club/${clubId}/lineup`);
  // Sem nada salvo, o campo já abre com o time da comissão, que vale salvar sem mexer em nada.
  await visible(a, /Este é o time que a comissão poria em campo hoje/);
  const save = a.getByRole('button', { name: 'Salvar escalação' }), staff = await a.locator('.field-map select').evaluateAll((l) => l.map((x) => (x as HTMLSelectElement).value));
  await a.getByRole('heading', { name: 'Quem trocar hoje' }).waitFor();
  assert.equal(new Set(staff.filter(Boolean)).size, 11);
  assert.ok(await save.isEnabled());
  assert.equal(await a.getByRole('button', { name: 'Descartar mudanças' }).count(), 0);
  assert.equal(await saved(), undefined, 'mostrar não salva');
  await a.getByRole('button', { name: 'Limpar o campo' }).click();
  await visible(a, /Nenhuma escalação salva/);
  await visible(a, 'Vagas de titular sem atleta: 11.');
  assert.ok(await save.isDisabled());
  // Com o time pela metade, a tela diz quais vagas faltam.
  await a.locator('.field-map select').last().selectOption({ index: 1 });
  await visible(a, /Vagas de titular sem atleta: 10\. Falta escolher: /);
  await a.getByRole('button', { name: 'Descartar mudanças' }).click();
  assert.deepEqual(await a.locator('.field-map select').evaluateAll((l) => l.map((x) => (x as HTMLSelectElement).value)), staff);
  await a.getByRole('button', { name: 'Limpar o campo' }).click();
  await a.getByRole('button', { name: 'Preencher titulares e reservas' }).click();
  // Vagas que a posição não cobre são escolha da pessoa.
  for (const select of await a.locator('.field-map select').all()) if (!(await select.inputValue())) {
    const taken = await a.locator('.field-map select').evaluateAll((l) => l.map((x) => (x as HTMLSelectElement).value));
    const free = await select.locator('option').evaluateAll((l, used) => l.map((x) => (x as HTMLOptionElement).value).filter((v) => v && !used.includes(v)), taken);
    await select.selectOption(free[0]!);
  }
  const values = () => a.locator('.field-map select').evaluateAll((l) => l.map((x) => (x as HTMLSelectElement).value));
  const spare = async () => (await a.locator('.bench select').evaluateAll((l) => l.map((x) => (x as HTMLSelectElement).value))).filter(Boolean);
  const before = await values();
  assert.ok((await spare()).length > 0, 'preencher também completa o banco');
  // Escolher quem já está em campo troca os dois de lugar.
  await a.getByLabel('Zagueiro 1').selectOption(before[3]!);
  assert.deepEqual(await values(), [before[0], before[1], before[3], before[2], ...before.slice(4)]);
  await a.getByLabel('Formação').selectOption('4-3-3');
  await a.getByLabel('Definir altura da defesa').check();
  await a.getByRole('slider', { name: 'altura da defesa' }).press('End');
  // Rascunho sobrevive a uma visita a outra tela.
  await go(a, 'Elenco');
  await h1(a, 'Elenco');
  await go(a, 'Escalação');
  await save.waitFor();
  const mine = await values();
  await save.click();
  await toast(a).getByText('Escalação salva.').waitFor();
  assert.deepEqual(await saved(), { version: 1, formation: 1, line: 100, players: [...mine, ...await spare()] });

  // Outra pessoa salva no meio da edição.
  await a.getByLabel('Zagueiro 1').selectOption(mine[3]!);
  await s.db.query('UPDATE matches.preferred_lineup SET version = 2, line = 10 WHERE team_id = $1', [teamId]);
  await save.click();
  await visible(a, /Alguém salvou outra escalação/);
  await a.getByRole('button', { name: 'Carregar a atual' }).click();
  await a.waitForFunction(() => document.querySelector<HTMLInputElement>('input[type=range]')?.value === '10');
  assert.deepEqual(await values(), mine);

  // O contrato acabou enquanto a pessoa editava: a vaga diz o motivo.
  await s.db.query(`UPDATE contracts.contract SET period = daterange(lower(period), '2027-01-12') WHERE player_id = $1 AND period @> '2027-01-12'::date`, [mine[4]]);
  await a.getByLabel('Goleiro').focus();
  await a.getByLabel('Formação').selectOption('3-5-2');
  await save.click();
  await visible(a, 'Sem contrato com o clube');
  assert.equal(await a.getByLabel('Lateral-esquerdo').getAttribute('aria-invalid'), 'true');
  assert.equal((await saved())!.version, 2);

  // Treino.
  await a.goto(`${s.origin}/club/${clubId}/training`);
  await a.getByRole('radio', { name: /^Tático/ }).check();
  await a.getByLabel('Intensidade').press('End');
  await a.getByRole('button', { name: 'Salvar' }).click();
  await toast(a).getByText('Treino da próxima semana salvo.').waitFor();
  await visible(a, 'Plano definido para a semana');
  assert.deepEqual((await s.db.query('SELECT week_start::text w, focus, intensity FROM academy.training_plan WHERE team_id = $1', [teamId])).rows, [{ w: '2027-01-18', focus: 'tactical', intensity: 100 }]);
  assert.equal(await a.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Finanças' }).count(), 0, 'treinador não vê finanças');

  // Coordenador de base: só as equipes com limite de idade.
  const b = await s.signedIn('coach1');
  await b.goto(`${s.origin}/club/${clubId}/lineup`);
  await visible(b, /não mudar a escalação/);
  assert.equal(await b.getByRole('button', { name: 'Salvar escalação' }).count(), 0);
  await b.getByRole('link', { name: 'Sub-20 masculino' }).click();
  await b.getByRole('button', { name: 'Limpar o campo' }).waitFor();
  assert.deepEqual(s.problems, []);
  assert.deepEqual(s.logged, []);
});
