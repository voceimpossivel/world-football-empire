import { autumnCountries } from './europe-season.ts';
import type { Tx } from '../../platform/db.ts';
import type { UniverseClock } from '../../modules/world/contract.ts';
import { recordNews, type NewNews } from '../../modules/press/contract.ts';
import { compareText } from './season-plan.ts';

/** O que é notícia. Séries são anunciadas de cinco em cinco; a de invencibilidade, a partir de dez. */
export const PRESS = {
  bigWin: 3, streakStep: 5, unbeatenFrom: 10, longestStreak: 100,
  /** Fora dos relacionados em tantos jogos seguidos, depois de ser titular em outros tantos. */
  absence: 3, youth: 17, scorerGoals: 2, sharedScorers: 3, retirementGames: 1,
} as const;
/** Autor de um gol na súmula do motor. Outro formato não é reconhecido, e o gol fica sem autor. */
export const AUTHOR = '^player=([0-9]{1,3})( |$)';
const FIRST = `('men_first', 'women_first')`;

/**
 * As notícias do dia, tiradas só do que já está gravado. Roda na transação que fecha o dia, depois de tudo: contratos, títulos e virada também
 * são desse dia, e uma queda desfaz notícia e fato juntos. Não é consumidor de eventos: eles não viajam com um universo exportado.
 * Sem rivalidade no banco, não há clássico; aperto financeiro é segredo do clube, e não vira notícia.
 */
export async function pressDay(tx: Tx, u: UniverseClock): Promise<number> {
  const games = await gamesOf(tx, u), list: NewNews[] = [...await transfers(tx, u), ...await loans(tx, u), ...await endings(tx, u), ...await statements(tx, u), ...await showsToday(tx, u), ...await seasonOver(tx, u)];
  if (games.played) list.push(...await titles(tx, u));
  if (games.first.length) list.push(...games.first.flatMap(bigWin), ...await upsets(tx, u, games.first), ...await streaks(tx, u, games.first), ...await absences(tx, u, games.first), ...await debuts(tx, u, games.first), ...await moved(tx, games.first));
  if (u.day.endsWith('-12-31')) list.push(...await champions(tx, u), ...await scorers(tx, u), ...await retirements(tx, u));
  // Por conteúdo, não por id: a mesma ordem em qualquer banco. A mais importante por último, para abrir o feed do dia.
  const keyed = list.map((n) => ({ n, key: JSON.stringify([n.code, Object.values(n.params)]) }));
  keyed.sort((a, b) => a.n.importance - b.n.importance || compareText(a.key, b.key));
  return recordNews(tx, u.id, u.day, keyed.map((k) => k.n));
}

/**
 * No dia em que fecha a fase do último jogo marcado do clube: se ele seguisse adiante, o sorteio deste mesmo dia já teria marcado o próximo.
 * Só para clube de pessoa: os outros encheriam a imprensa do mundo de centenas de avisos no mesmo dia.
 */
async function seasonOver(tx: Tx, u: UniverseClock): Promise<NewNews[]> {
  const { rows } = await tx.query<{ clubId: string; countryId: string; club: string; last: string }>(
    `SELECT k.id "clubId", k.country_id "countryId", k.name club, x.world_day::text last FROM clubs.club k JOIN clubs.team t ON t.club_id = k.id AND t.category = 'men_first'
     JOIN LATERAL (SELECT f.edition_id, f.stage, f.world_day FROM calendar.team_day d JOIN calendar.fixture f ON f.id = d.fixture_id WHERE d.team_id = t.id ORDER BY d.world_day DESC LIMIT 1) x ON true
     WHERE k.universe_id = $1 AND k.control = 'human' AND x.world_day <= $2
       AND $2::date = (SELECT max(f.world_day) FROM calendar.fixture f WHERE f.edition_id = x.edition_id AND f.stage IS NOT DISTINCT FROM x.stage) ORDER BY k.name`, [u.id, u.day]);
  if (!rows.length) return [];
  const autumn = await autumnCountries(tx, u.id);
  return rows.map((r): NewNews => {
    const year = Number(r.last.slice(0, 4)), cross = autumn.has(r.countryId), season = cross && r.last.slice(5) > '07' ? year + 1 : year;
    // Calendário que vira no meio do ano: a temporada leva o ano em que termina, e a seguinte começa nele.
    return { code: cross ? 'season_over_autumn' : 'season_over', importance: 2, category: 'men_first', clubId: r.clubId, params: { club: r.club, season: String(season), next: String(cross ? season : season + 1) } };
  });
}

interface Side { teamId: string; clubId: string; club: string; goals: number }
interface Game { matchId: string; editionId: string; category: string; competition: string; sides: [Side, Side] }

/** Jogos oficiais do dia com placar. Amistoso e base não rendem notícia de partida. */
async function gamesOf(tx: Tx, u: UniverseClock): Promise<{ played: boolean; first: Game[] }> {
  const { rows } = await tx.query<Game & { first: boolean }>(
    `SELECT m.id "matchId", f.edition_id "editionId", f.category, c.name competition, f.category IN ${FIRST} "first",
       json_build_array(json_build_object('teamId', ht.id::text, 'clubId', h.id::text, 'club', h.name, 'goals', m.home_score), json_build_object('teamId', at.id::text, 'clubId', a.id::text, 'club', a.name, 'goals', m.away_score)) sides
     FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id JOIN competitions.edition e ON e.id = f.edition_id JOIN competitions.competition c ON c.id = e.competition_id
     JOIN clubs.team ht ON ht.id = f.home_team_id JOIN clubs.club h ON h.id = ht.club_id JOIN clubs.team at ON at.id = f.away_team_id JOIN clubs.club a ON a.id = at.club_id
     WHERE f.universe_id = $1 AND f.world_day = $2 AND m.status = 'completed' AND m.home_score IS NOT NULL ORDER BY f.id`, [u.id, u.day]);
  return { played: rows.length > 0, first: rows.filter((r) => r.first) };
}
const both = (g: Game): [Side, Side][] => [[g.sides[0], g.sides[1]], [g.sides[1], g.sides[0]]];
const about = (g: Game, own: Side, rival: Side) => ({ category: g.category, clubId: own.clubId, otherClubId: rival.clubId, editionId: g.editionId, matchId: g.matchId });

function bigWin(g: Game): NewNews[] {
  return both(g).flatMap(([own, rival]): NewNews[] => {
    const by = own.goals - rival.goals;
    return by < PRESS.bigWin ? [] : [{
      code: 'big_win', importance: by >= PRESS.bigWin + 2 ? 2 : 1, ...about(g, own, rival),
      params: { club: own.club, other: rival.club, goalsFor: own.goals, goalsAgainst: rival.goals, competition: g.competition },
    }];
  });
}

/** Show que começa hoje na casa de um clube. O valor do aluguel é segredo dele. */
async function showsToday(tx: Tx, u: UniverseClock): Promise<NewNews[]> {
  const { rows } = await tx.query<{ id: string; clubId: string; club: string; stadium: string; nights: number }>(
    `SELECT x.id, x.club_id "clubId", c.name club, s.name stadium, x.nights FROM infrastructure.show x JOIN infrastructure.stadium s ON s.id = x.stadium_id JOIN clubs.club c ON c.id = x.club_id
     WHERE x.universe_id = $1 AND x.starts_on = $2 AND x.answer = 'accepted' ORDER BY x.id`, [u.id, u.day]);
  return rows.map((r) => ({ code: 'stadium_show', importance: 1, category: 'men_first', clubId: r.clubId, showId: r.id, params: { club: r.club, stadium: r.stadium, count: r.nights } }));
}

/** Jogos oficiais que o mandante levou a outro estádio, por show ou por escolha. Casa dividida e campo neutro são rotina, e não notícia. */
async function moved(tx: Tx, games: readonly Game[]): Promise<NewNews[]> {
  const { rows } = await tx.query<{ match: string; reason: string; stadium: string }>(
    `SELECT m.id "match", v.reason, s.name stadium FROM matches.match m JOIN infrastructure.venue v ON v.fixture_id = m.fixture_id JOIN infrastructure.stadium s ON s.id = v.stadium_id
     WHERE m.id = ANY($1) AND v.reason IN ('show', 'chosen', 'demand') ORDER BY m.id`, [games.map((g) => g.matchId)]);
  const at = new Map(games.map((g) => [g.matchId, g]));
  return rows.map((r) => {
    const g = at.get(r.match)!, [own, rival] = g.sides;
    return { code: r.reason === 'show' ? 'moved_by_show' : 'moved_match', importance: 1, ...about(g, own, rival), params: { club: own.club, other: rival.club, stadium: r.stadium, competition: g.competition } };
  });
}

/** Clube da divisão principal eliminado da copa hoje por um de divisão inferior, no jogo ou no sorteio. Na final, a notícia é o título. */
async function upsets(tx: Tx, u: UniverseClock, games: readonly Game[]): Promise<NewNews[]> {
  const { rows } = await tx.query<{ match: string; winner: string }>(
    `SELECT m.id "match", t.winner_team_id winner FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id JOIN competitions.tie t ON (t.edition_id, t.round, t.slot) = (f.edition_id, f.round, f.slot)
     JOIN competitions.edition e ON e.id = t.edition_id AND e.state <> 'finished'
     JOIN competitions.entry w ON w.team_id = t.winner_team_id AND w.league_season = e.season JOIN competitions.edition we ON we.id = w.edition_id JOIN competitions.competition wc ON wc.id = we.competition_id
     JOIN competitions.entry l ON l.team_id = CASE t.winner_team_id WHEN t.home_team_id THEN t.away_team_id ELSE t.home_team_id END AND l.league_season = e.season
     JOIN competitions.edition le ON le.id = l.edition_id JOIN competitions.competition lc ON lc.id = le.competition_id
     WHERE f.universe_id = $1 AND f.world_day = $2 AND f.edition_id = ANY($3) AND lc.tier = 1 AND wc.tier > 1 ORDER BY f.id`, [u.id, u.day, [...new Set(games.map((g) => g.editionId))]]);
  const at = new Map(games.map((g) => [g.matchId, g]));
  return rows.flatMap((r) => both(at.get(r.match)!).filter(([own]) => own.teamId === r.winner).map(([own, rival]): NewNews =>
    ({ code: 'cup_upset', importance: 2, ...about(at.get(r.match)!, own, rival), params: { club: own.club, other: rival.club, competition: at.get(r.match)!.competition } })));
}

/**
 * Jogos oficiais já concluídos de uma equipe t, do mais novo ao mais antigo, até o dia $2 e no máximo $3 por mando. OFFSET 0 obriga o banco a partir
 * do calendário da equipe: nas primeiras rodadas, sem estatísticas, ele varria todas as partidas uma vez por equipe.
 */
const lastGames = (own: 'home_team_id' | 'away_team_id', columns: string): string => `(SELECT f.world_day, m.* FROM calendar.fixture f
  CROSS JOIN LATERAL (SELECT ${columns} FROM matches.match WHERE fixture_id = f.id AND status = 'completed' OFFSET 0) m WHERE f.${own} = t.id AND f.world_day <= $2 AND f.edition_id IS NOT NULL ORDER BY f.world_day DESC, f.id DESC LIMIT $3)`;

/** Resultados oficiais de cada equipe até hoje, do mais novo ao mais antigo: W, D, L, ou ? quando a partida não tem placar. */
async function form(tx: Tx, teamIds: readonly string[], day: string, limit: number): Promise<Map<string, string>> {
  const cut = (own: 'home_team_id' | 'away_team_id', us: string, them: string) => lastGames(own, `CASE WHEN ${us} > ${them} THEN 'W' WHEN ${us} = ${them} THEN 'D' WHEN ${us} < ${them} THEN 'L' ELSE '?' END r`);
  const { rows } = await tx.query<{ id: string; run: string }>(
    `SELECT t.id, x.run FROM unnest($1::bigint[]) t(id) CROSS JOIN LATERAL (SELECT string_agg(r, '' ORDER BY world_day DESC) run FROM (
       SELECT * FROM (${cut('home_team_id', 'home_score', 'away_score')} UNION ALL ${cut('away_team_id', 'away_score', 'home_score')}) y ORDER BY world_day DESC LIMIT $3) z) x`, [teamIds, day, limit]);
  return new Map(rows.map((r) => [r.id, r.run]));
}
const STREAKS = [['win_streak', /^W+/], ['loss_streak', /^L+/], ['unbeaten_run', /^[WD]+/]] as const;

async function streaks(tx: Tx, u: UniverseClock, games: readonly Game[]): Promise<NewNews[]> {
  const teams = games.flatMap((g) => g.sides.map((s) => s.teamId));
  // Cinco jogos bastam para descartar quase todas; só as que sobram são contadas até o fim.
  const alive = [...await form(tx, teams, u.day, PRESS.streakStep)].filter(([, r]) => r.length === PRESS.streakStep && STREAKS.some(([, re]) => re.exec(r)?.[0].length === r.length)).map(([id]) => id);
  const runs = alive.length ? await form(tx, alive, u.day, PRESS.longestStreak) : new Map<string, string>();
  return games.flatMap((g) => both(g).flatMap(([own, rival]) => STREAKS.flatMap(([code, re]): NewNews[] => {
    const run = re.exec(runs.get(own.teamId) ?? '')?.[0] ?? '', count = run.length;
    // No limite da busca, a série pode ser maior do que o que se leu: melhor calar.
    if (!count || count % PRESS.streakStep || count >= PRESS.longestStreak) return [];
    if (code === 'unbeaten_run' && (count < PRESS.unbeatenFrom || !run.includes('D'))) return [];
    return [{ code, importance: count >= 15 ? 3 : count >= 10 ? 2 : 1, ...about(g, own, rival), params: { club: own.club, other: rival.club, goalsFor: own.goals, goalsAgainst: rival.goals, count } }];
  })));
}

/**
 * Titular que sumiu dos relacionados. Sai só das escalações, que são públicas, e não consulta o departamento médico: a notícia aparece igual
 * para lesionado e para preterido, e por isso não conta ao rival o que a API esconde dele. Menor de idade fica de fora.
 */
async function absences(tx: Tx, u: UniverseClock, games: readonly Game[]): Promise<NewNews[]> {
  const sides = games.flatMap((g) => both(g).map(([own, rival]) => ({ g, own, rival }))), n = PRESS.absence;
  const { rows } = await tx.query<{ team: string; playerId: string; name: string }>(
    `WITH last AS MATERIALIZED (SELECT t.id team, x.*, row_number() OVER (PARTITION BY t.id ORDER BY x.world_day DESC) n FROM unnest($1::bigint[]) t(id)
       CROSS JOIN LATERAL (SELECT * FROM (${lastGames('home_team_id', 'id, 0 side')} UNION ALL ${lastGames('away_team_id', 'id, 1 side')}) y ORDER BY world_day DESC LIMIT $3) x)
     SELECT s.team, p.id "playerId", p.full_name name FROM (
       SELECT r.team, l.player_id FROM last r JOIN matches.lineup l ON l.match_id = r.id AND l.side = r.side AND l.roster_index < 11 WHERE r.n > $4 GROUP BY 1, 2 HAVING count(*) = $4) s
     JOIN players.player p ON p.id = s.player_id AND p.birth_date <= $2::date - interval '18 years'
     WHERE NOT EXISTS (SELECT 1 FROM last r JOIN matches.lineup l ON l.match_id = r.id AND l.player_id = s.player_id WHERE r.team = s.team AND r.n <= $4)
       AND EXISTS (SELECT 1 FROM academy.squad_member q WHERE q.team_id = s.team AND q.player_id = s.player_id AND q.period @> $2::date) ORDER BY 1, 2`,
    [sides.map((s) => s.own.teamId), u.day, 2 * n, n]);
  const at = new Map(sides.map((s) => [s.own.teamId, s]));
  return rows.map((r): NewNews => { const { g, own, rival } = at.get(r.team)!; return { code: 'absence', importance: 1, ...about(g, own, rival), playerId: r.playerId, params: { player: r.name, club: own.club, count: n } }; });
}

/** Primeiro jogo oficial em equipe principal de quem tem 17 anos ou menos: conta quem entrou em campo, não quem ficou no banco. */
async function debuts(tx: Tx, u: UniverseClock, games: readonly Game[]): Promise<NewNews[]> {
  const { rows } = await tx.query<{ match: string; side: 0 | 1; playerId: string; name: string; age: number }>(
    `SELECT l.match_id "match", l.side, p.id "playerId", p.full_name name, extract(year FROM age($2::date, p.birth_date))::int age
     FROM academy.match_minutes a JOIN matches.lineup l ON l.match_id = a.match_id AND l.player_id = a.player_id JOIN players.player p ON p.id = a.player_id
     WHERE a.match_id = ANY($1) AND a.minutes > 0 AND p.birth_date > $2::date - make_interval(years => $3::int + 1)
       AND NOT EXISTS (SELECT 1 FROM academy.match_minutes o JOIN matches.match m ON m.id = o.match_id JOIN calendar.fixture f ON f.id = m.fixture_id
         WHERE o.player_id = p.id AND o.world_day < $2 AND o.minutes > 0 AND f.category IN ${FIRST}) ORDER BY 1, 3`, [games.map((g) => g.matchId), u.day, PRESS.youth]);
  const at = new Map(games.map((g) => [g.matchId, g]));
  return rows.map((r): NewNews => {
    const g = at.get(r.match)!, [own, rival] = both(g)[r.side]!;
    return { code: 'youth_debut', importance: r.age < PRESS.youth ? 2 : 1, ...about(g, own, rival), playerId: r.playerId, params: { player: r.name, club: own.club, other: rival.club, age: r.age } };
  });
}

/** Divisão que não é a principal, ou estadual; copa nacional e torneio internacional nunca são. */
const lesser = (c: { format: string; tier: number | null; region: string | null }): boolean => (c.tier === null ? c.format === 'league' || c.region !== null : c.tier !== 1);

/** Edições encerradas com os jogos de hoje: campeões e, no profissional, acesso e queda. A base segue a divisão do profissional; lá, ninguém sobe nem cai. */
async function titles(tx: Tx, u: UniverseClock): Promise<NewNews[]> {
  const { rows } = await tx.query<{ id: string; category: string; first: boolean; season: string; competition: string; format: 'league' | 'cup' | 'staged'; tier: number | null; region: string | null; clubId: string; club: string; points: number | null; table: boolean; lostId: string | null; lost: string | null }>(
    `SELECT e.id, e.category, e.category IN ${FIRST} "first", e.season, c.name competition, c.format, c.tier, c.region, c.format = 'league' OR c.format = 'staged' AND g.body->'champion'->>'take' IS NULL "table", k.id "clubId", k.name club, s.points, v.id "lostId", v.name lost
     FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id JOIN clubs.team t ON t.id = e.champion_team_id JOIN clubs.club k ON k.id = t.club_id
     LEFT JOIN competitions.final_standing s ON s.edition_id = e.id AND s.team_id = t.id LEFT JOIN competitions.regulation g ON g.id = e.regulation_id
     LEFT JOIN clubs.team vt ON vt.id = press.runner_up_of(e.id) LEFT JOIN clubs.club v ON v.id = vt.club_id
     WHERE e.state = 'finished' AND NOT c.decider AND e.id IN (SELECT f.edition_id FROM calendar.fixture f JOIN competitions.result r ON (r.edition_id, r.round, r.slot, r.attempt) = (f.edition_id, f.round, f.slot, f.attempt)
       WHERE f.universe_id = $1 AND f.world_day = $2)
       AND NOT EXISTS (SELECT 1 FROM calendar.fixture f JOIN matches.match m ON m.fixture_id = f.id WHERE f.edition_id = e.id AND f.world_day > $2) ORDER BY e.id`, [u.id, u.day]);
  const list = rows.flatMap((e): NewNews[] => {
    const { club, competition, season } = e, rest = { importance: !e.first ? 1 : lesser(e) ? 2 : 3, category: e.category, clubId: e.clubId, editionId: e.id } as const;
    // Campeão por pontos corridos ou por mata-mata: a notícia só fala em pontos no primeiro caso.
    const second: NewNews[] = e.lostId === null ? [] : [{ code: 'runner_up', ...rest, importance: rest.importance === 3 ? 2 : 1, clubId: e.lostId, otherClubId: e.clubId, params: { club: e.lost!, other: club, competition, season } }];
    return !e.table ? [{ code: 'title_cup', ...rest, params: { club, competition, season } }, ...second]
      : e.points === null ? [] : [{ code: 'title_league', ...rest, params: { club, competition, season, points: e.points } }];
  });
  const moves = (await tx.query<{ code: 'promoted' | 'relegated'; edition: string; category: string; season: string; clubId: string; club: string; from: string; to: string }>(
    `SELECT s.outcome code, e.id edition, e.category, e.season, k.id "clubId", k.name club, c.name "from", d.name "to"
     FROM competitions.final_standing s JOIN competitions.edition e ON e.id = s.edition_id JOIN competitions.competition c ON c.id = e.competition_id
     JOIN competitions.competition d ON d.universe_id = c.universe_id AND d.country_id = c.country_id AND d.category = c.category AND d.tier = c.tier + CASE s.outcome WHEN 'promoted' THEN -1 ELSE 1 END
     JOIN clubs.team t ON t.id = s.team_id JOIN clubs.club k ON k.id = t.club_id WHERE s.edition_id = ANY($1) AND s.outcome IS NOT NULL ORDER BY e.id, s.position`,
    [rows.filter((e) => e.first).map((e) => e.id)])).rows;
  for (const m of moves) list.push({ code: m.code, importance: 2, category: m.category, clubId: m.clubId, editionId: m.edition, params: { club: m.club, fromCompetition: m.from, toCompetition: m.to, season: m.season } });
  return list;
}

/** Concluídas hoje para a equipe principal. O valor não sai daqui. A importância vem da divisão do comprador, que é pública. */
async function transfers(tx: Tx, u: UniverseClock): Promise<NewNews[]> {
  const { rows } = await tx.query<{ id: string; category: string; playerId: string; player: string; to: string; club: string; from: string; other: string; tier: number | null }>(
    `SELECT x.negotiation_id id, x.to_category category, p.id "playerId", p.full_name player, b.id "to", b.name club, s.id "from", s.name other,
       (SELECT min(c.tier) FROM clubs.team t JOIN competitions.entry n ON n.team_id = t.id JOIN competitions.edition e ON e.id = n.edition_id JOIN competitions.competition c ON c.id = e.competition_id
        WHERE t.club_id = b.id AND t.category = x.to_category AND e.season = $3) tier
     FROM transfers.transfer x JOIN players.player p ON p.id = x.player_id JOIN clubs.club b ON b.id = x.to_club_id JOIN clubs.club s ON s.id = x.from_club_id
     WHERE x.universe_id = $1 AND x.completed_on = $2 AND x.to_category IN ${FIRST} ORDER BY x.negotiation_id`, [u.id, u.day, u.day.slice(0, 4)]);
  return rows.map((r) => ({ code: 'transfer', importance: r.tier === 1 ? 2 : 1, category: r.category, clubId: r.to, otherClubId: r.from, playerId: r.playerId, negotiationId: r.id, params: { player: r.player, club: r.club, other: r.other } }));
}

/**
 * Pré-contratos assinados hoje, e atletas de clubes de pessoas que outro clube procurou: assim a pessoa sabe a tempo de renovar. Valores não saem daqui.
 */
async function endings(tx: Tx, u: UniverseClock): Promise<NewNews[]> {
  const { rows } = await tx.query<{ code: 'pre_contract' | 'courted'; playerId: string; player: string; to: string; club: string; from: string; other: string; big: boolean }>(
    `SELECT x.code, p.id "playerId", p.full_name player, b.id "to", b.name club, s.id "from", s.name other, greatest(b.reputation, s.reputation) >= 80 big
     FROM (SELECT 'pre_contract' code, player_id, to_club_id, from_club_id FROM transfers.pre_contract WHERE universe_id = $1 AND signed_on = $2
       UNION ALL SELECT DISTINCT 'courted', a.player_id, a.to_club_id, a.from_club_id FROM transfers.approach a JOIN clubs.club c ON c.id = a.from_club_id WHERE a.universe_id = $1 AND a.made_on = $2 AND a.outcome = 'listening' AND c.control = 'human') x
     JOIN players.player p ON p.id = x.player_id JOIN clubs.club b ON b.id = x.to_club_id JOIN clubs.club s ON s.id = x.from_club_id ORDER BY 1, 2, 4`, [u.id, u.day]);
  return rows.map((r) => ({ code: r.code, importance: r.code === 'pre_contract' && r.big ? 2 : 1, category: 'men_first', clubId: r.to, otherClubId: r.from, playerId: r.playerId, params: { player: r.player, club: r.club, other: r.other } }));
}

/** Declarações de hoje de quem quer sair. */
async function statements(tx: Tx, u: UniverseClock): Promise<NewNews[]> {
  const { rows } = await tx.query<{ playerId: string; player: string; clubId: string; club: string }>(
    `SELECT p.id "playerId", p.full_name player, c.id "clubId", c.name club FROM squad.outburst o JOIN players.player p ON p.id = o.player_id JOIN clubs.club c ON c.id = o.club_id
     WHERE o.universe_id = $1 AND o.happened_on = $2 AND o.kind = 'statement' ORDER BY c.name, p.full_name`, [u.id, u.day]);
  return rows.map((r) => ({ code: 'statement', importance: 1, category: 'men_first', clubId: r.clubId, playerId: r.playerId, params: { player: r.player, club: r.club } }));
}

/** Empréstimos combinados hoje. Pedido sem resposta e a divisão do salário ficam entre os dois clubes. */
async function loans(tx: Tx, u: UniverseClock): Promise<NewNews[]> {
  const { rows } = await tx.query<{ id: string; category: string; playerId: string; player: string; host: string; club: string; owner: string; other: string }>(
    `SELECT l.id, l.host_category category, p.id "playerId", p.full_name player, h.id host, h.name club, o.id owner, o.name other
     FROM transfers.loan l JOIN players.player p ON p.id = l.player_id JOIN clubs.club h ON h.id = l.host_club_id JOIN clubs.club o ON o.id = l.owner_club_id
     WHERE l.universe_id = $1 AND l.agreed_on = $2 AND l.host_category IN ${FIRST} ORDER BY l.id`, [u.id, u.day]);
  return rows.map((r) => ({ code: 'loan', importance: 1, category: r.category, clubId: r.host, otherClubId: r.owner, playerId: r.playerId, loanId: r.id, params: { player: r.player, club: r.club, other: r.other } }));
}

/** Retrospecto da virada: os campeões do profissional na temporada que acaba hoje. */
async function champions(tx: Tx, u: UniverseClock): Promise<NewNews[]> {
  const { rows } = await tx.query<{ id: string; category: string; season: string; competition: string; tier: number | null; region: string | null; format: string; clubId: string; club: string }>(
    `SELECT e.id, e.category, e.season, c.name competition, c.tier, c.region, c.format, k.id "clubId", k.name club FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id
     JOIN clubs.team t ON t.id = e.champion_team_id JOIN clubs.club k ON k.id = t.club_id
     WHERE e.universe_id = $1 AND e.season = $2 AND e.state = 'finished' AND NOT c.decider AND e.category IN ${FIRST} ORDER BY e.id`, [u.id, u.day.slice(0, 4)]);
  return rows.map(({ club, competition, season, ...e }) => ({ code: 'season_champion', importance: lesser(e) ? 1 : 2, category: e.category, clubId: e.clubId, editionId: e.id, params: { club, competition, season } }));
}

/**
 * Artilheiros do profissional. O autor vem da súmula, "player=9 ...", índice no elenco da partida, e só vale se estiver na escalação; gol contra
 * (own=1) é de quem está do outro lado e não conta para ninguém. Um gol sem autor confirmado bastaria para mudar o primeiro lugar: a edição
 * inteira fica sem artilheiro, em vez de ganhar um duvidoso.
 */
export async function scorers(tx: Tx, u: UniverseClock): Promise<NewNews[]> {
  const { rows } = await tx.query<{ edition: string; category: string; season: string; competition: string; tier: number | null; region: string | null; format: string; playerId: string; player: string; clubId: string; club: string; goals: number; tied: number }>(
    `WITH game AS MATERIALIZED (SELECT f.edition_id, f.world_day, m.id, m.home_score, m.away_score, ARRAY[f.home_team_id, f.away_team_id] teams FROM competitions.edition e JOIN calendar.fixture f ON f.edition_id = e.id JOIN matches.match m ON m.fixture_id = f.id
       WHERE e.universe_id = $1 AND e.season = $2 AND e.state = 'finished' AND e.category IN ${FIRST} AND m.status = 'completed'),
     goal AS MATERIALIZED (SELECT g.edition_id, g.id, v.side, v.detail ~ '(^| )own=1( |$)' own, l.player_id FROM game g JOIN matches.match_event v ON v.match_id = g.id AND v.type = 'goal'
       LEFT JOIN matches.lineup l ON l.match_id = g.id AND l.side = CASE WHEN v.detail ~ '(^| )own=1( |$)' THEN 1 - v.side ELSE v.side END AND l.roster_index = substring(v.detail FROM '${AUTHOR}')::int),
     -- Placar conhecido, um gol na súmula para cada gol do placar, todos com autor.
     doubtful AS (SELECT DISTINCT g.edition_id FROM game g LEFT JOIN (SELECT id, count(*) FILTER (WHERE side = 0) h, count(*) FILTER (WHERE side = 1) a, bool_and(player_id IS NOT NULL) known FROM goal GROUP BY id) x ON x.id = g.id
       WHERE (coalesce(x.h, 0), coalesce(x.a, 0), coalesce(x.known, true)) IS DISTINCT FROM (g.home_score::bigint, g.away_score::bigint, true)),
     tally AS (SELECT edition_id, player_id, count(*)::int goals, rank() OVER (PARTITION BY edition_id ORDER BY count(*) DESC) place FROM goal WHERE NOT own GROUP BY 1, 2)
     SELECT e.id edition, e.category, e.season, c.name competition, c.tier, c.format, p.id "playerId", p.full_name player, k.id "clubId", k.name club, t.goals, count(*) OVER (PARTITION BY t.edition_id)::int tied
     FROM tally t JOIN competitions.edition e ON e.id = t.edition_id JOIN competitions.competition c ON c.id = e.competition_id JOIN players.player p ON p.id = t.player_id
     -- Quem trocou de clube no meio da edição aparece pelo último em que foi relacionado nela.
     CROSS JOIN LATERAL (SELECT g.teams[l.side + 1] team FROM game g JOIN matches.lineup l ON l.match_id = g.id AND l.player_id = p.id WHERE g.edition_id = e.id ORDER BY g.world_day DESC LIMIT 1) q
     JOIN clubs.team y ON y.id = q.team JOIN clubs.club k ON k.id = y.club_id
     WHERE t.place = 1 AND t.goals >= $3 AND t.edition_id NOT IN (SELECT edition_id FROM doubtful) ORDER BY e.id, p.id`, [u.id, u.day.slice(0, 4), PRESS.scorerGoals]);
  return rows.filter((r) => r.tied <= PRESS.sharedScorers).map((r): NewNews => {
    const rest = { importance: lesser(r) ? 1 : 2, category: r.category, clubId: r.clubId, playerId: r.playerId, editionId: r.edition } as const;
    const params = { player: r.player, club: r.club, competition: r.competition, season: r.season, goals: r.goals };
    return r.tied > 1 ? { code: 'top_scorer_shared', ...rest, params: { ...params, count: r.tied } } : { code: 'top_scorer', ...rest, params };
  });
}

/** Quem parou na virada de hoje e chegou a jogar por uma equipe principal. */
async function retirements(tx: Tx, u: UniverseClock): Promise<NewNews[]> {
  const season = Number(u.day.slice(0, 4));
  const { rows } = await tx.query<{ playerId: string; player: string; age: number; category: string; clubId: string; club: string; games: number }>(
    `SELECT p.id "playerId", p.full_name player, extract(year FROM age($3::date, p.birth_date))::int age, d.from_category category, k.id "clubId", k.name club, g.games
     FROM contracts.season_decision d JOIN players.player p ON p.id = d.player_id JOIN clubs.club k ON k.id = d.club_id
     CROSS JOIN LATERAL (SELECT count(*)::int games FROM academy.match_minutes a JOIN matches.match m ON m.id = a.match_id JOIN calendar.fixture f ON f.id = m.fixture_id
       WHERE a.player_id = p.id AND a.minutes > 0 AND f.category IN ${FIRST}) g
     WHERE d.universe_id = $1 AND d.season = $2 AND d.kind = 'retired' AND d.from_category IN ${FIRST} AND g.games >= $4 ORDER BY p.id`, [u.id, season, u.day, PRESS.retirementGames]);
  return rows.map((r) => ({ code: 'retirement', importance: r.games >= 100 ? 2 : 1, category: r.category, clubId: r.clubId, playerId: r.playerId, decisionSeason: season, params: { player: r.player, club: r.club, age: r.age, count: r.games } }));
}
