import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AFC_2027, AFC_CHAMPIONS, AFC_TWO_2027 } from '../src/modules/competitions/afc.ts';
import { CONCACAF_CHAMPIONS } from '../src/modules/competitions/concacaf.ts';
import { CAF_CHAMPIONS, CAF_CUP } from '../src/modules/competitions/caf.ts';
import { INTERCONTINENTAL_2027 } from '../src/modules/competitions/intercontinental.ts';
import { earnings, leagueShare, LEAGUE_SHAPES, PRIZE_SCALE, PRIZE_TABLES, type Campaign } from '../src/app/world/prize-money.ts';
import { EUROPE_CUPS } from '../src/modules/competitions/europe-cups.ts';
import * as regulations from '../src/modules/competitions/regulations.ts';
import { UEFA } from '../src/modules/competitions/uefa.ts';

const published = [...UEFA, regulations.LIBERTADORES, regulations.SUDAMERICANA, regulations.COPA_DO_BRASIL, regulations.SUPERCOPA, regulations.RECOPA, AFC_2027, AFC_CHAMPIONS, CAF_CHAMPIONS, CAF_CUP, INTERCONTINENTAL_2027, AFC_TWO_2027, CONCACAF_CHAMPIONS, ...EUROPE_CUPS.flatMap((c) => [c.now, c.next])];
const campaign = (c: Partial<Campaign>): Campaign => ({ tier: 1, reached: new Set(), ties: new Map(), wins: new Map(), draws: new Map(), ...c });
const total = (name: string, c: Partial<Campaign>): number => earnings(PRIZE_TABLES[name]!, campaign(c)).reduce((n, x) => n + x.amount, 0);

test('cada tabela é de uma competição que existe, e só cita fases dela', () => {
  for (const [name, table] of Object.entries(PRIZE_TABLES)) {
    const stages = new Set(published.filter((p) => p.name === name).flatMap((p) => p.stages.map((s) => s.key)));
    assert.ok(stages.size, name);
    for (const map of [table.reach, table.won, table.lost, table.win, table.draw]) for (const key of Object.keys(map ?? {})) assert.ok(stages.has(key), `${name}: ${key}`);
  }
});

test('o campeão da Libertadores soma as fases, as vitórias e o título', () => {
  const brl = 5.6797 * PRIZE_SCALE, stages = ['grupos', 'oitavas', 'quartas', 'semifinal', 'final'];
  const got = total('Copa Libertadores', { reached: new Set(stages), ties: new Map(stages.slice(1).map((s) => [s, true])), wins: new Map([['grupos', 4]]) });
  assert.ok(Math.abs(got - (1_000_000 + 4 * 340_000 + 1_250_000 + 1_700_000 + 2_300_000 + 25_000_000) * brl) < 1);
});

test('a Copa do Brasil paga pela divisão nas fases 2 a 4 e igual a todos nas outras', () => {
  const at = (tier: number | null, stage: string): number => total('Copa do Brasil', { tier, reached: new Set([stage]) }) / PRIZE_SCALE;
  assert.deepEqual([at(2, 'fase2'), at(null, 'fase2'), at(1, 'oitavas'), at(null, 'oitavas')].map(Math.round), [1_380_000, 830_000, 3_000_000, 3_000_000]);
  assert.equal(Math.round(total('Copa do Brasil', { reached: new Set(), ties: new Map([['final', false]]) }) / PRIZE_SCALE), 34_000_000);
});

test('na fase de liga da Uefa a posição vale cotas e bônus, e as parcelas têm nomes próprios', () => {
  const first = earnings(PRIZE_TABLES['Liga dos Campeões da UEFA']!, campaign({ reached: new Set(['liga']), wins: new Map([['liga', 2]]), draws: new Map([['liga', 1]]), place: { position: 1, clubs: 36 } }));
  assert.equal(new Set(first.map((x) => x.what)).size, first.length);
  const eur = first.reduce((n, x) => n + x.amount, 0) / PRIZE_SCALE / 6.0546;
  assert.equal(Math.round(eur), 18_620_000 + 2 * 2_100_000 + 700_000 + 36 * 275_000 + 2_000_000);
});

test('o total por colocação da CAF sai igual ao anunciado, pago fase a fase', () => {
  const usd = 5.6797 * PRIZE_SCALE, path = ['grupos', 'quartas', 'semifinal', 'final'];
  const champion = total('Liga dos Campeões da CAF', { reached: new Set(path), ties: new Map(path.slice(1).map((s) => [s, true])) });
  const out = total('Liga dos Campeões da CAF', { reached: new Set(path.slice(0, 2)), ties: new Map([['quartas', false]]) });
  assert.deepEqual([champion, out].map((x) => Math.round(x / usd)), [6_000_000, 900_000]);
});

test('o prêmio da liga muda só de desenho: as partes somam o bolo e o campeão leva a maior', () => {
  for (const name of Object.keys(LEAGUE_SHAPES)) {
    const shares = Array.from({ length: 20 }, (_, i) => leagueShare(name, i + 1, 20)!);
    assert.ok(Math.abs(shares.reduce((a, b) => a + b, 0) - 1) < 1e-9, name);
    assert.ok(shares.every((x, i) => i === 0 || x <= shares[i - 1]!), name);
  }
  assert.equal(leagueShare('Série A do Brasil', 17, 20), 0);
  assert.equal(leagueShare('Série B do Brasil', 1, 20), null);
});
