import test from 'node:test';
import assert from 'node:assert/strict';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { AUTHOR, pressDay, scorers } from '../src/app/world/press.ts';
import { LOCALES, PARAMS, recordNews, render, TEMPLATES, type Code, newsOf } from '../src/modules/press/contract.ts';
import { savePreferred } from '../src/modules/matches/contract.ts';
import { simulate } from '../src/modules/engine/contract.ts';
import { inTx, type Db, type Tx } from '../src/platform/db.ts';
import { start } from './api-support.ts';
import { fakeEngine, runTo } from './world-support.ts';
import { freshDb } from './support.ts';
import { seasonResumesOn } from '../src/app/world/season-over.ts';
import { seasonSummaryOf } from '../src/app/world/season-summary.ts';

const CODES = Object.keys(PARAMS) as Code[];

test('todo modelo existe nos três idiomas e usa exatamente os mesmos parâmetros', () => {
  for (const l of LOCALES) {
    assert.deepEqual(Object.keys(TEMPLATES[l]).sort(), [...CODES].sort(), l);
    for (const c of CODES) {
      const { headline, body } = TEMPLATES[l][c], used = [...`${headline} ${body}`.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);
      assert.deepEqual([...new Set(used)].sort(), Object.keys(PARAMS[c]).sort(), `${l} ${c}`);
      assert.ok(headline && body && !/[{}]/.test(`${headline}${body}`.replace(/\{\w+\}/g, '')), `${l} ${c}`);
    }
  }
  for (const c of CODES) assert.equal(new Set(LOCALES.map((l) => TEMPLATES[l][c].headline)).size, 3, `${c}: tradução esquecida`);
  // Nome com chaves não é interpretado, nem os padrões especiais de replace.
  assert.equal(render('en', 'transfer', { player: '{club} $&', club: 'A', other: 'B' }).headline, 'A sign {club} $&');
  // O que as regras de sigilo escondem não tem nem lugar no modelo.
  assert.deepEqual(PARAMS.transfer, { player: 'text', club: 'text', other: 'text' });
  assert.deepEqual(PARAMS.absence, { player: 'text', club: 'text', count: 'number' });
});

test('a súmula do motor de verdade diz o autor no formato que a artilharia lê', async () => {
  const team = Array.from({ length: 11 }, () => ({ maxSpeed: 8, accel: 4, stamina: .6 }));
  let goals = 0;
  for (let seed = 1; seed <= 6 && !goals; seed++) {
    const r = await simulate({ seed: String(seed), pitchLength: 105, pitchWidth: 68, halfSeconds: 2700, maxSubs: 0, surface: 'dry_grass', rosters: [team, team], commands: [] }), list = r.events.filter((e) => e.type === 'goal');
    for (const e of list) assert.ok(Number(new RegExp(AUTHOR).exec(e.detail)?.[1] ?? 99) < 11, e.detail);
    assert.equal(list.length, r.score![0] + r.score![1]);
    goals += list.length;
  }
  assert.ok(goals > 0, 'nenhum gol para conferir');
});

interface Row { id: string; day: string; code: Code; importance: number; club: string; other: string | null; player: string | null; edition: string | null; match: string | null; params: Record<string, any> }
interface Played { id: string; day: string; edition: string; home: string; away: string; h: number; a: number; lines: [string[], string[]]; goals: { side: 0 | 1; detail: string }[] }

test('um ano de notícias: todas verdadeiras, nenhuma faltando, e nada que seja segredo', async (t) => {
  fakeEngine(t);
  process.env['WFE_FAKE_SCORERS'] = '1';
  t.after(() => { delete process.env['WFE_FAKE_SCORERS']; });
  const { db, s, call, login } = await start(t);
  const { universeId: u } = await foundUniverse(db, { ...smallUniverse, countries: 1, confederations: 1, squads: { ...smallUniverse.squads, men_first: 24 } }, 12);
  const team = (await db.query<{ t: string }>(`SELECT min(id) t FROM clubs.team WHERE universe_id = $1 AND category = 'men_first'`, [u])).rows[0]!.t;
  // As fases da copa são marcadas ao longo do ano: a agenda é relida a cada jogo.
  const dayOf = async (n: number) => (await db.query<{ d: string }>(`SELECT world_day::text d FROM calendar.team_day WHERE team_id = $1 AND world_day < '2028-01-01' ORDER BY 1 OFFSET $2 LIMIT 1`, [team, n])).rows[0]?.d;

  // No meio do ano, quem manda no clube deixa de fora, jogo após jogo, um titular que nunca se machucou.
  let dropped = '';
  for (let version = 0, day; (day = await dayOf(3 + version)); version++) {
    await runTo(db, u, day);
    const fit = (await db.query<{ id: string; gk: boolean; starts: number; adult: boolean; hurt: boolean }>(
      `SELECT p.id, p.position = 'GK' gk, p.birth_date < '2009-01-01' adult, EXISTS (SELECT 1 FROM medical.injury i WHERE i.player_id = p.id) hurt, (SELECT count(*)::int FROM matches.lineup l WHERE l.player_id = p.id AND l.roster_index < 11
         AND l.match_id IN (SELECT m.id FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id WHERE $1 IN (f.home_team_id, f.away_team_id) ORDER BY f.world_day DESC LIMIT 3)) starts
       FROM academy.squad_member q JOIN players.player p ON p.id = q.player_id WHERE q.team_id = $1 AND q.period @> $2::date AND NOT EXISTS (SELECT 1 FROM medical.injury i WHERE i.player_id = p.id AND i.returned_on IS NULL) ORDER BY p.id`, [team, day])).rows;
    dropped ||= fit.find((p) => p.starts === 3 && p.adult && !p.gk && !p.hurt)!.id;
    const rest = fit.filter((p) => p.id !== dropped), playerIds = [rest.find((p) => p.gk)!, ...rest.filter((p) => !p.gk)].slice(0, 18).map((p) => p.id);
    assert.equal(playerIds.length, 18);
    await inTx(db, (tx) => savePreferred(tx, { teamId: team, universeId: u, version, playerIds, orders: { formation: null, line: null, width: null, intensity: null }, userId: s.users[0]! }));
  }
  await runTo(db, u, '2028-02-01');
  // No resumo da temporada, o artilheiro e o garçom são os que mais marcaram e serviram pelo clube.
  const { rows: [mine] } = await db.query<{ club: string; goals: number }>(
    `SELECT t.club_id club, (SELECT max(n) FROM (SELECT sum(x.goals)::int n FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id JOIN matches.player_stats x ON x.match_id = m.id AND x.side = CASE WHEN f.home_team_id = t.id THEN 0 ELSE 1 END
       WHERE t.id IN (f.home_team_id, f.away_team_id) AND f.world_day < '2028-01-01' AND f.edition_id IS NOT NULL GROUP BY x.player_id) y) goals FROM clubs.team t WHERE t.id = $1`, [team]);
  const summary = await inTx(db, (tx) => seasonSummaryOf(tx, u, mine!.club, '2028-02-01', '2027', false));
  assert.equal(summary.topScorer!.total, mine!.goals);

  const news = (await db.query<Row>(`SELECT id, world_day::text "day", code, importance, club_id club, other_club_id other, player_id player, edition_id edition, match_id match, params FROM press.news WHERE universe_id = $1 ORDER BY id`, [u])).rows;
  const of = (...c: Code[]) => news.filter((n) => c.includes(n.code));
  /** Compara o que saiu com o que devia sair, refeito aqui a partir dos fatos. */
  const same = (c: Code | Code[], expected: unknown[], pick: (n: Row) => unknown) => {
    const sort = (l: unknown[]) => l.map((x) => JSON.stringify(x)).sort();
    assert.deepEqual(sort(of(...[c].flat()).map(pick)), sort(expected), String(c));
    return expected.length;
  };

  const clubOf = new Map((await db.query<{ id: string; c: string }>('SELECT id, club_id c FROM clubs.team')).rows.map((r) => [r.id, r.c]));
  const birth = new Map((await db.query<{ id: string; b: string }>('SELECT id, birth_date::text b FROM players.player WHERE universe_id = $1', [u])).rows.map((r) => [r.id, r.b]));
  const age = (p: string, day: string) => Number(day.slice(0, 4)) - Number(birth.get(p)!.slice(0, 4)) - Number(birth.get(p)!.slice(5) > day.slice(5));
  const games = (await db.query<Played>(
    `SELECT m.id, f.world_day::text "day", f.edition_id edition, f.home_team_id home, f.away_team_id away, m.home_score h, m.away_score a,
       (SELECT json_agg(x ORDER BY side) FROM (SELECT side, json_agg(player_id::text ORDER BY roster_index) x FROM matches.lineup WHERE match_id = m.id GROUP BY side) y) lines,
       (SELECT coalesce(json_agg(json_build_object('side', side, 'detail', detail)), '[]') FROM matches.match_event WHERE match_id = m.id AND type = 'goal') goals
     FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id WHERE f.universe_id = $1 AND f.category = 'men_first' ORDER BY f.world_day, f.id`, [u])).rows;
  assert.ok(games.length >= 24 + 7, 'liga e copa');

  await t.test('partidas: goleadas, séries, estreias e ausências', async () => {
    const big: unknown[] = [], runs: unknown[] = [], debuts: unknown[] = [], absent: unknown[] = [], seen = new Set<string>();
    const past = new Map<string, { r: string; line: string[] }[]>();
    const minutes = new Set((await db.query<{ k: string }>(`SELECT match_id || '/' || player_id k FROM academy.match_minutes WHERE minutes > 0`)).rows.map((r) => r.k));
    const squads = (await db.query<{ t: string; p: string; f: string; u: string | null }>('SELECT team_id t, player_id p, lower(period)::text f, upper(period)::text u FROM academy.squad_member WHERE universe_id = $1', [u])).rows;
    for (const g of games) for (const side of [0, 1] as const) {
      const own = side ? g.away : g.home, rival = side ? g.home : g.away, [f, a] = side ? [g.a, g.h] : [g.h, g.a], line = g.lines[side], key = [g.id, clubOf.get(own), clubOf.get(rival)];
      if (f - a >= 3) big.push([...key, f, a]);
      const all = past.set(own, [{ r: f > a ? 'W' : f < a ? 'L' : 'D', line }, ...(past.get(own) ?? [])]).get(own)!;
      const count = (ok: string) => { const i = all.findIndex((x) => !ok.includes(x.r)); return i < 0 ? all.length : i; };
      for (const [code, ok, from] of [['win_streak', 'W', 5], ['loss_streak', 'L', 5], ['unbeaten_run', 'WD', 10]] as const) { const n = count(ok); if (n >= from && n % 5 === 0 && (code !== 'unbeaten_run' || n !== count('W'))) runs.push([code, ...key, n, f, a]); }
      for (const p of line) if (minutes.has(`${g.id}/${p}`) && !seen.has(p)) { seen.add(p); if (age(p, g.day) <= 17) debuts.push([...key, p, age(p, g.day)]); }
      if (all.length >= 6) for (const p of all[3]!.line.slice(0, 11))
        if (all.slice(3, 6).every((x) => x.line.indexOf(p) >= 0 && x.line.indexOf(p) < 11) && all.slice(0, 3).every((x) => !x.line.includes(p)) && age(p, g.day) >= 18
          && squads.some((q) => q.t === own && q.p === p && q.f <= g.day && (!q.u || q.u > g.day))) absent.push([...key, p, 3]);
    }
    const key = (n: Row) => [n.match, n.club, n.other];
    same('big_win', big, (n) => [...key(n), n.params['goalsFor'], n.params['goalsAgainst']]);
    same(['win_streak', 'loss_streak', 'unbeaten_run'], runs, (n) => [n.code, ...key(n), n.params['count'], n.params['goalsFor'], n.params['goalsAgainst']]);
    same('youth_debut', debuts, (n) => [...key(n), n.player, n.params['age']]);
    same('absence', absent, (n) => [...key(n), n.player, n.params['count']]);
    const away = (await db.query<{ c: Code; m: string; h: string; s: string }>(`SELECT CASE v.reason WHEN 'show' THEN 'moved_by_show' ELSE 'moved_match' END c, m.id m, f.home_team_id h, s.name s FROM infrastructure.venue v JOIN calendar.fixture f ON f.id = v.fixture_id
      JOIN matches.match m ON m.fixture_id = f.id JOIN infrastructure.stadium s ON s.id = v.stadium_id WHERE f.universe_id = $1 AND f.category = 'men_first' AND f.edition_id IS NOT NULL AND m.status = 'completed' AND v.reason IN ('show', 'chosen', 'demand')`, [u])).rows;
    same(['moved_by_show', 'moved_match'], away.map((x) => [x.c, x.m, clubOf.get(x.h), x.s]), (n) => [n.code, n.match, n.club, n.params['stadium']]);
    assert.ok(big.length && debuts.length && absent.length, JSON.stringify([big.length, debuts.length, absent.length]));
    // A notícia não separa lesionado de preterido: se só saísse para lesionado, publicá-la já contaria a lesão.
    assert.ok(of('absence').some((n) => n.player === dropped), 'preterido sem lesão também é notícia');
    assert.equal((await db.query('SELECT 1 FROM medical.injury WHERE player_id = $1 AND injured_on < $2', [dropped, of('absence').find((n) => n.player === dropped)!.day])).rowCount, 0);
  });

  await t.test('temporada: títulos, acesso, queda, artilheiros, transferências e despedidas', async () => {
    const editions = (await db.query<{ id: string; category: string; champion: string; format: string }>(`SELECT e.id, e.category, champion_team_id champion, format FROM competitions.edition e JOIN competitions.competition c ON c.id = competition_id WHERE e.universe_id = $1 AND season = '2027'`, [u])).rows;
    assert.equal(same('title_league', editions.filter((e) => e.format === 'league').map((e) => [e.id, clubOf.get(e.champion)]), (n) => [n.edition, n.club]), 6);
    assert.equal(same('title_cup', editions.filter((e) => e.format === 'cup').map((e) => [e.id, clubOf.get(e.champion)]), (n) => [n.edition, n.club]), 3);
    // O vice sai da última partida da copa, e não da mesma conta que o jogo faz.
    const lost = (await db.query<{ e: string; l: string; w: string }>(`SELECT DISTINCT ON (e.id) e.id e, l.club_id l, w.club_id w FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id AND c.format = 'cup' JOIN calendar.fixture f ON f.edition_id = e.id
      JOIN clubs.team w ON w.id = e.champion_team_id JOIN clubs.team l ON l.id IN (f.home_team_id, f.away_team_id) AND l.id <> w.id WHERE e.universe_id = $1 AND e.season = '2027' ORDER BY e.id, f.world_day DESC, f.id DESC`, [u])).rows;
    assert.equal(same('runner_up', lost.map((x) => [x.e, x.l, x.w]), (n) => [n.edition, n.club, n.other]), 3);
    assert.equal(same('season_champion', editions.filter((e) => e.category === 'men_first').map((e) => [e.id, clubOf.get(e.champion)]), (n) => [n.edition, n.club]), 3);
    // Só no profissional: a base muda de divisão junto com ele, e não pela própria tabela.
    const moved = (await db.query<{ o: string; c: string }>(`SELECT outcome o, t.club_id c FROM competitions.final_standing s JOIN clubs.team t ON t.id = s.team_id WHERE t.universe_id = $1 AND t.category = 'men_first' AND outcome IS NOT NULL`, [u])).rows;
    assert.equal(same(['promoted', 'relegated'], moved.map((m) => [m.o, m.c]), (n) => [n.code, n.club]), 2);

    const top: unknown[] = [];
    let own = 0;
    for (const e of editions.filter((x) => x.category === 'men_first')) {
      const tally = new Map<string, number>();
      for (const g of games.filter((x) => x.edition === e.id)) for (const { side, detail } of g.goals) {
        if (detail.includes('own=1')) { own++; continue; }
        const p = g.lines[side][Number(/player=(\d+)/.exec(detail)![1])]!;
        tally.set(p, (tally.get(p) ?? 0) + 1);
      }
      const best = Math.max(...tally.values()), who = [...tally].filter(([, n]) => n === best);
      if (best >= 2 && who.length <= 3) for (const [p] of who) top.push([e.id, p, best, who.length > 1 ? who.length : null]);
    }
    assert.ok(own > 0, 'houve gol contra para não contar');
    assert.ok(same(['top_scorer', 'top_scorer_shared'], top, (n) => [n.edition, n.player, n.params['goals'], n.params['count'] ?? null]) > 0);

    const deals = (await db.query<{ d: string; p: string; t: string; f: string }>(`SELECT completed_on::text d, player_id p, to_club_id t, from_club_id f FROM transfers.transfer WHERE universe_id = $1 AND to_category = 'men_first'`, [u])).rows;
    same('transfer', deals.map((x) => [x.d, x.p, x.t, x.f]), (n) => [n.day, n.player, n.club, n.other]);
    const loans = (await db.query<{ d: string; p: string; h: string; o: string }>(`SELECT agreed_on::text d, player_id p, host_club_id h, owner_club_id o FROM transfers.loan WHERE universe_id = $1 AND host_category IN ('men_first', 'women_first')`, [u])).rows;
    same('loan', loans.map((x) => [x.d, x.p, x.h, x.o]), (n) => [n.day, n.player, n.club, n.other]);
    const played = new Map<string, number>();
    for (const r of (await db.query<{ p: string; n: number }>(`SELECT a.player_id p, count(*)::int n FROM academy.match_minutes a WHERE minutes > 0 AND a.match_id = ANY($1) GROUP BY 1`, [games.map((g) => g.id)])).rows) played.set(r.p, r.n);
    const gone = (await db.query<{ p: string; c: string }>(`SELECT player_id p, club_id c FROM contracts.season_decision WHERE universe_id = $1 AND kind = 'retired' AND from_category = 'men_first'`, [u])).rows.filter((r) => played.has(r.p));
    assert.ok(same('retirement', gone.map((r) => [r.p, r.c, played.get(r.p), age(r.p, '2027-12-31')]), (n) => [n.player, n.club, n.params['count'], n.params['age']]) > 0);
  });

  await t.test('nada além de nomes e números, e nenhum idioma gravado', () => {
    for (const n of news) {
      assert.deepEqual(Object.keys(n.params).sort(), Object.keys(PARAMS[n.code]).sort());
      if (n.player && age(n.player, n.day) < 18) assert.ok(['youth_debut', 'transfer', 'loan', 'top_scorer', 'top_scorer_shared'].includes(n.code), `menor de idade em ${n.code}`);
    }
  });

  await t.test('repetir o dia não muda nada; o banco recusa notícia sem fato, alterada ou apagada', async () => {
    const back = <T>(work: (tx: Tx) => Promise<T>) => { let out: T; return inTx(db, async (tx) => { out = await work(tx); throw new Error('desfaz'); }).catch((e: Error) => { if (e.message !== 'desfaz') throw e; return out; }); };
    const print = () => db.query(`SELECT md5(string_agg(n::text, '|' ORDER BY id)) h FROM press.news n`).then((r) => r.rows[0].h as string), before = await print();
    for (const day of [...new Set(news.map((n) => n.day))]) assert.equal(await inTx(db, (tx) => pressDay(tx, { id: u, day, seed: '7' })), 0, day);
    assert.equal(await print(), before);

    const win = of('big_win')[0]!, title = of('title_league')[0]!, absence = of('absence')[0]!;
    const forge = (code: Code, from: Row, change: Record<string, unknown>) => inTx(db, (tx) => recordNews(tx, u, from.day, [{ code, importance: 1, category: 'men_first', clubId: from.club, ...(from.other ? { otherClubId: from.other } : {}),
      ...(from.player ? { playerId: from.player } : {}), ...(from.edition ? { editionId: from.edition } : {}), ...(from.match ? { matchId: from.match } : {}), params: from.params, ...change } as never]));
    // Mesmo jogo contado pelo lado do perdedor, com o placar do vencedor.
    await assert.rejects(forge('big_win', win, { clubId: win.other, otherClubId: win.club }), /does not match its source/);
    const second = (await db.query<{ c: string }>(`SELECT t.club_id c FROM competitions.final_standing s JOIN clubs.team t ON t.id = s.team_id WHERE edition_id = $1 AND position = 2`, [title.edition])).rows[0]!.c;
    await assert.rejects(forge('title_league', title, { clubId: second, category: (await db.query('SELECT category c FROM competitions.edition WHERE id = $1', [title.edition])).rows[0].c }), /does not match its source/);
    // O campeão não é vice de quem ele venceu.
    const vice = of('runner_up')[0]!;
    await assert.rejects(forge('runner_up', vice, { clubId: vice.other, otherClubId: vice.club, category: (await db.query('SELECT category c FROM competitions.edition WHERE id = $1', [vice.edition])).rows[0].c }), /does not match its source/);
    await assert.rejects(forge('absence', absence, { playerId: games.find((g) => g.id === absence.match)!.lines[0][0] }), /does not match its source/);
    // Zebra só com confronto de copa decidido hoje a favor de quem está em divisão inferior: nem jogo de liga, nem favorito que passou.
    const text = { club: 'A', other: 'B', competition: 'C' };
    await assert.rejects(forge('cup_upset', win, { params: text }), /does not match its source/);
    const tie = (await db.query<{ m: string; e: string; d: string; w: string; l: string }>(`SELECT m.id m, e.id e, f.world_day::text d, w.club_id w, l.club_id l FROM competitions.tie t JOIN competitions.edition e ON e.id = t.edition_id AND e.season = '2027' AND e.category = 'men_first'
      JOIN calendar.fixture f ON (f.edition_id, f.round, f.slot) = (t.edition_id, t.round, t.slot) JOIN matches.match m ON m.fixture_id = f.id JOIN clubs.team w ON w.id = t.winner_team_id JOIN clubs.team l ON l.id IN (t.home_team_id, t.away_team_id) AND l.id <> w.id
      JOIN competitions.entry n ON n.team_id = w.id AND n.league_season = '2027' JOIN competitions.edition o ON o.id = n.edition_id JOIN competitions.competition c ON c.id = o.competition_id AND c.tier = 1 WHERE e.universe_id = $1 ORDER BY m.id LIMIT 1`, [u])).rows[0]!;
    await assert.rejects(forge('cup_upset', { ...win, day: tie.d }, { clubId: tie.w, otherClubId: tie.l, editionId: tie.e, matchId: tie.m, params: text }), /does not match its source/);
    await assert.rejects(forge('big_win', win, { matchId: undefined }), /source_by_code/);
    await assert.rejects(forge('big_win', win, { params: { ...win.params, feeCents: 5 } }), /parameters do not match/);
    await assert.rejects(forge('big_win', win, { clubId: s.clubs[0] }), /foreign key|source/);
    for (const sql of ['DELETE FROM press.news', 'UPDATE press.news SET importance = 3', 'TRUNCATE press.news']) await assert.rejects(db.query(sql), /append-only/);

    // Um gol sem autor confirmado deixa a edição sem artilheiro, em vez de com um duvidoso.
    const edition = of('top_scorer', 'top_scorer_shared')[0]!.edition, turn = { id: u, day: '2027-12-31', seed: '7' };
    const left = (await back(async (tx) => {
      await tx.query('ALTER TABLE matches.match_event DISABLE TRIGGER append_only');
      await tx.query(`UPDATE matches.match_event v SET detail = '7' FROM matches.match m JOIN calendar.fixture f ON f.id = m.fixture_id WHERE m.id = v.match_id AND f.edition_id = $1 AND v.type = 'goal' AND (v.match_id, v.ordinal) =
        (SELECT x.match_id, x.ordinal FROM matches.match_event x JOIN matches.match y ON y.id = x.match_id JOIN calendar.fixture z ON z.id = y.fixture_id WHERE z.edition_id = $1 AND x.type = 'goal' ORDER BY 1, 2 LIMIT 1)`, [edition]);
      return scorers(tx, turn);
    }))!;
    assert.ok(!left.some((n) => n.editionId === edition));
    assert.equal(left.length, of('top_scorer', 'top_scorer_shared').filter((n) => n.edition !== edition).length);
  });

  await t.test('API: feed do universo e do clube, páginas, filtro e idioma', async () => {
    const token = await login('coach0'), get = (path: string) => call('GET', path, { token });
    const all: any[] = [];
    for (let cursor = ''; ;) {
      const r = await get(`/v1/universes/${u}/news?limit=7${cursor && `&cursor=${cursor}`}`);
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body['locale'], 'pt-BR');
      all.push(...r.body['news']);
      if (!(cursor = r.body['nextCursor'])) break;
    }
    assert.deepEqual(all.map((n) => n.id), news.map((n) => n.id).reverse(), 'da mais nova para a mais antiga, sem falta nem repetição');
    for (const n of all) assert.ok(!/[{}]|undefined/.test(n.headline + n.body), n.body);
    // No mesmo dia, a mais importante vem antes.
    for (const [i, n] of all.entries()) if (all[i + 1]?.day === n.day) assert.ok(n.importance >= all[i + 1].importance);

    const club = of('big_win')[0]!.club, mine = (await get(`/v1/clubs/${club}/news?locale=en&limit=100`)).body;
    assert.equal(mine['locale'], 'en');
    assert.deepEqual(mine['news'].map((n: any) => n.id), news.filter((n) => n.club === club || (n.other === club && n.code !== 'absence')).map((n) => n.id).reverse());
    assert.match(mine['news'].find((n: any) => n.code === 'big_win').headline, / thrash /);
    // Ausência aparece na página do clube do atleta, e não na do adversário do dia.
    const gone = of('absence')[0]!, ids = async (c: string | null) => { const out: string[] = []; for (let cursor = ''; ;) { const r = (await get(`/v1/clubs/${c}/news?limit=100${cursor && `&cursor=${cursor}`}`)).body; out.push(...r['news'].filter((n: { code: string; otherClubId: string | null }) => n.code === 'absence').map((n: { clubId: string; playerId: string }) => `${n.clubId}/${n.playerId}`)); if (!r['nextCursor']) return out; cursor = r['nextCursor']; } };
    assert.ok((await ids(gone.club)).includes(`${gone.club}/${gone.player}`));
    assert.ok((await ids(gone.other)).every((x) => x.startsWith(`${gone.other}/`)));
    const main = (await get(`/v1/universes/${u}/news?minImportance=3&limit=100`)).body['news'];
    assert.deepEqual(main.map((n: any) => n.id), news.filter((n) => n.importance === 3).map((n) => n.id).reverse());
    assert.ok(main.length > 0);
    await call('PATCH', '/v1/me', { token, body: { locale: 'es' } });
    assert.equal((await get(`/v1/universes/${u}/news?limit=1`)).body['locale'], 'es');

    assert.deepEqual((await get(`/v1/universes/${s.universe}/news`)).body['news'], [], 'outro universo não vê nada deste');
    await db.query(`UPDATE world.universe SET kind = 'custom' WHERE id = $1`, [s.universe]);
    const outsider = await login('de-fora');
    for (const [path, status, code] of [[`universes/${s.universe}/news`, 404, 'universe_not_found'], ['clubs/999999/news', 404, 'club_not_found'], [`universes/${u}/news?minImportance=4`, 400, 'invalid_request'],
      [`universes/${u}/news?locale=fr`, 400, 'invalid_request'], [`universes/${u}/news?cursor=x`, 400, 'invalid_request']] as const) {
      const r = await call('GET', `/v1/${path}`, { token: outsider });
      assert.deepEqual([r.status, r.body['code']], [status, code], path);
    }
  });
});

test('clube de pessoa é avisado uma vez, no dia em que acaba a fase do último jogo marcado', async (t) => {
  const db = await freshDb(t), u: any = await foundUniverse(db, smallUniverse, 3, { name: 'Fim' }), universeId: string = u.universeId ?? u.id;
  // O clube cujo último jogo marcado é o último da própria fase.
  const { rows: [club] } = await db.query<{ id: string; early: string; due: string }>(
    `SELECT k.id, (x.world_day - 1)::text early, x.world_day::text due FROM clubs.club k JOIN clubs.team t ON t.club_id = k.id AND t.category = 'men_first'
     JOIN LATERAL (SELECT f.edition_id, f.stage, f.world_day FROM calendar.team_day d JOIN calendar.fixture f ON f.id = d.fixture_id WHERE d.team_id = t.id ORDER BY d.world_day DESC LIMIT 1) x ON true
     WHERE k.universe_id = $1 AND x.world_day = (SELECT max(world_day) FROM calendar.fixture f WHERE f.edition_id = x.edition_id AND f.stage IS NOT DISTINCT FROM x.stage) ORDER BY k.id LIMIT 1`, [universeId]);
  const notices = async (day: string) => {
    await inTx(db, (tx) => pressDay(tx, { id: universeId, day } as any));
    return (await newsOf(db, { clubId: club!.id }, { minImportance: 1, limit: 50 } as any)).filter((n) => n.code.startsWith('season_over'));
  };
  assert.equal((await notices(club!.due)).length, 0, 'clube sem dono não é avisado');
  await db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club!.id]);
  assert.equal((await notices(club!.early)).length, 0);
  const [n, ...more] = await notices(club!.due);
  assert.deepEqual([more.length, n!.params['next']], [0, String(Number(club!.due.slice(0, 4)) + 1)]);
  assert.equal((await notices(club!.due)).length, 1);
  // O mesmo corte serve ao "ir até a pré-temporada": nada antes do fim, a virada depois, e nada quando ela já passou.
  const resumes = `${Number(club!.due.slice(0, 4)) + 1}-01-01`;
  assert.deepEqual(await inTx(db, async (tx) => [await seasonResumesOn(tx, universeId, club!.id, club!.early), await seasonResumesOn(tx, universeId, club!.id, club!.due), await seasonResumesOn(tx, universeId, club!.id, resumes)]), [null, resumes, null]);
  t.diagnostic(`${render('pt-BR', n!.code as any, n!.params as any).headline} | ${render('pt-BR', n!.code as any, n!.params as any).body}`);
});
