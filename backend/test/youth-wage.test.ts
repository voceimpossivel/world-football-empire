import test from 'node:test';
import assert from 'node:assert/strict';
import { planSeason, type Athlete, type Club } from '../src/app/world/season-plan.ts';

// Garoto de 18 anos, nível alto, com contrato de base assinado quando tinha 16 e salário de 700 por mês.
const club = (control: 'ai' | 'human', id = 'c1'): Club => ({
  id, name: 'Clube', control, reputation: 60, profile: 'developer' as Club['profile'], country: 'AUR', confederation: null,
  categories: new Set(['men_first', 'men_u20', 'men_u17', 'men_u15'] as const), budget: { men_first: 9e8, men_u20: 3e7, men_u17: 2e7, men_u15: 1e7 },
} as unknown as Club);
// Elenco profissional cheio, para o garoto não ser chamado ao time principal e ficar na base.
const senior = (c: Club, i: number): Athlete => ({
  id: `s${i}`, key: `s${i}`, age: 27, position: ['GK', 'CB', 'CB', 'RB', 'LB', 'CM', 'CM', 'CM', 'CAM', 'RW', 'LW', 'ST'][i % 12], country: 'AUR', confederation: null, level: 60, drop: 0, potential: 60, club: c, category: 'men_first',
  until: '2029-01-01', wage: 1e6, idle: false,
} as unknown as Athlete);
const boy = (c: Club): Athlete => ({
  id: 'p1', key: 'p1', age: 18, position: 'CM', country: 'AUR', confederation: null, level: 80, drop: 0, potential: 90, club: c, category: 'men_u20',
  until: '2028-01-01', wage: 100, idle: false,
} as unknown as Athlete);

test('salário da base acompanha o nível: clube da IA paga ao garoto o salário do nível, por revisão ou por contrato profissional', () => {
  const c = club('ai');
  const plan = planSeason({ seed: '7', nextYear: 2028, clubs: [c], athletes: [boy(c), ...Array.from({ length: 24 }, (_, i) => senior(c, i))], names: new Map([['AUR', { given: ['Ana', 'Bruno', 'Caio', 'Dani'], family: ['Silva', 'Souza', 'Lima', 'Reis'] }]]), usedNames: new Set() } as never);
  const o = plan.outcomes.find((x) => x.athlete.id === 'p1')!;
  const paid = o.deal?.wage ?? o.athlete.wage;
  assert.ok(o.deal, 'deveria haver contrato novo: revisão ou contrato profissional');
  assert.ok(o.decisions.some((d) => d.club === o.athlete.club && d.deal?.wage === o.deal!.wage), 'a decisão carrega o mesmo salário');
  assert.ok(paid > 100, `salário ${paid} deveria subir acima dos 100 de quando assinou`);
});

test('clube de pessoa não recebe revisão sozinho: o pedido vai pelo vestiário', () => {
  const c = club('human');
  const plan = planSeason({ seed: '7', nextYear: 2028, clubs: [c], athletes: [boy(c)], names: new Map([['AUR', { given: ['Ana', 'Bruno', 'Caio', 'Dani'], family: ['Silva', 'Souza', 'Lima', 'Reis'] }]]), usedNames: new Set() } as never);
  const o = plan.outcomes.find((x) => x.athlete.id === 'p1')!;
  assert.equal(o.deal, null, 'clube de pessoa não recebe contrato novo sozinho');
});
