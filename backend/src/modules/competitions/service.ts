import type { Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { publish } from '../../platform/events.ts';
import { coinToss, cupFirstRound, cupPair, cupRounds, doubleRoundRobin, hash64, shuffle } from './draw.ts';
import { rank, type Score, type Standing, type TableRule } from './standings.ts';

export interface NewTableRule extends TableRule { name: string; version: number; promotionSlots: number; relegationSlots: number }
export interface NewEdition {
  competitionId: string; season: string; ruleSetId: string;
  /** Obrigatório em liga, proibido em copa. */
  tableRuleId?: string;
  drawSeed: bigint;
  /** Do mais forte para o mais fraco: define os cabeças de chave. */
  teamIds: string[];
}
/** Jogo a marcar no calendário. */
export interface Game { round: number; slot: number; attempt: 1 | 2; homeTeamId: string; awayTeamId: string }
export interface Draw { format: 'league' | 'cup'; rounds: number; games: Game[] }
export interface GameResult extends Game { editionId: string; homeScore: number; awayScore: number }

interface EditionRow {
  id: string; universe_id: string; competition_id: string; category: string; season: string; state: 'scheduled' | 'running' | 'finished';
  rule_set_id: string; table_rule_id: string | null; draw_seed: string | null; entrants: number | null; champion_team_id: string | null;
  country_id: string | null; tier: number | null; format: 'league' | 'cup';
}

/** Um universo por vez cria edições e marca jogos: dias livres e vagas entre divisões são lidos antes de gravar. */
export async function lockCalendar(tx: Tx, universeId: string): Promise<void> {
  await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`calendar:${universeId}`]);
}

async function edition(tx: Tx, id: string, lock = false): Promise<EditionRow> {
  const { rows } = await tx.query<EditionRow>(
    `SELECT e.*, c.country_id, c.tier, c.format FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id
     WHERE e.id = $1 ${lock ? 'FOR UPDATE OF e' : ''}`, [id]);
  if (!rows[0]) throw new AppError('invalid_request', ['editionId']);
  return rows[0];
}

export const entries = async (tx: Tx, editionId: string): Promise<{ teamId: string; seed: number }[]> =>
  (await tx.query<{ teamId: string; seed: number }>('SELECT team_id "teamId", seed FROM competitions.entry WHERE edition_id = $1 ORDER BY seed', [editionId])).rows;

/** Mesmo nome e versão com o mesmo conteúdo devolve o regulamento existente; com outro conteúdo, é recusado. */
export async function createTableRule(tx: Tx, r: NewTableRule): Promise<string> {
  const values = [r.name, r.version, r.pointsWin, r.pointsDraw, r.tiebreakers, r.promotionSlots, r.relegationSlots];
  await tx.query(`INSERT INTO competitions.table_rule (name, version, points_win, points_draw, tiebreakers, promotion_slots, relegation_slots)
    VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (name, version) DO NOTHING`, values);
  const { rows } = await tx.query<{ id: string }>(`SELECT id FROM competitions.table_rule WHERE name = $1 AND version = $2 AND points_win = $3
    AND points_draw = $4 AND tiebreakers = $5 AND promotion_slots = $6 AND relegation_slots = $7`, values);
  if (!rows[0]) throw new AppError('invalid_request', ['version']);
  return rows[0].id;
}

/** Divisões vizinhas da mesma temporada, país e categoria. */
async function neighbours(tx: Tx, e: { universe_id: string; country_id: string | null; category: string; tier: number | null; season: string }) {
  if (e.tier === null) return {};
  const { rows } = await tx.query<{ tier: number; state: string; competition_id: string; promotion_slots: number; relegation_slots: number }>(
    `SELECT c.tier, x.state, x.competition_id, r.promotion_slots, r.relegation_slots FROM competitions.edition x
     JOIN competitions.competition c ON c.id = x.competition_id JOIN competitions.table_rule r ON r.id = x.table_rule_id
     WHERE c.universe_id = $1 AND c.country_id = $2 AND c.category = $3 AND x.season = $4 AND c.format = 'league' AND c.tier IN ($5::int - 1, $5::int + 1)`,
    [e.universe_id, e.country_id, e.category, e.season, e.tier]);
  return { above: rows.find((r) => r.tier === e.tier! - 1), below: rows.find((r) => r.tier === e.tier! + 1) };
}

/** Cria a edição com os inscritos. Repetir com os mesmos dados devolve a edição existente. */
export async function createEdition(tx: Tx, n: NewEdition): Promise<{ editionId: string; created: boolean }> {
  const c = (await tx.query<{ universe_id: string; country_id: string | null; category: string; tier: number | null; format: string }>(
    'SELECT universe_id, country_id, category, tier, format FROM competitions.competition WHERE id = $1', [n.competitionId])).rows[0];
  if (!c) throw new AppError('invalid_request', ['competitionId']);
  if ((c.format === 'league') !== (n.tableRuleId !== undefined)) throw new AppError('invalid_request', ['tableRuleId']);
  await lockCalendar(tx, c.universe_id);
  const old = (await tx.query<EditionRow>('SELECT * FROM competitions.edition WHERE competition_id = $1 AND season = $2', [n.competitionId, n.season])).rows[0];
  // Edição só anunciada, sem inscritos nem semente: recebe agora as inscrições.
  const blank = old && old.draw_seed === null && old.rule_set_id === n.ruleSetId && !(await entries(tx, old.id)).length ? old.id : null;
  if (old && !blank) {
    const teams = (await entries(tx, old.id)).map((e) => e.teamId);
    const same = old.rule_set_id === n.ruleSetId && (old.table_rule_id ?? undefined) === n.tableRuleId && old.draw_seed === String(n.drawSeed)
      && teams.join() === n.teamIds.join();
    if (!same) throw new AppError('invalid_request', ['season']);
    return { editionId: old.id, created: false };
  }
  const known = await tx.query('SELECT 1 FROM clubs.team WHERE universe_id = $1 AND category = $2 AND id = ANY($3)', [c.universe_id, c.category, n.teamIds]);
  // Repetida, inexistente, de outro universo ou de outra categoria. O banco também recusa.
  if (n.teamIds.length < 2 || known.rowCount !== n.teamIds.length) throw new AppError('invalid_request', ['teamIds']);
  if (n.tableRuleId !== undefined) {
    const r = (await tx.query<{ p: number; r: number }>('SELECT promotion_slots p, relegation_slots r FROM competitions.table_rule WHERE id = $1', [n.tableRuleId])).rows[0];
    const { above, below } = await neighbours(tx, { ...c, season: n.season });
    // Quem desce de uma divisão ocupa a vaga de quem sobe da outra: os números precisam ser iguais.
    if (!r || r.p + r.r > n.teamIds.length || (above && above.relegation_slots !== r.p) || (below && below.promotion_slots !== r.r)) throw new AppError('invalid_request', ['tableRuleId']);
    // Uma vizinha encerrada já decidiu suas vagas sem contar com esta divisão.
    if (above?.state === 'finished' || below?.state === 'finished') throw new AppError('invalid_request', ['season']);
  }
  const { rows } = blank ? await tx.query<{ id: string }>('UPDATE competitions.edition SET table_rule_id = $2, draw_seed = $3 WHERE id = $1 RETURNING id', [blank, n.tableRuleId ?? null, String(n.drawSeed)]) : await tx.query<{ id: string }>(
    `INSERT INTO competitions.edition (universe_id, competition_id, category, season, rule_set_id, table_rule_id, draw_seed) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [c.universe_id, n.competitionId, c.category, n.season, n.ruleSetId, n.tableRuleId ?? null, String(n.drawSeed)]);
  const editionId = rows[0]!.id;
  await tx.query(`INSERT INTO competitions.entry (edition_id, universe_id, category, team_id, seed)
    SELECT $1, $2, $3, id, n FROM unnest($4::bigint[]) WITH ORDINALITY x(id, n)`, [editionId, c.universe_id, c.category, n.teamIds]);
  return { editionId, created: true };
}

/** Fecha as inscrições e sorteia os jogos: todos em liga, a primeira fase em copa. Só pode ser feito uma vez. */
export async function drawEdition(tx: Tx, editionId: string): Promise<Draw> {
  const e = await edition(tx, editionId, true);
  if (e.entrants !== null || e.draw_seed === null) throw new AppError('invalid_request', ['editionId']);
  const teams = (await entries(tx, editionId)).map((x) => x.teamId);
  if (teams.length < 2) throw new AppError('invalid_request', ['teamIds']);
  await tx.query('UPDATE competitions.edition SET entrants = $2 WHERE id = $1', [editionId, teams.length]);
  const seed = BigInt(e.draw_seed);
  if (e.format === 'league') {
    const rounds = doubleRoundRobin(shuffle(teams, seed));
    return {
      format: 'league', rounds: rounds.length,
      games: rounds.flatMap((g, r) => g.map(({ home, away }, i) => ({ round: r + 1, slot: i + 1, attempt: 1 as const, homeTeamId: home, awayTeamId: away }))),
    };
  }
  return { format: 'cup', rounds: cupRounds(teams.length), games: await openRound(tx, editionId, 1, cupFirstRound(teams, seed)) };
}

async function openRound(tx: Tx, editionId: string, round: number, pairs: { home: string; away: string | null }[]): Promise<Game[]> {
  const games: Game[] = [];
  for (const [i, { home, away }] of pairs.entries()) {
    await tx.query('INSERT INTO competitions.tie VALUES ($1,$2,$3,$4,$5,$6,$7)', [editionId, round, i + 1, home, away, away === null ? home : null, away === null ? 'bye' : null]);
    if (away !== null) games.push({ round, slot: i + 1, attempt: 1, homeTeamId: home, awayTeamId: away });
  }
  return games;
}

/**
 * Registra um resultado e avança a edição: encerra a liga completa, decide o confronto, abre a fase seguinte.
 * Devolve os jogos novos que o calendário precisa marcar. Repetir o mesmo jogo não tem efeito.
 */
export async function recordResult(tx: Tx, r: GameResult): Promise<Game[]> {
  const e = await edition(tx, r.editionId, true);
  // Jogo posto à mão numa edição não sorteada ou já encerrada: não conta, e não pode travar a fila de eventos.
  if (e.entrants === null || e.state === 'finished') return [];
  const old = await tx.query('SELECT 1 FROM competitions.result WHERE (edition_id, round, slot, attempt) = ($1,$2,$3,$4)', [r.editionId, r.round, r.slot, r.attempt]);
  if (old.rowCount) return [];
  if (e.state === 'scheduled') await tx.query(`UPDATE competitions.edition SET state = 'running' WHERE id = $1`, [e.id]);
  await tx.query('INSERT INTO competitions.result VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [r.editionId, r.round, r.slot, r.attempt, r.homeTeamId, r.awayTeamId, r.homeScore, r.awayScore]);
  if (e.format === 'cup') return advanceCup(tx, e, r);
  await closeEdition(tx, e.id);
  return [];
}

async function advanceCup(tx: Tx, e: EditionRow, r: GameResult): Promise<Game[]> {
  const seed = BigInt(e.draw_seed!);
  const level = r.homeScore === r.awayScore;
  // O motor ainda não tem prorrogação nem pênaltis: empate leva a um jogo de desempate com mando invertido.
  if (level && r.attempt === 1) return [{ round: r.round, slot: r.slot, attempt: 2, homeTeamId: r.awayTeamId, awayTeamId: r.homeTeamId }];
  // Novo empate: sorteio com a semente da edição, e o banco registra que foi sorteio.
  const winner = level ? coinToss(r.homeTeamId, r.awayTeamId, seed, r.round, r.slot) : r.homeScore > r.awayScore ? r.homeTeamId : r.awayTeamId;
  await tx.query('UPDATE competitions.tie SET winner_team_id = $4, decided_by = $5 WHERE (edition_id, round, slot) = ($1,$2,$3)',
    [e.id, r.round, r.slot, winner, level ? 'lot' : r.attempt === 2 ? 'replay' : 'match']);
  const winners = (await tx.query<{ w: string | null }>('SELECT winner_team_id w FROM competitions.tie WHERE edition_id = $1 AND round = $2 ORDER BY slot', [e.id, r.round])).rows.map((x) => x.w);
  if (winners.includes(null)) return [];
  if (winners.length === 1) { await finish(tx, e, winners[0]!); return []; }
  const pairs = Array.from({ length: winners.length / 2 }, (_, i) => cupPair(winners[2 * i]!, winners[2 * i + 1]!, seed, r.round + 1, i + 1));
  return openRound(tx, e.id, r.round + 1, pairs);
}

async function finish(tx: Tx, e: EditionRow, champion: string): Promise<void> {
  await tx.query(`UPDATE competitions.edition SET state = 'finished', champion_team_id = $2 WHERE id = $1`, [e.id, champion]);
  await publish(tx, {
    type: 'competitions.title_won', version: 1, source: 'competitions', universeId: e.universe_id, dedupeKey: `title-won:${e.id}`,
    data: { editionId: e.id, competitionId: e.competition_id, season: e.season, teamId: champion, clubId: await clubOf(tx, champion) },
  });
}

const clubOf = async (tx: Tx, teamId: string): Promise<string> => (await tx.query<{ c: string }>('SELECT club_id c FROM clubs.team WHERE id = $1', [teamId])).rows[0]!.c;

/** Classificação de uma liga, só com jogos concluídos que têm placar. */
export async function standings(tx: Tx, editionId: string): Promise<Standing[]> {
  const e = await edition(tx, editionId);
  if (e.table_rule_id === null || e.draw_seed === null) throw new AppError('invalid_request', ['editionId']);
  const rule = (await tx.query<TableRule>('SELECT points_win "pointsWin", points_draw "pointsDraw", tiebreakers FROM competitions.table_rule WHERE id = $1', [e.table_rule_id])).rows[0]!;
  const scores = (await tx.query<Score>(`SELECT home_team_id "homeTeamId", away_team_id "awayTeamId", home_score "homeScore", away_score "awayScore"
    FROM competitions.result WHERE edition_id = $1 ORDER BY round, slot, attempt`, [editionId])).rows;
  return rank(await entries(tx, editionId), scores, rule, BigInt(e.draw_seed));
}

export interface Tie { round: number; slot: number; homeTeamId: string; awayTeamId: string | null; winnerTeamId: string | null; decidedBy: 'bye' | 'match' | 'replay' | 'lot' | null }
/** Chave da copa até a fase já sorteada. */
export const bracket = async (tx: Tx, editionId: string): Promise<Tie[]> => (await tx.query<Tie>(
  `SELECT round, slot, home_team_id "homeTeamId", away_team_id "awayTeamId", winner_team_id "winnerTeamId", decided_by "decidedBy"
   FROM competitions.tie WHERE edition_id = $1 ORDER BY round, slot`, [editionId])).rows;

/**
 * Encerra a liga quando todos os jogos têm resultado: campeão, acesso e queda. Falta jogo: closed false.
 * Copa encerra sozinha na final. Repetir não tem efeito.
 */
export async function closeEdition(tx: Tx, editionId: string): Promise<{ closed: boolean; championTeamId: string | null }> {
  const e = await edition(tx, editionId, true);
  if (e.state === 'finished') return { closed: true, championTeamId: e.champion_team_id };
  const played = (await tx.query<{ n: number }>('SELECT count(*)::int n FROM competitions.result WHERE edition_id = $1', [editionId])).rows[0]!.n;
  if (e.format === 'cup' || e.entrants === null || played !== e.entrants * (e.entrants - 1)) return { closed: false, championTeamId: null };

  const table = await standings(tx, editionId);
  const slots = (await tx.query<{ p: number; r: number }>('SELECT promotion_slots p, relegation_slots r FROM competitions.table_rule WHERE id = $1', [e.table_rule_id])).rows[0]!;
  const { above, below } = await neighbours(tx, e);
  for (const s of table) {
    // Sem divisão vizinha nesta temporada, a vaga não existe: ninguém sobe da primeira nem desce da última.
    const to = above && s.position <= slots.p ? above : below && s.position > table.length - slots.r ? below : null;
    const outcome = to ? (to === above ? 'promoted' : 'relegated') : null;
    await tx.query('INSERT INTO competitions.final_standing VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
      [editionId, s.position, s.teamId, s.played, s.won, s.drawn, s.lost, s.goalsFor, s.goalsAgainst, s.points, s.byLot, outcome]);
    if (to) await publish(tx, {
      type: `competitions.club_${outcome!}`, version: 1, source: 'competitions', universeId: e.universe_id, dedupeKey: `${outcome!}:${editionId}:${s.teamId}`,
      data: {
        editionId, season: e.season, teamId: s.teamId, clubId: await clubOf(tx, s.teamId),
        fromCompetitionId: e.competition_id, toCompetitionId: to.competition_id, fromTier: e.tier, toTier: to.tier,
      },
    });
  }
  await finish(tx, e, table[0]!.teamId);
  return { closed: true, championTeamId: table[0]!.teamId };
}

export interface NextSeason {
  universeId: string; countryId: string; category: string; season: string; nextSeason: string; drawSeed: bigint;
  /**
   * Equipes de cada divisão, quando a categoria acompanha a divisão de outra (a base acompanha o profissional).
   * Substitui acesso e queda. Divisão ausente, ou com outro número de equipes, segue a própria classificação.
   */
  follow?: ReadonlyMap<number, readonly string[]>;
}

/**
 * Edições da temporada seguinte de um país e categoria: ligas com acesso e queda aplicados, copas com os mesmos
 * inscritos reordenados pela classificação das ligas. Exige as ligas encerradas; copa atrasada não segura o ano seguinte, porque
 * os inscritos não dependem dela, e copa nunca sorteada não se repete. Repetir devolve as mesmas.
 * Ligas vêm primeiro, da divisão principal para baixo.
 */
export async function createNextSeason(tx: Tx, n: NextSeason): Promise<{ editionId: string; created: boolean }[]> {
  if (n.season === n.nextSeason) throw new AppError('invalid_request', ['nextSeason']);
  await lockCalendar(tx, n.universeId);
  const { rows: past } = await tx.query<EditionRow>(
    `SELECT e.*, c.country_id, c.tier, c.format FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id
     WHERE c.universe_id = $1 AND c.country_id = $2 AND c.category = $3 AND e.season = $4 ORDER BY c.format DESC, c.tier NULLS LAST, c.id`,
    [n.universeId, n.countryId, n.category, n.season]);
  if (!past.length) throw new AppError('invalid_request', ['season']);
  if (past.some((e) => e.format === 'league' && e.state !== 'finished')) throw new AppError('conflict', ['season']);

  const tables = new Map<string, { team_id: string; outcome: string | null }[]>();
  for (const e of past) if (e.format === 'league')
    tables.set(e.id, (await tx.query<{ team_id: string; outcome: string | null }>('SELECT team_id, outcome FROM competitions.final_standing WHERE edition_id = $1 ORDER BY position', [e.id])).rows);
  const moved = (tier: number, outcome: string): string[] => {
    const e = past.find((x) => x.format === 'league' && x.tier === tier);
    return e ? tables.get(e.id)!.filter((s) => s.outcome === outcome).map((s) => s.team_id) : [];
  };
  const strength = new Map(past.flatMap((e) => (e.tier === null ? [] : tables.get(e.id) ?? [])).map((s, i) => [s.team_id, i]));

  const out: { editionId: string; created: boolean }[] = [];
  for (const [i, e] of past.entries()) {
    if (e.format === 'cup' && e.entrants === null) continue;
    let teamIds: string[];
    if (e.format === 'league') {
      const stay = tables.get(e.id)!.filter((s) => s.outcome === null).map((s) => s.team_id);
      const members = e.tier === null ? undefined : n.follow?.get(e.tier);
      if (members?.length === e.entrants) {
        // Quem fica mantém a ordem da classificação; quem chega entra no fim da fila de cabeças de chave.
        const old = tables.get(e.id)!.map((s) => s.team_id);
        teamIds = [...old.filter((t) => members.includes(t)), ...members.filter((t) => !old.includes(t))];
      } else teamIds = e.tier === null ? stay : [...moved(e.tier - 1, 'relegated'), ...stay, ...moved(e.tier + 1, 'promoted')];
    } else {
      // sort é estável: sem divisão nacional, vale a ordem da edição anterior, no fim da fila.
      const rankOf = (id: string): number => strength.get(id) ?? strength.size;
      teamIds = (await entries(tx, e.id)).map((x) => x.teamId).sort((a, b) => rankOf(a) - rankOf(b));
    }
    if (teamIds.length !== e.entrants) throw new Error(`edition ${e.id}: ${teamIds.length} teams for ${e.entrants} places`);
    out.push(await createEdition(tx, {
      competitionId: e.competition_id, season: n.nextSeason, ruleSetId: e.rule_set_id, ...(e.table_rule_id === null ? {} : { tableRuleId: e.table_rule_id }),
      drawSeed: hash64(n.drawSeed, i) >> 1n, teamIds, // 63 bits: cabe no bigint do banco
    }));
  }
  return out;
}
