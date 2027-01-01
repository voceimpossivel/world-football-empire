import test from 'node:test';
import assert from 'node:assert/strict';
import { foundUniverse } from '../src/app/world/found.ts';
import { editionHeads, recordResult, regulations, remainingRounds, singleTurn, type GameResult } from '../src/modules/competitions/contract.ts';
import { openEuropeanSeasons } from '../src/app/world/europe-season.ts';
import { windowOf } from '../src/app/world/divisions.ts';
import { progress, type StageResult } from '../src/modules/competitions/tournament.ts';
import { editionStandings } from '../src/app/reads.ts';
import { entrants } from '../src/app/universe/clubs/index.ts';
import { EUROPE, resultsOf, SINGLE } from '../src/app/universe/real-europe.ts';
import { inTx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';

const leagues = EUROPE.flatMap((e) => [e.first, e.second].map((r) => ({ code: e.code, r })));
const size = (r: regulations.Published): number => Object.values(r.pools).reduce((a, b) => a + b, 0);

test('placares de 2026–27: só clubes da divisão, sem jogo repetido, e o que falta cabe no menor número de rodadas', () => {
  for (const { code, r } of leagues) {
    const file = resultsOf(code), c = file.competitions.find((x) => x.competition === r.name), ids = entrants(code, r.name, 2027).map((x) => x.id), n = ids.length;
    assert.ok(file.sources.length && file.sources.every((s) => s.startsWith('https://')), code);
    // A segunda de Portugal entra sem placares: as fontes não fecham entre si.
    if (r.name === 'Liga Portugal 2') { assert.equal(c, undefined); continue; }
    const at = (id: string): number => { const i = ids.indexOf(id); assert.ok(i >= 0, `${id} fora de ${r.name}`); return i + 1; };
    const played = c!.results.map(([h, a, x, y]) => [at(h), at(a), x, y] as const), rounds = remainingRounds(n, played, 7n);
    assert.ok(played.every(([h, a, x, y]) => h !== a && x >= 0 && x < 12 && y >= 0 && y < 12), r.name);
    const all = [...played, ...rounds.flat()].map(([h, a]) => `${h}/${a}`), left = ids.map((_, i) => rounds.flat(2).filter((t) => t === i + 1).length);
    assert.deepEqual([all.length, new Set(all).size], [n * (n - 1), n * (n - 1)], r.name);
    assert.ok(rounds.every((x) => new Set(x.flat()).size === x.length * 2), r.name);
    assert.equal(rounds.length, Math.max(...left, Math.ceil(rounds.flat().length / (n / 2))), r.name);
    for (const [id, points] of c!.deductions ?? []) assert.ok(at(id) && points > 0);
  }
  const one = singleTurn(18, 7n);
  assert.deepEqual([one.length, new Set(one.flat().map(([h, a]) => [h, a].sort((x, y) => x - y).join('/'))).size], [17, 153]);
  assert.equal(remainingRounds(4, [1, 2, 3, 4].flatMap((h) => [1, 2, 3, 4].flatMap((a) => (a === h ? [] : [[h, a, 0, 0] as const]))), 1n).length, 0);
});

test('datas da Europa: de agosto a junho, no mesmo dia da semana em outro ano, com três dias entre rodadas e nada em data FIFA', () => {
  for (const r of [...leagues.map((l) => l.r), ...EUROPE.flatMap((e) => (e.playoff ? [e.playoff.regulation] : []))]) for (const y of [2027, 2028, 2035]) {
    const w = windowOf(r, String(y)), days = Object.values(w.stages!).flat();
    assert.ok(days.every((d) => d >= `${y - 1}-08-01` && d <= `${y}-06-30`), `${r.name} ${y}`);
    for (const [i, d] of days.entries()) if (i) assert.ok(Date.parse(d) - Date.parse(days[i - 1]!) >= 3 * 86_400_000, `${r.name}: ${d}`);
    if (y === 2027 && size(r) > 4) for (const d of [...w.stages!['liga']!, ...windowOf(r, '2027', 19).stages!['liga']!])
      assert.ok(![['2026-09-21', '2026-10-06'], ['2026-11-09', '2026-11-17'], ['2027-03-22', '2027-03-30']].some(([a, b]) => d >= a! && d <= b!), `${r.name}: ${d}`);
  }
  const premier = windowOf(EUROPE[0]!.first, '2027', 21).stages!['liga']!;
  assert.deepEqual([premier.length, premier[0], premier.at(-1)], [21, '2027-01-17', '2027-05-30']);
});

test('copas da Europa: quem falta é real, e as chaves conhecidas saem como foram sorteadas', () => {
  for (const { cups } of [...EUROPE, ...SINGLE]) for (const { regulation: r, pools } of cups) assert.deepEqual(Object.entries(pools).map(([k, l]) => [k, l.length]), Object.entries(r.pools), r.name);
  /** Quem joga contra quem numa fase, com o mandante primeiro, se quem manda sempre ganha. */
  const ties = (name: string, stage: string): string[] => {
    const { regulation, pools } = [...EUROPE, ...SINGLE].flatMap((e) => e.cups).find((c) => c.regulation.name === name)!, results: StageResult[] = [];
    const list = Object.entries(pools).flatMap(([pool, ids]) => ids.map((teamId) => ({ teamId, pool }))).map((e, i) => ({ ...e, seed: i + 1, country: '', region: null }));
    for (;;) {
      const p = progress(regulation, list, 7n, results), of = p.stages.find((s) => s.key === stage);
      if (of) return of.ties.map((t) => `${t.homeTeamId.slice(4)} x ${t.awayTeamId.slice(4)}`);
      for (const g of p.games) if (!results.some((x) => x.round === g.round && x.slot === g.slot && x.leg === g.leg)) results.push({ round: g.round, slot: g.slot, leg: g.leg, homeScore: 1, awayScore: 0 });
    }
  };
  assert.deepEqual(ties('Coppa Italia', 'oitavas'), ['roma x hellas-verona', 'ac-milan x monza', 'atalanta x udinese']);
  // Como na chave: Inter, Bologna, Cremonese e Milan de um lado; Roma, Juventus, Fiorentina e Atalanta do outro.
  assert.deepEqual(ties('Coppa Italia', 'quartas'), ['roma x juventus', 'fiorentina x atalanta', 'cremonese x ac-milan', 'inter-milan x bologna']);
  assert.deepEqual(ties('Taça de Portugal', 'quartas'), ['sporting-cp x felgueiras', 'maritimo x gil-vicente', 'benfica x farense', 'porto x mafra']);
  assert.deepEqual(ties('Taça de Portugal', 'semifinal').map((t) => t.split(' x ').sort().join(' x ')), ['maritimo x sporting-cp', 'benfica x porto']);
  assert.deepEqual(ties('KNVB Beker', 'oitavas').slice(0, 2), ['az x utrecht', 'almere-city x willem-ii']);
  // Grécia, Bélgica e Romênia já sabem quem cruza com quem na semifinal; na Hungria, só um confronto das quartas é conhecido.
  const pairs = (name: string, stage: string): string[] => ties(name, stage).map((t) => t.split(' x ').sort().join(' x ')).sort();
  assert.deepEqual([...new Set(pairs('Copa da Grécia', 'semifinal'))], ['aek-athens x atromitos', 'olympiacos x panathinaikos']);
  assert.deepEqual([...new Set(pairs('Copa da Bélgica', 'semifinal'))], ['charleroi x zulte-waregem', 'la-louviere x oh-leuven']);
  assert.deepEqual(pairs('Cupa României', 'semifinal'), ['fcsb x uta-arad', 'universitatea-cluj x universitatea-craiova']);
  assert.ok(pairs('Magyar Kupa', 'quartas').includes('ajka x pmfc'));
});

/** O mundo padrão e o de todas as ligas: inscritos nas copas nacionais, edições que reabrem em junho e mata-matas entre divisões. */
for (const { leagues, entered, reopened, deciders } of [{ leagues: [], entered: 162, reopened: 56, deciders: 10 }, { leagues: 'all', entered: 474, reopened: 106, deciders: 25 }] as const)
test(`Europa no mundo ${leagues === 'all' ? 'com todas as ligas' : 'padrão'}: começa no meio da temporada, termina com acesso, queda e mata-mata, e reabre em junho`, async (t) => {
  const db = await freshDb(t), u = await foundUniverse(db, 'real', 7, { name: 'Mundo', leagues }), cups = regulations.EUROPE_CUPS.filter((c) => leagues === 'all' || EUROPE.some((e) => e.code === c.code));
  // A tabela do primeiro dia é a real de 30/12/2026, com a punição de pontos.
  const edition = async (name: string, season = '2027') => (await db.query<{ id: string }>(`SELECT e.id FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id WHERE c.name = $1 AND e.season = $2`, [name, season])).rows[0]?.id ?? assert.fail(`sem edição: ${name} ${season}`);
  const real = resultsOf('ENG').competitions.find((c) => c.competition === 'EFL Championship')!, table = (await editionStandings(db, u.universeId, await edition('EFL Championship'))).stages![0]!.groups[0]!;
  const points = (id: string): number => real.results.reduce((n, [h, a, x, y]) => n + (h === id ? (x > y ? 3 : x === y ? 1 : 0) : a === id ? (y > x ? 3 : x === y ? 1 : 0) : 0), 0) - (real.deductions?.find(([c]) => c === id)?.[1] ?? 0);
  assert.ok(table.every((r) => r.played === 24));
  const starts = async (name: string): Promise<number> => (await editionHeads(db, [await edition(name)]))[0]!.seasonStartsYear;
  assert.deepEqual([await starts('EFL Championship'), await starts('FA Cup'), await starts('Série A do Brasil')], [2026, 2026, 2027]);
  // As copas daqui começaram em agosto: em andamento, mesmo a que só volta a ter jogo em fevereiro. As que ainda vão começar, não.
  const state = async (name: string): Promise<string> => (await editionHeads(db, [await edition(name)]))[0]!.state;
  for (const c of cups) assert.equal(await state(c.now.name), 'running', c.now.name);
  assert.deepEqual([await state('Copa do Brasil'), await state('Repescagem da Bundesliga')], ['scheduled', 'scheduled']);
  assert.deepEqual(new Map(table.map((r) => [r.team.name, r.points])), new Map([...table].map((r) => [r.team.name, points(entrants('ENG', 'EFL Championship', 2027).find((c) => c.name === r.team.name)!.id)])));

  // Liga dos Campeões depois de seis rodadas, com as duas últimas nas datas da Uefa e os jogos reais.
  const ucl = await edition('Liga dos Campeões da UEFA'), league = (await editionStandings(db, u.universeId, ucl)).stages![0]!.groups[0]!;
  assert.deepEqual(league.slice(0, 3).map((r) => [r.team.name, r.played, r.points]), [['Real Madrid', 6, 18], ['Barcelona', 6, 15], ['Paris Saint-Germain', 6, 14]]);
  assert.deepEqual((await db.query(`SELECT world_day::text d, count(*)::int n FROM calendar.fixture WHERE edition_id = $1 GROUP BY 1 ORDER BY 1`, [ucl])).rows, [{ d: '2027-01-20', n: 18 }, { d: '2027-01-27', n: 18 }]);
  // A Conferência já terminou a fase de liga: abre direto na repescagem.
  assert.deepEqual((await db.query(`SELECT world_day::text d, stage, count(*)::int n FROM calendar.fixture WHERE edition_id = $1 GROUP BY 1, 2 ORDER BY 1`, [await edition('Liga Conferência da UEFA')])).rows, [{ d: '2027-02-18', stage: 'repescagem', n: 8 }, { d: '2027-02-25', stage: 'repescagem', n: 8 }]);

  // Os confrontos reais das copas, com o mandante certo, nas primeiras datas. O jogo de ida da semifinal inglesa é na casa do Everton.
  const drawn = async (cup: string): Promise<string[]> => (await db.query<{ g: string }>(`SELECT DISTINCT h.name || ' x ' || a.name || ' ' || x.world_day g FROM calendar.fixture x JOIN clubs.team s ON s.id = x.home_team_id JOIN clubs.club h ON h.id = s.club_id
    JOIN clubs.team v ON v.id = x.away_team_id JOIN clubs.club a ON a.id = v.club_id WHERE x.edition_id = $1 ORDER BY 1`, [await edition(cup)])).rows.map((r) => r.g);
  const fa = await drawn('FA Cup');
  assert.equal(fa.length, 32);
  assert.ok(fa.every((g) => g.endsWith('2027-01-10')) && fa.includes('Chelsea x Manchester United 2027-01-10') && fa.includes('Crewe Alexandra x Notts County 2027-01-10'), fa.join('; '));
  assert.deepEqual(await drawn('EFL Cup'), ['Crystal Palace x Liverpool 2027-02-03', 'Everton x Manchester City 2027-01-13', 'Liverpool x Crystal Palace 2027-01-13', 'Manchester City x Everton 2027-02-03']);
  assert.equal((await db.query('SELECT 1 FROM competitions.entry n JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition c ON c.id = e.competition_id WHERE c.name = ANY($1)', [regulations.EUROPE_CUPS.map((c) => c.now.name)])).rowCount, entered);

  await inTx(db, async (tx) => {
    const ask = `SELECT f.edition_id "editionId", f.round, f.slot, f.attempt, f.home_team_id "homeTeamId", f.away_team_id "awayTeamId" FROM calendar.fixture f JOIN competitions.edition e ON e.id = f.edition_id
      JOIN competitions.competition c ON c.id = e.competition_id LEFT JOIN world.country k ON k.id = c.country_id WHERE (k.code = ANY($1) OR c.name = ANY($2)) AND e.regulation_id IS NOT NULL ORDER BY f.world_day, f.id`;
    const queue = (await tx.query<Omit<GameResult, 'homeScore' | 'awayScore'>>(ask, [[...[...EUROPE, ...SINGLE].map((e) => e.code), 'KSA', 'EGY', 'ALG'], regulations.UEFA.map((r) => r.name)])).rows;
    for (const [i, g] of queue.entries()) for (const o of await recordResult(tx, { ...g, homeScore: (i + 1) * 7919 % 4, awayScore: ((i + 1) * 7919 >> 3) % 3 }))
      queue.push(...o.games.map((x) => ({ editionId: o.editionId, round: x.round, slot: x.slot, attempt: x.attempt, homeTeamId: x.homeTeamId, awayTeamId: x.awayTeamId })));
  });
  const open = async (day: string) => inTx(db, (tx) => openEuropeanSeasons(tx, { id: u.universeId, seed: '7', day }));
  assert.equal(await open('2027-06-20'), 0);
  assert.deepEqual([await open('2027-06-21'), await open('2027-06-22')], [reopened, 0]);
  const members = async (name: string, season: string) => (await db.query<{ id: string }>('SELECT team_id id FROM competitions.entry WHERE edition_id = $1 ORDER BY seed', [await edition(name, season)])).rows.map((r) => r.id);
  for (const e of EUROPE) {
    // Com as divisões de baixo, os clubes trocam entre todas elas.
    const names = e.titles, [was, now] = await Promise.all(['2027', '2028'].map((s) => Promise.all(names.map((n) => members(n, s))))) as [string[][], string[][]];
    assert.deepEqual(now.flat().sort(), was.flat().sort(), `${e.code}: os mesmos clubes`);
    const up = now[0]!.filter((x) => !was[0]!.includes(x)), outcome = (await db.query<{ t: string }>(`SELECT team_id t FROM competitions.final_standing WHERE edition_id = $1 AND outcome = 'promoted'`, [await edition(e.titles[1])])).rows.map((r) => r.t);
    const winner = e.playoff && (await db.query<{ t: string; pool: string }>('SELECT e.champion_team_id t, n.pool FROM competitions.edition e JOIN competitions.entry n ON n.edition_id = e.id AND n.team_id = e.champion_team_id WHERE e.id = $1', [await edition(e.playoff.regulation.name)])).rows[0]!;
    assert.deepEqual(up.sort(), [...outcome, ...(winner?.pool === 'segunda' ? [winner.t] : [])].sort(), e.code);
    // Equipe B não sobe.
    const reserves = entrants(e.code, e.second.name, 2027).filter((c) => 'reserve' in c && c.reserve).map((c) => c.name);
    assert.equal((await db.query('SELECT 1 FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id WHERE t.id = ANY($1) AND c.name = ANY($2)', [now[0], reserves])).rowCount, 0, e.code);
  }
  const next = (await db.query<{ a: string; b: string }>(`SELECT min(f.world_day)::text a, max(f.world_day)::text b FROM calendar.fixture f WHERE f.edition_id = $1`, [await edition('Premier League', '2028')])).rows[0]!;
  assert.ok(next.a >= '2027-08-15' && next.a <= '2027-08-31' && next.b >= '2028-05-20' && next.b <= '2028-06-05', JSON.stringify(next));
  // Copa da temporada nova: a versão nova do regulamento, com todo clube do país que não é equipe B.
  for (const { code, now, next: r } of cups) {
    const [was, now2] = await Promise.all(['2027', '2028'].map(async (s) => (await db.query<{ v: number; n: number; c: string | null }>(`SELECT r.version v, (SELECT count(*)::int FROM competitions.entry x WHERE x.edition_id = e.id) n, e.champion_team_id c
      FROM competitions.edition e JOIN competitions.regulation r ON r.id = e.regulation_id WHERE e.id = $1`, [await edition(now.name, s)])).rows[0]!));
    assert.ok(was!.c && was!.v === 2027 && was!.n === size(now), now.name);
    assert.deepEqual([now2!.v, now2!.n, now2!.c], [2028, size(r), null], now.name);
    // Onde há terceira divisão no mundo, sobram clubes fora da copa.
    if (!EUROPE.find((e) => e.code === code)?.lower) assert.ok((await db.query(`SELECT 1 FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id JOIN world.country k ON k.id = c.country_id WHERE k.code = $1 AND t.category = 'men_first'`, [code])).rowCount! >=
      (code === 'ENG' ? 64 : size(r) + ((EUROPE.find((e) => e.code === code)?.second ?? SINGLE.find((e) => e.code === code)?.second?.league)?.pools['reservas'] ?? 0)), now.name);
  }
  // Uefa: 36 clubes em cada torneio, nenhum em dois; cada país com as mesmas vagas; a liga manda, e país sem liga no jogo repete os clubes.
  const uefa = await Promise.all(['2027', '2028'].map(async (s) => Promise.all(regulations.UEFA.map((r) => edition(r.name, s).then((id) => db.query<{ id: string; country: string }>('SELECT team_id::text id, country FROM competitions.entry WHERE edition_id = $1 ORDER BY seed', [id])).then((r) => r.rows)))));
  const [had, has] = uefa as [{ id: string; country: string }[][], { id: string; country: string }[][]], quota = (l: { country: string }[]): string[] => l.map((x) => x.country).sort();
  assert.equal(new Set(has.flat().map((x) => x.id)).size, 108);
  for (const i of [0, 1, 2]) assert.deepEqual(quota(has[i]!), quota(had[i]!), regulations.UEFA[i]!.name);
  const codes = [...EUROPE, ...SINGLE].map((e) => e.code), abroad = (l: { id: string; country: string }[][]): string[] => l.flat().filter((x) => !codes.includes(x.country)).map((x) => x.id).sort();
  assert.deepEqual(abroad(has), abroad(had));
  for (const e of EUROPE) {
    const order = (await db.query<{ t: string }>('SELECT team_id::text t FROM competitions.final_standing WHERE edition_id = $1 ORDER BY position', [await edition(e.titles[0])])).rows.map((r) => r.t);
    assert.ok(has[0]!.some((x) => x.id === order[0]), `${e.code}: campeão na Liga dos Campeões`);
    const cup = regulations.EUROPE_CUPS.find((c) => c.code === e.code);
    if (cup) {
      const won = (await db.query<{ t: string }>('SELECT champion_team_id::text t FROM competitions.edition WHERE id = $1', [await edition(cup.now.name)])).rows[0]!.t;
      assert.ok(has.flat().some((x) => x.id === won), `${e.code}: campeão da copa na Europa`);
    }
  }
  const first = (await db.query<{ d: string }>(`SELECT min(world_day)::text d FROM calendar.fixture WHERE edition_id = $1`, [await edition('Liga dos Campeões da UEFA', '2028')])).rows[0]!.d;
  assert.ok(first >= '2027-09-01' && first <= '2027-09-30', first);
  // O mata-mata entre divisões não é título de ninguém.
  assert.equal((await db.query('SELECT 1 FROM competitions.competition WHERE decider')).rowCount, deciders);
});
