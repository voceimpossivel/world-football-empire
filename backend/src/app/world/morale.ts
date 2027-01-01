import type { Db, Tx } from '../../platform/db.ts';
import type { Regulation } from '../../modules/competitions/contract.ts';
import { armbandEffect, captainsOf, expectedShare, leadership, LIFE, mentorsOf, outburstEffect, OUTBURST, outburstsOf, ownRole, sidelinedOn, promisesOf, quarrelEffect, quarrelsOf, roleEffect, talkEffect, meetingEffect, meetingsOf, talksOf, unrestEffect, unrestOf, type OwnRole, type Place, type SquadRole } from '../../modules/squad/contract.ts';
import { candidates, FORMATION_SLOTS, pickLineup, rating, type Candidate } from './lineup.ts';

/**
 * Moral de cada atleta antes do jogo, de -1 a 1; 0 é o normal. A conta não é gravada: sai dos jogos e dos minutos que já estão no banco e do que
 * a pessoa combinou com cada um (modules/squad); o valor usado fica congelado na escalação da partida.
 *
 * A equipe se anima com o que surpreende, não com o que já se esperava. O favorito que só cumpre o papel ganha pouco e, se tropeça, cai muito;
 * o pequeno que arranca pontos do grande sobe. Se a moral seguisse os pontos, os fortes ficariam cada vez mais fortes.
 */
export const MORALE = {
  /** Só os últimos jogos, dentro deste prazo em dias; cada um pesa esta fração do seguinte. */
  games: 6, days: 45, fade: .8,
  /** Sem jogo, a fase e os minutos vão sendo esquecidos: inteiros até rest dias depois do último, nada depois de rest + gone. */
  rest: 15, gone: 20,
  /**
   * Vantagem de jogar em casa e escala da diferença, em pontos de reputação: as que melhor explicam 8.396 jogos do mundo real com o motor de regras 8 (bench/mood-lab.ts). Se o motor
   * mudar o quanto o favorito vence, medir de novo: esperar demais dele o deixa sempre em baixa, mesmo ganhando; esperar de menos, sempre em alta.
   */
  home: 4, scale: 20,
  /** Nem o maior favorito é dado como vencedor certo: com 20 pontos ou mais, ele faz 76%. */
  surest: .76,
  /** Quanto vale vencer por um gol, por dois e por três ou mais; a derrota é o espelho. Perder por pouco abate menos. */
  margin: [.5, .86, .95, 1],
  weight: { friendly: .25, league: 1, knockout: 1.5 },
  team: 1.1,
  /** A fase ganha peso aos poucos: inteira só a partir deste número de jogos em um ano (rampDays), para um tropeço na estreia não derrubar o vestiário todo. */
  ramp: 5, rampDays: 365,
  /** Parte de cada um: quem merece jogar e não joga se frustra, e quem joga mais do que o esperado se anima. O que cada um espera está em modules/squad. */
  own: { games: 5, down: .4, up: .25 },
} as const;

export interface PlayedGame {
  /** Gols de diferença; negativo na derrota. */
  diff: number;
  /** Reputação da equipe menos a do rival. */
  gap: number; home: 1 | 0 | -1; weight: number;
}
const round = (n: number): number => Math.round(Math.max(-1, Math.min(1, n)) * 100) / 100 || 0;

/** De 0 a 1, .5 no empate. */
export const worth = (diff: number): number => { const v = MORALE.margin[Math.min(3, Math.abs(diff))]!; return diff < 0 ? 1 - v : v; };

/** Quanto do jogo se esperava dela, de 0 a 1. */
export const expected = (g: Pick<PlayedGame, 'gap' | 'home'>): number => Math.min(MORALE.surest, Math.max(1 - MORALE.surest, 1 / (1 + Math.exp(-(g.gap + MORALE.home * g.home) / MORALE.scale))));

/** O quanto os últimos jogos, do mais recente ao mais antigo, foram melhores ou piores do que o esperado. Poucos jogos mudam pouco. */
export function teamMorale(games: readonly PlayedGame[], played = games.length): number {
  let sum = 0, full = 0;
  for (let i = 0; i < MORALE.games; i++) {
    const w = MORALE.fade ** i, g = games[i];
    full += w;
    if (g) sum += w * g.weight * (worth(g.diff) - expected(g));
  }
  return MORALE.team * sum / full * Math.min(1, played / MORALE.ramp);
}
/** Quanto ainda pesa o que se jogou, conforme os dias desde o último jogo. */
export const freshness = (days: number): number => Math.max(0, Math.min(1, 1 - (days - MORALE.rest) / MORALE.gone));
/** expected: parte dos minutos que ele espera. share: parte dos minutos jogada nos jogos em que podia jogar. */
export function ownMorale(expected: number, share: number, games: number): number {
  if (games < MORALE.own.games) return 0;
  const gap = share - expected;
  return gap * (gap < 0 ? MORALE.own.down : MORALE.own.up);
}

export interface Mood {
  total: number;
  /** As partes: fase da equipe, quanto o capitão segura dela, minutos, reação ao papel combinado, conversas e braçadeira perdida. */
  team: number; captain: number; minutes: number; role: number; talks: number; armband: number;
  /** A última reunião com o elenco, igual para todos. */
  meeting: number;
  /** Queixa que dura semanas e briga recente. Só em clube de pessoa. */
  unrest: number; row: number;
  /** Como ele se vê, o que foi combinado e a parte dos minutos que espera e que jogou nos últimos jogos em que podia jogar. */
  ownRole: OwnRole; promised: { role: SquadRole; madeOn: string; days: number } | null; expected: number; share: number; games: number;
}
export interface Morale {
  of(teamId: string, playerId: string): number;
  /** Só para quem está à disposição da equipe. */
  mood(teamId: string, playerId: string): Mood | null;
  /** Quem comanda o grupo: o escolhido pela pessoa, se está no elenco; senão, o mais indicado. */
  captain(teamId: string): { playerId: string; chosen: boolean; leadership: number } | null;
  leadership(teamId: string, playerId: string): number | null;
  /** Os garotos que ganhariam um mentor se o clube escolhesse sozinho: os melhores, um para cada veterano em condições de guiar. */
  pupils(teamId: string): string[];
}

/** Quanto rende na própria posição, descansado. */
const level = (c: Candidate): number => rating({ ...c, condition: 1 }, c.position === 'DM' || c.position === 'AM' ? 'CM' : c.position);
/** Quantos, além dos titulares, disputam vaga de verdade. */
const SECOND = 7;
/**
 * O lugar de cada um na disputa pela posição, sem contar o cansaço de hoje: poupado não vira reserva. Titular é quem está entre os onze na maioria das formações;
 * assim ninguém espera ser titular onde já há dois melhores para duas vagas. As alternativas são quem entra em alguma formação e, depois, os melhores do segundo time. O goleiro reserva não espera revezar.
 */
export function placesOf(squad: readonly Candidate[]): Map<string, Place> {
  const rested = squad.map((c) => ({ ...c, condition: 1 })), times = new Map<string, number>(), elevens = Object.values(FORMATION_SLOTS).map((slots) => pickLineup(rested, 0, undefined, slots));
  // Elenco sem onze atletas: todos jogam.
  if (elevens.some((e) => !e)) return new Map(squad.map((c) => [c.playerId, 'eleven']));
  for (const e of elevens) for (const c of e!) times.set(c.playerId, (times.get(c.playerId) ?? 0) + 1);
  const first = new Set([...times].filter(([, n]) => 2 * n > elevens.length).map(([id]) => id)), rest = rested.filter((c) => !first.has(c.playerId) && c.position !== 'GK');
  const other = pickLineup(rested.filter((c) => !first.has(c.playerId)), 0) ?? rest, place = (c: Candidate): number => (times.has(c.playerId) ? 0 : other.some((o) => o.playerId === c.playerId) ? 1 : 2);
  const second = new Set(rest.filter((c) => place(c) < 2).sort((a, b) => place(a) - place(b) || level(b) - level(a) || (BigInt(a.playerId) < BigInt(b.playerId) ? -1 : 1)).slice(0, SECOND).map((c) => c.playerId));
  return new Map(squad.map((c) => [c.playerId, first.has(c.playerId) ? 'eleven' : second.has(c.playerId) ? 'second' : 'out']));
}
/** A lista separada por chave, cada grupo na ordem em que estava. */
function grouped<T>(list: readonly T[], key: (x: T) => string): (k: string) => T[] {
  const out = new Map<string, T[]>();
  for (const x of list) { const k = key(x), l = out.get(k); if (l) l.push(x); else out.set(k, [x]); }
  return (k) => out.get(k) ?? [];
}

/** squads: quem está à disposição de cada equipe no dia. Quem veio de outra equipe do clube fica com a moral do grupo. */
export async function moraleOn(db: Db | Tx, squads: ReadonlyMap<string, readonly Candidate[]>, day: string): Promise<Morale> {
  // Vêm também os jogos um pouco mais antigos, que só contam para saber se a equipe já está em ritmo (ramp).
  const { rows: recent } = await db.query<{ team: string; since: number; match: string; diff: number; gap: number; home: boolean; edition: string | null; format: string | null; stage: string | null; regulation: Regulation | null }>(
    `SELECT t.id team, ($2::date - g.world_day)::int since, g.match, g.diff, c.reputation - g.reputation gap, g.home, g.edition, g.format, g.stage, g.regulation
     FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id CROSS JOIN LATERAL (
       SELECT m.id "match", CASE f.home_team_id WHEN t.id THEN m.home_score - m.away_score ELSE m.away_score - m.home_score END diff, r.reputation, f.home_team_id = t.id home,
         f.edition_id edition, k.format, f.stage, b.body regulation, d.world_day
       FROM calendar.team_day d JOIN calendar.fixture f ON f.id = d.fixture_id JOIN matches.match m ON m.fixture_id = f.id AND m.status = 'completed' AND m.home_score IS NOT NULL
       JOIN clubs.team o ON o.id = CASE f.home_team_id WHEN t.id THEN f.away_team_id ELSE f.home_team_id END JOIN clubs.club r ON r.id = o.club_id
       LEFT JOIN competitions.edition e ON e.id = f.edition_id LEFT JOIN competitions.competition k ON k.id = e.competition_id LEFT JOIN competitions.regulation b ON b.id = e.regulation_id
       WHERE d.team_id = t.id AND d.world_day < $2::date AND d.world_day >= $2::date - $3::int ORDER BY d.world_day DESC LIMIT $4) g
     WHERE t.id = ANY($1::bigint[]) ORDER BY t.id, g.world_day DESC`, [[...squads.keys()], day, MORALE.rampDays, MORALE.games]);
  const rows = recent.filter((r) => r.since <= MORALE.days);
  // Só contam os jogos em que o atleta já era da equipe e não estava lesionado. Suspensão conta: ficar fora por cartão também abate.
  // coalesce por dentro: least ignora nulos, e quem não entrou contaria como 90 minutos.
  const minutes = await db.query<{ team: string; player: string; games: number; share: number }>(
    `SELECT s.team_id team, s.player_id player, count(*)::int games, coalesce(sum(least(coalesce(n.minutes, 0), 90)), 0)::float8 / (90 * count(*)) share
     FROM unnest($1::bigint[], $2::bigint[]) x (team, match) JOIN matches.match m ON m.id = x.match JOIN calendar.fixture f ON f.id = m.fixture_id
     -- LATERAL com OFFSET 0 e o período fora do índice: o elenco vem pelo índice da equipe e os minutos pela chave (partida, atleta).
     -- Na junção solta, o banco percorria o elenco de todas as equipes, e relia a partida inteira para cada atleta.
     -- "= ANY" em vez de "=": com "=", o banco procurava a equipe no índice da regra de períodos, que começa pelo atleta, e levava cinco vezes mais.
     CROSS JOIN LATERAL (SELECT m2.team_id, m2.player_id FROM academy.squad_member m2 WHERE m2.team_id = ANY(ARRAY[x.team]) AND (m2.period @> f.world_day) IS TRUE AND (m2.period @> $3::date) IS TRUE OFFSET 0) s
     LEFT JOIN LATERAL (SELECT n2.minutes FROM academy.match_minutes n2 WHERE n2.match_id = m.id AND n2.player_id = s.player_id OFFSET 0) n ON true
     WHERE NOT EXISTS (SELECT 1 FROM medical.injury i WHERE i.player_id = s.player_id AND i.injured_on < f.world_day AND (i.returned_on IS NULL OR i.returned_on > f.world_day))
     GROUP BY s.team_id, s.player_id`, [rows.map((r) => r.team), rows.map((r) => r.match), day]);
  const played = new Map(minutes.rows.map((r) => [`${r.team}:${r.player}`, r]));
  const teamIds = [...squads.keys()], year = Number(day.slice(0, 4));
  const promises = new Map((await promisesOf(db, teamIds, day)).map((p) => [`${p.teamId}:${p.playerId}`, p]));
  const meetings = await meetingsOf(db, teamIds, day, LIFE.meeting.fades);
  const talks = await talksOf(db, teamIds, day, LIFE.talkFades), captains = await captainsOf(db, teamIds, day);
  // Idade e tempo de clube: a equipe principal e a base contam juntas.
  const people = new Map((await db.query<{ team: string; player: string; age: number; born: number; years: number }>(
    `SELECT x.team, x.player, ($3::date - p.birth_date) / 365.25::float8 age, extract(year FROM p.birth_date)::int born, coalesce((SELECT $3::date - min(lower(s.period)) FROM academy.squad_member s JOIN clubs.team o ON o.id = s.team_id
       WHERE s.player_id = x.player AND o.club_id = t.club_id), 0) / 365.25::float8 years
     FROM unnest($1::bigint[], $2::bigint[]) x (team, player) JOIN clubs.team t ON t.id = x.team JOIN players.player p ON p.id = x.player`,
    [[...squads].flatMap(([t, l]) => l.map(() => t)), [...squads.values()].flatMap((l) => l.map((c) => c.playerId)), day])).rows.map((r) => [`${r.team}:${r.player}`, r]));
  // Vestiário: só o profissional tem, e fica gravado por clube.
  const clubOf = new Map((await db.query<{ id: string; club: string }>(`SELECT id, club_id club FROM clubs.team WHERE id = ANY($1::bigint[]) AND category = 'men_first' AND club_id IS NOT NULL`, [teamIds])).rows.map((r) => [r.id, r.club])), clubIds = [...clubOf.values()];
  const upset = new Map((await unrestOf(db, clubIds, day)).map((x) => [`${x.clubId}:${x.playerId}`, unrestEffect(x.heat)])), quarrels = await quarrelsOf(db, clubIds, day);
  const bursts = await outburstsOf(db, clubIds, day, OUTBURST.groupFades), apart = new Set((await sidelinedOn(db, clubIds, day)).map((x) => x.playerId));
  const group = new Map<string, { team: number; captain: number }>(), moods = new Map<string, Mood>(), leads = new Map<string, number>(), chiefs = new Map<string, { playerId: string; chosen: boolean; leadership: number }>();
  // Separado uma vez por equipe e por clube: filtrar a lista inteira a cada equipe crescia com o quadrado do mundo.
  const rowsOf = grouped(rows, (r) => r.team), recentOf = grouped(recent, (r) => r.team), captainsIn = grouped(captains, (c) => c.teamId), meetingsIn = grouped(meetings, (m) => m.teamId);
  const talksIn = grouped(talks, (t) => t.teamId), burstsIn = grouped(bursts, (b) => b.clubId), quarrelsIn = grouped(quarrels, (q) => q.clubId);
  for (const [team, squad] of squads) {
    const games = rowsOf(team).map((r): PlayedGame => {
      const stage = r.regulation?.stages.find((s) => s.key === r.stage);
      return { diff: r.diff, gap: r.gap, home: stage?.neutral ? 0 : r.home ? 1 : -1,
        weight: MORALE.weight[r.edition === null ? 'friendly' : r.format === 'cup' || stage?.kind === 'knockout' ? 'knockout' : 'league'] };
    });
    const places = placesOf(squad);
    const order = [...squad].sort((a, b) => level(b) - level(a) || (BigInt(a.playerId) < BigInt(b.playerId) ? -1 : 1));
    for (const c of order) { const p = people.get(`${team}:${c.playerId}`)!; leads.set(`${team}:${c.playerId}`, leadership(c.skills.composure, p.age, p.years)); }
    const lead = (c: Candidate): number => leads.get(`${team}:${c.playerId}`)!;
    const [named, before] = captainsIn(team), chosen = order.find((c) => c.playerId === named?.playerId);
    // Sem escolha de ninguém, entre os que mais jogam. Empate: o melhor.
    const chief = chosen ?? order.slice(0, 14).reduce<Candidate | undefined>((a, b) => (a && lead(a) >= lead(b) ? a : b), undefined);
    if (chief) chiefs.set(team, { playerId: chief.playerId, chosen: chief === chosen, leadership: lead(chief) });
    const rest = freshness(rowsOf(team)[0]?.since ?? 0), mood = teamMorale(games, recentOf(team).length) * rest, held = chief && mood < 0 ? -mood * LIFE.captain * lead(chief) : 0;
    group.set(team, { team: mood, captain: held });
    const meeting = meetingsIn(team).reduce((n, m) => n + meetingEffect(m.effect, m.days), 0);
    for (const c of order) {
      const at = `${team}:${c.playerId}`, p = played.get(at), promise = promises.get(at) ?? null, own = ownRole(places.get(c.playerId)!, year - people.get(at)!.born);
      const expected = expectedShare(own, promise), minutes = p ? ownMorale(expected, p.share, p.games) * rest : 0;
      const role = promise ? roleEffect(promise.ownRole, promise.role, promise.days) : 0;
      const said = talksIn(team).filter((t) => t.playerId === c.playerId).reduce((n, t) => n + talkEffect(t.effect, t.days), 0);
      const armband = named && before?.playerId === c.playerId && named.playerId !== c.playerId ? armbandEffect(named.days) : 0;
      const asked = Math.max(-LIFE.most, Math.min(LIFE.most, role + said + armband));
      const club = clubOf.get(team), unrest = (upset.get(`${club}:${c.playerId}`) ?? 0) + outburstEffect(burstsIn(club!), c.playerId, apart);
      const row = Math.max(-.15, quarrelsIn(club!).filter((q) => q.playerId === c.playerId || q.otherId === c.playerId).reduce((n, q) => n + quarrelEffect(q, c.playerId), 0));
      moods.set(at, { unrest, row, total: round(mood + held + meeting + minutes + asked + unrest + row), meeting, team: mood, captain: held, minutes, role, talks: said, armband,
        ownRole: own, promised: promise && { role: promise.role, madeOn: promise.madeOn, days: promise.days }, expected, share: p?.share ?? 0, games: p?.games ?? 0 });
    }
  }
  return {
    of: (team, player) => moods.get(`${team}:${player}`)?.total ?? round((group.get(team)?.team ?? 0) + (group.get(team)?.captain ?? 0)),
    mood: (team, player) => moods.get(`${team}:${player}`) ?? null, captain: (team) => chiefs.get(team) ?? null, leadership: (team, player) => leads.get(`${team}:${player}`) ?? null,
    pupils: (team) => {
      const squad = [...(squads.get(team) ?? [])].sort((a, b) => level(b) - level(a) || (BigInt(a.playerId) < BigInt(b.playerId) ? -1 : 1)), who = (c: Candidate) => people.get(`${team}:${c.playerId}`)!;
      const guides = squad.filter((c) => who(c).age >= LIFE.mentor.age && leads.get(`${team}:${c.playerId}`)! >= LIFE.mentor.leadership).length;
      return squad.filter((c) => year - who(c).born <= LIFE.mentor.pupilAge).slice(0, Math.min(guides, LIFE.mentor.perTeam)).map((c) => c.playerId);
    },
  };
}

/** Quanto a moral muda a evolução da semana, de ponta a ponta: contente aprende um pouco mais. */
export const MOTIVATION = .1;
/** Multiplicador da evolução na semana que termina no dia, para quem está fora do normal. Todas as equipes do universo, com a mesma moral que vai a campo. */
export async function motivation(tx: Tx, universeId: string, day: string): Promise<Map<string, number>> {
  const teams = (await tx.query<{ id: string }>('SELECT id FROM clubs.team WHERE universe_id = $1 AND club_id IS NOT NULL ORDER BY id', [universeId])).rows.map((r) => r.id), out = new Map<string, number>();
  const squads = await candidates(tx, teams, day), morale = await moraleOn(tx, squads, day);
  for (const [team, squad] of squads) for (const c of squad) { const m = morale.of(team, c.playerId); if (m) out.set(c.playerId, 1 + MOTIVATION * m); }
  // Clube da IA escolhe mentor para os garotos da equipe principal, sem gravar a escolha.
  const ai = (await tx.query<{ id: string }>(`SELECT t.id FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id WHERE c.universe_id = $1 AND c.control = 'ai' AND t.category = 'men_first' ORDER BY t.id`, [universeId])).rows;
  for (const t of ai) for (const id of morale.pupils(t.id)) out.set(id, (out.get(id) ?? 1) * LIFE.mentor.growth);
  for (const m of await mentorsOf(tx, teams, day)) if (m.days >= 7) out.set(m.playerId, (out.get(m.playerId) ?? 1) * LIFE.mentor.growth); // a semana inteira com ele
  return out;
}
