import { MLS_STATE } from '../src/app/universe/real-world.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { hash64 } from '../src/modules/competitions/draw.ts';
import { rank } from '../src/modules/competitions/standings.ts';
import { deciderOf, progress, shootout, stageSizes, titlePath, zonesOf, type Entrant, type GroupStage, type Progress, type Regulation, type StageGame, type StageResult } from '../src/modules/competitions/tournament.ts';
import { CARIOCA, MINEIRO, STATES } from '../src/modules/competitions/states.ts';
import { COPA_DO_BRASIL, LIBERTADORES, RECOPA, REGULATIONS, SERIE_A, SERIE_B, SERIE_D, SUDAMERICANA, WORLD_CUP } from '../src/modules/competitions/regulations.ts';

const UF = ['RR', 'AP', 'AM', 'AC', 'RO', 'PA', 'TO', 'MA', 'PI', 'CE', 'RN', 'PB', 'PE', 'AL', 'SE', 'BA', 'MT', 'MS', 'GO', 'DF', 'MG', 'ES', 'RJ', 'SP', 'PR', 'SC', 'RS'];
const SIX = ['BOL', 'ECU', 'PAR', 'PER', 'URU', 'VEN'], EIGHT = [...SIX, 'CHI', 'COL'];
const CONFED = [...Array(16).fill('UEFA'), ...Array(10).fill('CAF'), ...Array(9).fill('AFC'), ...Array(6).fill('CONMEBOL'), ...Array(6).fill('CONCACAF'), 'OFC'] as string[];
/** País de cada inscrito, na ordem do caminho, como nas vagas reais. */
const COUNTRIES: Record<string, Record<string, string[]>> = {
  [LIBERTADORES.name]: { fase1: SIX, fase2: ['BRA', 'BRA', 'ARG', 'CHI', 'CHI', 'COL', 'COL', ...SIX], grupos: [...Array(6).fill('ARG'), ...Array(6).fill('BRA'), ...EIGHT, ...EIGHT] },
  [SUDAMERICANA.name]: { fase1: EIGHT.flatMap((c) => [c, c, c, c]), grupos: [...Array(6).fill('ARG'), ...Array(6).fill('BRA')], libertadores_fase3: ['CHI', 'COL', 'URU', 'PAR'], libertadores_terceiros: EIGHT },
};
function enter(reg: Regulation): Entrant[] {
  let n = 0;
  return Object.entries(reg.pools).flatMap(([pool, size]) => Array.from({ length: size }, (_, i): Entrant => {
    n++;
    return { teamId: `${pool}-${i}`, pool, seed: n, country: COUNTRIES[reg.name]?.[pool]?.[i] ?? 'BRA', region: reg === WORLD_CUP ? CONFED[(i * 7) % 48]! : reg.name === 'Major League Soccer' ? Object.values(MLS_STATE)[i]! : reg.name === 'Liga 2' ? ['LOR', 'CAJ', 'LIM', 'CUS'][n % 4]! : UF[n % UF.length]! };
  }));
}
/** Joga o torneio inteiro com placares sorteados, fase a fase, como o mundo faria. */
function play(reg: Regulation, entrants: Entrant[], seed: bigint, each?: (p: Progress) => void) {
  const results: StageResult[] = [], known = new Map<string, string>();
  for (let step = 0; step < 60; step++) {
    const p = progress(reg, entrants, seed, results);
    each?.(p);
    // Jogo marcado nunca muda de dono nem de lugar quando chegam resultados novos.
    for (const g of p.games) { const k = `${g.round}/${g.slot}/${g.leg}`, v = JSON.stringify(g); assert.equal(known.get(k) ?? v, v); known.set(k, v); }
    if (p.finished || p.waiting) return { p, results };
    if (p.shootouts.length) { for (const s of p.shootouts) (results.find((r) => r.round === s.round && r.slot === s.slot && r.leg === s.leg) as { penalties?: unknown }).penalties = shootout(seed, s.round, s.slot); continue; }
    const done = new Set(results.map((r) => `${r.round}/${r.slot}/${r.leg}`)), next = p.games.filter((g) => !done.has(`${g.round}/${g.slot}/${g.leg}`));
    assert.ok(next.length, `${reg.name} parou sem campeão`);
    for (const g of next) results.push({ round: g.round, slot: g.slot, leg: g.leg, homeScore: Number(hash64(seed, 90, g.round, g.slot, g.leg) % 4n), awayScore: Number(hash64(seed, 91, g.round, g.slot, g.leg) % 3n) });
  }
  throw new Error('não terminou');
}
const at = <T,>(m: Map<string, T>, k: string): T => { const v = m.get(k); assert.ok(v !== undefined, k); return v; };
const stageOf = (p: Progress, k: string) => p.stages.find((s) => s.key === k)!;

test('os regulamentos fecham e têm o número real de clubes e jogos', () => {
  const games = (r: Regulation) => play(r, enter(r), 5n).p.games.length;
  for (const r of REGULATIONS) { stageSizes(r); assert.ok(r.sources.length, `${r.name} sem fonte`); }
  const lib = stageSizes(LIBERTADORES), cb = stageSizes(COPA_DO_BRASIL);
  assert.deepEqual(['fase2', 'fase3', 'grupos', 'oitavas'].map((k) => at(lib, k)), [16, 8, 32, 16]);
  assert.deepEqual(['fase1', 'fase2', 'fase3', 'fase4', 'fase5', 'oitavas'].map((k) => at(cb, k)), [40, 80, 48, 24, 32, 16]);
  assert.equal(games(WORLD_CUP), 104);
  assert.equal(games(SERIE_B), 384);
  assert.equal(games(COPA_DO_BRASIL), 20 + 40 + 24 + 12 + 32 + 16 + 8 + 4 + 1);
});

test('todo campeonato termina com campeão, e a mesma semente conta a mesma história', () => {
  for (const r of REGULATIONS) for (let s = 1n; s <= 12n; s++) {
    const e = enter(r), a = play(r, e, s), b = progress(r, [...e].reverse(), s, [...a.results].reverse());
    assert.deepEqual(b, a.p, r.name);
    for (const [k, list] of Object.entries(a.p.awards)) assert.equal(new Set(list).size, list.length, `${r.name}: ${k}`);
  }
});

test('os sorteios respeitam país, estado, grupo e confederação', () => {
  for (let s = 1n; s <= 40n; s++) {
    const lib = enter(LIBERTADORES), who = new Map(lib.map((e) => [e.teamId, e])), { p } = play(LIBERTADORES, lib, s);
    const groups = stageOf(p, 'grupos').groups;
    for (const g of groups) { const c = g.map((r) => who.get(r.teamId)!.country); assert.equal(new Set(c).size, 4, `semente ${s}: ${c}`); }
    const place = new Map(groups.flatMap((g, i) => g.map((r) => [r.teamId, { g: i, pos: r.position }] as const)));
    for (const t of stageOf(p, 'oitavas').ties) {
      const [h, a] = [place.get(t.homeTeamId)!, place.get(t.awayTeamId)!];
      assert.notEqual(h.g, a.g);
      assert.deepEqual([h.pos, a.pos], [2, 1], 'o primeiro do grupo decide em casa');
    }
    const cb = enter(COPA_DO_BRASIL), uf = new Map(cb.map((e) => [e.teamId, e])), c = play(COPA_DO_BRASIL, cb, s).p;
    for (const k of ['fase1', 'fase2', 'fase3']) for (const t of stageOf(c, k).ties) assert.notEqual(uf.get(t.homeTeamId)!.region, uf.get(t.awayTeamId)!.region, k);
    const special = stageOf(c, 'fase3').ties.filter((t) => t.homeTeamId.startsWith('fase3-'));
    assert.equal(special.length, 8, 'os oito especiais jogam em casa e não se cruzam');
    const wc = enter(WORLD_CUP), conf = new Map(wc.map((e) => [e.teamId, e.region!]));
    for (const g of stageOf(play(WORLD_CUP, wc, s).p, 'grupos').groups) {
      const by = g.map((r) => conf.get(r.teamId)!);
      for (const k of new Set(by)) assert.ok(by.filter((x) => x === k).length <= (k === 'UEFA' ? 2 : 1), `${k}: ${by}`);
    }
  }
  const d = enter(SERIE_D), region = new Map(d.map((e) => [e.teamId, UF.indexOf(e.region!)]));
  for (const g of progress(SERIE_D, d, 3n, []).stages[0]!.groups) { const r = g.map((x) => region.get(x.teamId)!); assert.ok(Math.max(...r) - Math.min(...r) <= 3); }
});

test('a Sul-Americana espera quem cai da Libertadores e segue quando eles chegam', () => {
  const all = enter(SUDAMERICANA), late = (pool: string) => all.filter((e) => e.pool !== pool);
  assert.equal(play(SUDAMERICANA, late('libertadores_fase3').filter((e) => e.pool !== 'libertadores_terceiros'), 2n).p.waiting, 'grupos');
  const half = play(SUDAMERICANA, late('libertadores_terceiros'), 2n);
  assert.equal(half.p.waiting, 'playoff');
  const full = progress(SUDAMERICANA, all, 2n, half.results);
  assert.equal(full.waiting, null);
  assert.deepEqual(full.games.slice(0, half.p.games.length), half.p.games, 'os jogos já disputados não mudam');
  assert.ok(play(SUDAMERICANA, all, 2n).p.championTeamId);
});

const pair = (extra: object): Regulation => ({ name: 'par', version: 1, pools: { x: 2 }, champion: { stage: 'f', take: 'winners' },
  stages: [{ key: 'f', kind: 'knockout', from: [{ pool: 'x' }], legs: 2, tie: ['penalties'], pairing: 'open', host: 'merit', ...extra }] });
const duo: Entrant[] = [{ teamId: 'forte', pool: 'x', seed: 1, country: 'BRA' }, { teamId: 'fraco', pool: 'x', seed: 2, country: 'BRA' }];
const legs = (one: [number, number], two: [number, number], penalties?: [number, number]): StageResult[] =>
  [{ round: 1, slot: 1, leg: 1, homeScore: one[0], awayScore: one[1] }, { round: 1, slot: 1, leg: 2, homeScore: two[0], awayScore: two[1], ...(penalties ? { penalties } : {}) }];

test('ida e volta: agregado, gol fora, melhor campanha e pênaltis', () => {
  const end = (reg: Regulation, r: StageResult[]) => { const p = progress(reg, duo, 1n, r), t = p.stages[0]!.ties[0]!; return [p.championTeamId, t.decidedBy, p.shootouts.length]; };
  const games: StageGame[] = progress(pair({}), duo, 1n, []).games;
  assert.deepEqual(games.map((g) => g.homeTeamId), ['fraco', 'forte'], 'a melhor campanha decide em casa');
  assert.deepEqual(end(pair({}), legs([2, 0], [1, 0])), ['fraco', 'aggregate', 0]);
  assert.deepEqual(end(pair({}), legs([1, 0], [1, 0])), [null, null, 1]);
  assert.deepEqual(end(pair({}), legs([1, 0], [1, 0], [3, 4])), ['fraco', 'penalties', 0]);
  assert.deepEqual(end(pair({}), legs([1, 0], [1, 0], [5, 4])), ['forte', 'penalties', 0]);
  assert.deepEqual(end(pair({ tie: ['away_goals', 'penalties'] }), legs([1, 1], [0, 0])), ['forte', 'away_goals', 0]);
  assert.deepEqual(end(pair({ tie: ['merit'] }), legs([1, 0], [1, 0])), ['forte', 'merit', 0]);
});

test('prorrogação e pênaltis só no último jogo do confronto, e só onde o regulamento manda', () => {
  const on = (r: Regulation | null, stage: string | null, leg: number, format = 'staged') => { const d = deciderOf(r, stage, leg, format); return `${+d.extraTime}${+d.shootout}`; };
  const key = pair({}).stages[0]!.key;
  assert.deepEqual([on(pair({}), key, 1), on(pair({}), key, 2), on(pair({ extraTime: true }), key, 1), on(pair({ extraTime: true }), key, 2)], ['00', '01', '00', '11']);
  assert.deepEqual([on(pair({ tie: ['merit'] }), key, 2), on(pair({ tie: ['away_goals', 'penalties'] }), key, 2)], ['00', '00'], 'o motor só conhece a soma dos gols');
  assert.deepEqual([on(LIBERTADORES, 'grupos', 1), on(LIBERTADORES, 'semifinal', 2), on(LIBERTADORES, 'final', 1), on(RECOPA, 'final', 2), on(COPA_DO_BRASIL, 'final', 1), on(SERIE_B, 'playoff', 2)], ['00', '01', '11', '11', '01', '00']);
  assert.deepEqual([on(null, null, 1, 'cup'), on(null, null, 1, 'league'), deciderOf(null, null, 1, null).shootout], ['01', '00', false]);
});

test('regulamento que não fecha é recusado', () => {
  const r = pair({});
  assert.throws(() => stageSizes({ ...r, pools: { x: 3 } }), /3 equipes/);
  assert.throws(() => stageSizes({ ...r, pools: { x: 2, y: 1 } }), /não leva/);
  assert.throws(() => stageSizes(pair({ tie: ['away_goals'] })), /empatada/);
  assert.throws(() => stageSizes(pair({ host: { pool: 'z' } })), /não existe/);
  assert.throws(() => progress(r, [duo[0]!, { ...duo[1]!, seed: 1 }], 1n, []), /repetida/);
});

test('confronto direto do Brasileirão só vale entre dois', () => {
  const rule = { pointsWin: 3, pointsDraw: 1, tiebreakers: ['head_to_head_pair'] as const };
  const g = (h: string, a: string, x: number, y: number) => ({ homeTeamId: h, awayTeamId: a, homeScore: x, awayScore: y });
  const two = rank([{ teamId: 'a', seed: 1 }, { teamId: 'b', seed: 2 }, { teamId: 'c', seed: 3 }, { teamId: 'd', seed: 4 }], [g('b', 'a', 1, 0), g('a', 'c', 1, 0), g('d', 'c', 1, 1)], rule, 1n);
  assert.deepEqual(two.slice(0, 2).map((s) => [s.teamId, s.byLot]), [['b', false], ['a', false]]);
  const three = rank([{ teamId: 'a', seed: 1 }, { teamId: 'b', seed: 2 }, { teamId: 'c', seed: 3 }], [g('a', 'b', 5, 0), g('b', 'c', 1, 0), g('c', 'a', 1, 0)], rule, 1n);
  assert.ok(three.every((s) => s.byLot));
});

test('a disputa provisória de pênaltis sempre tem vencedor e é justa para os dois lados', () => {
  let home = 0;
  for (let i = 0; i < 4000; i++) { const [a, b] = shootout(9n, i, 1); assert.notEqual(a, b); home += +(a > b); }
  assert.ok(home > 1850 && home < 2150, String(home));
});

test('estaduais: quem enfrenta quem, mandos, quedas e fases paralelas seguem o regulamento', () => {
  for (const r of STATES) for (let s = 1n; s <= 15n; s++) {
    // Copa só de mata-mata (Copa Rio): cada clube entra num confronto, e não há rebaixamento.
    if (r.stages[0]!.kind === 'knockout') {
      const e = enter(r), { p } = play(r, e, s), ties = stageOf(p, r.stages[0]!.key).ties;
      assert.equal(new Set(ties.flatMap((t) => [t.homeTeamId, t.awayTeamId])).size, e.length);
      assert.ok(e.some((x) => x.teamId === p.championTeamId) && !p.awards['relegated']!.length);
      continue;
    }
    const e = enter(r), { p } = play(r, e, s), first = r.stages[0] as GroupStage, games = p.games.filter((g) => g.stage === first.key), rounds = Math.max(...games.map((g) => g.round));
    const rivals = new Map(e.map((x) => [x.teamId, games.filter((g) => g.homeTeamId === x.teamId || g.awayTeamId === x.teamId).map((g) => (g.homeTeamId === x.teamId ? g.awayTeamId : g.homeTeamId))]));
    for (const [t, l] of rivals) {
      // Em turno e returno, cada rival aparece duas vezes, uma em cada mando.
      // Com número ímpar num grupo só (Copa Santa Catarina), cada um folga uma rodada.
      assert.equal(new Set(l).size, e.length % 2 && first.groups === 1 ? e.length - 1 : rounds / first.legs, `${r.name}: ${t} repete rival ou folga`);
      const home = games.filter((g) => g.homeTeamId === t).length;
      assert.ok(Math.abs(2 * home - l.length) <= 1, `${r.name}: ${t} tem ${home} mandos em ${rounds}`);
    }
    if (first.meet === 'outside' && !first.overall) for (const g of p.stages[0]!.groups) for (const x of g) assert.ok(g.every((y) => !rivals.get(x.teamId)!.includes(y.teamId)));
    if (typeof first.meet === 'object') { const pot = (t: string): number => Math.floor((e.find((x) => x.teamId === t)!.seed - 1) / 4); for (const [t, l] of rivals) assert.equal(l.filter((x) => pot(x) === pot(t)).length, 3); }
    assert.equal(p.stages.length, r.stages.length);
    const down = p.awards['relegated']!;
    // As copas do 2º semestre não rebaixam ninguém.
    assert.ok((r.name.startsWith('Copa') ? !down.length : down.length) && !down.includes(p.championTeamId!));
  }
  const rio = play(CARIOCA, enter(CARIOCA), 3n).p, group = rio.stages[0]!.groups[0]!.map((x) => x.teamId);
  assert.deepEqual(stageOf(rio, 'quartas').ties.slice(0, 2).map((t) => [t.homeTeamId, t.awayTeamId]), [[group[0], group[3]], [group[1], group[2]]]);
  // Pior campanha no geral, e não os dois últimos colocados.
  const mg = play(MINEIRO, enter(MINEIRO), 3n).p, low = mg.stages[0]!.groups.flatMap((g) => g.slice(4)).sort((a, b) => a.points - b.points || a.goalsFor - a.goalsAgainst - b.goalsFor + b.goalsAgainst || a.goalsFor - b.goalsFor);
  assert.equal(low[0]!.teamId, mg.awards['relegated']![0]);
});

test('a fase paralela não segura o mata-mata, e o torneio só acaba com as duas', () => {
  const e = enter(CARIOCA), { results } = play(CARIOCA, e, 9n), late = results.filter((r) => r.round >= 7 && r.round <= 12);
  assert.equal(late.length, 12);
  const p = progress(CARIOCA, e, 9n, results.filter((r) => !late.includes(r)));
  assert.equal(stageOf(p, 'final').done, true);
  assert.equal(p.championTeamId, null);
  // Grupos em 6 rodadas e quadrangular em outras 6: as quartas abrem na 13ª, e o quadrangular não está no caminho do título.
  assert.deepEqual(titlePath(CARIOCA), [1, 13, 14, 15]);
// Fase que sai da paralela espera por ela, mesmo com o caminho do título todo jogado.
  const late2 = { ...CARIOCA, stages: [...CARIOCA.stages, { key: 'extra', kind: 'knockout' as const, from: [{ stage: 'permanencia', from: 1, to: 2 }], legs: 1 as const, tie: ['penalties' as const], pairing: 'ranked' as const, host: 'merit' as const }] };
  assert.equal(progress(late2, e, 9n, results.filter((r) => !late.includes(r))).stages.some((s) => s.key === 'extra'), false);
  assert.equal(progress(late2, e, 9n, results).stages.some((s) => s.key === 'extra'), true);
});

test('zonas da tabela: vêm do regulamento, cobrem só colocações que existem e dizem quando dependem de outro torneio', () => {
  for (const r of REGULATIONS) {
    const sizes = stageSizes(r), z = zonesOf(r);
    for (const [k, list] of Object.entries(z.stages)) {
      const s = r.stages.find((x) => x.key === k)!;
      assert.equal(s.kind, 'groups', `${r.name}: ${k}`);
      for (const x of list) assert.ok(x.from >= 1 && x.to >= x.from && x.to <= sizes.get(k)!, `${r.name}: ${k}`);
    }
    assert.equal(z.annual.length > 0 && !r.annual, false, r.name);
  }
  assert.deepEqual(zonesOf(SERIE_A).stages['liga']!.map((x) => [x.from, x.to, x.leads, x.key, x.certain]), [
    [1, 1, 'champion', null, true], [1, 4, 'award', 'libertadores_grupos', true], [5, 5, 'award', 'libertadores_previa', true], [6, 11, 'award', 'sudamericana', false], [17, 20, 'award', 'relegated', true]]);
  assert.deepEqual(zonesOf(SERIE_B).stages['liga']!.map((x) => [x.from, x.to, x.leads, x.key]), [[1, 1, 'champion', null], [1, 2, 'award', 'promoted'], [3, 6, 'stage', 'playoff'], [17, 20, 'award', 'relegated']]);
});

test('terceiras divisões: a Espanha cruza os grupos, a Itália põe o melhor quarto adiante, e a equipe B não entra na conta', () => {
  const reg = (name: string): Regulation => REGULATIONS.find((r) => r.name === name)!;
  for (let seed = 1n; seed <= 8n; seed++) {
    const spain = reg('Primera Federación'), { p } = play(spain, enter(spain), seed), own = (g: number): string[] => stageOf(p, 'liga').groups[g]!.map((r) => r.teamId).filter((t) => !t.startsWith('reservas'));
    const [a, b] = [own(0), own(1)];
    assert.deepEqual(stageOf(p, 'semifinal').ties.map((t) => [t.homeTeamId, t.awayTeamId].sort().join()).sort(), [1, 2, 3, 4].map((i) => [a[i]!, b[5 - i]!].sort().join()).sort());
    assert.deepEqual([...p.awards['promoted']!].filter((t) => t.startsWith('reservas')), []);
    assert.equal(p.awards['promoted']!.length, 4);

    const italy = reg('Serie C'), q = play(italy, enter(italy), seed).p, ids = (k: string): string[] => stageOf(q, k).ties.flatMap((t) => [t.homeTeamId, t.awayTeamId]);
    const table = stageOf(q, 'liga').groups.map((g) => g.map((r) => r.teamId).filter((t) => !t.startsWith('reservas'))), won = (k: string): string[] => stageOf(q, k).ties.map((t) => t.winnerTeamId!);
    assert.ok(stageOf(q, 'fase1').ties.every((t) => table.some((g) => g.includes(t.homeTeamId) && g.includes(t.awayTeamId))), 'primeira fase dentro do grupo');
    const fourths = table.map((g) => g[3]!), late = fourths.filter((t) => ids('fase3').includes(t) && !won('fase2').includes(t));
    assert.equal(late.length, 1); assert.ok(!ids('fase2').includes(late[0]!));
    assert.equal(ids('fase2').filter((t) => fourths.includes(t)).length, 2);
    assert.equal(ids('fase2').filter((t) => table.some((g) => g[10] === t)).length, 1);
    assert.deepEqual([ids('fase1').length, ids('fase2').length, ids('fase3').length, ids('quartas').length], [18, 12, 10, 8]);
    assert.equal(new Set(q.awards['promoted']).size, 4);
  }
});
