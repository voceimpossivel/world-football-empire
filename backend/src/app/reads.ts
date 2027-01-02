import { listedReasonOf } from '../modules/transfers/contract.ts';
import { inTx, type Db, type Tx } from '../platform/db.ts';
import { marketValueOf } from './transfers.ts';
import type { Position } from './universe/generate.ts';
import { AppError, type ErrorCode } from '../platform/errors.ts';
import { administered, managerOf, permissionsOf, seesUniverse, waitsUntil, worldsOf } from '../modules/permissions/contract.ts';
import { lentBy } from '../modules/transfers/contract.ts';
import { clubCards, clubDetail, clubHeads, clubProfile, clubsNamed, clubsPerCountry, reputationHistory, teamHead, teamLabels, type ClubHead } from '../modules/clubs/contract.ts';
import { candidates } from './world/lineup.ts';
import { registrationIssues } from './world/registration.ts';
import { moraleOn } from './world/morale.ts';
import { watchView } from './watch.ts';
import { conditionsOf, estimatesBy, playedBetween, rating, seenPotential, squadOn, teamOn } from '../modules/academy/contract.ts';
import { cardsOn } from '../modules/discipline/contract.ts';
import { injuriesOn, injuryHistory } from '../modules/medical/contract.ts';
import { careerOf } from './universe/real-career.ts';
import { formationSpells } from './world/rights.ts';
import { owedOnSale } from '../modules/transfers/rights.ts';
import { estimatedFields, estimatedMatches } from './universe/real.ts';
import { attributeHistory, playerCard, playersOn } from '../modules/players/contract.ts';
import { contractsOn, employersOn } from '../modules/contracts/contract.ts';
import { clubFixtures, cupCalendar, type FixturePage } from '../modules/calendar/contract.ts';
import { attendanceOf, gateOfMatch, lastMatchesOf, matchesOfFixtures, matchView, NO_GAMES, scorelessByEdition, seasonsOfPlayer, teamTotals } from '../modules/matches/contract.ts';
import { stagedProgress, bracket, currentEntries, clubsInTier, divisionsOf, editionHeads, pastEditions, seasonsOf, tableOf, tableZones, zonesOf, type EditionHead, type Standing, type TableRow } from '../modules/competitions/contract.ts';
import { coachesOf, idolsOf } from '../modules/staff/contract.ts';
import { officialUniverses, paceOf, universesNamed } from '../modules/world/contract.ts';
import { getProfile, handlesOf } from '../modules/identity/contract.ts';
import { LOCALES, newsOf, render, type Locale } from '../modules/press/contract.ts';
import { balances, transactions } from '../modules/finance/contract.ts';
import { venuesOf } from '../modules/infrastructure/contract.ts';
import { clubPresence } from '../modules/multiplayer/contract.ts';
import { clubHealth } from './club-health.ts';
import { seasonSummaryOf } from './world/season-summary.ts';
import { cupExitOf } from './world/cup-exit.ts';

/** Leituras da interface de gestão. Um instante único do banco: saldo e extrato, elenco e dia nunca discordam na mesma resposta. */
export const snapshot = <T>(db: Db, work: (tx: Tx) => Promise<T>): Promise<T> => inTx(db, async (tx) => {
  await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  return work(tx);
}, true);

/** Universo particular não é de quem passa: a resposta é a mesma de algo que não existe. */
export async function mustSee(db: Db | Tx, userId: string, universeId: string, missing: ErrorCode): Promise<void> {
  if (!(await seesUniverse(db, userId, universeId))) throw new AppError(missing);
}
async function requireClub(db: Db | Tx, userId: string, clubId: string): Promise<ClubHead> {
  const c = (await clubHeads(db, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(db, userId, c.universeId, 'club_not_found');
  return c;
}

export const myClubs = (db: Db, userId: string) => snapshot(db, async (tx) => {
  const mine = await administered(tx, userId);
  const heads = new Map((await clubHeads(tx, mine.map((m) => m.clubId))).map((c) => [c.id, c]));
  // Nome do mundo e quantas pessoas têm clube nele: sai do banco, sem precisar do mundo carregado.
  const worlds = new Map((await tx.query<{ id: string; name: string; people: number }>(
    `SELECT u.id::text id, u.name, (SELECT count(DISTINCT r.user_id)::int FROM permissions.club_role r JOIN clubs.club k ON k.id = r.club_id WHERE k.universe_id = u.id) people
     FROM world.universe u WHERE u.id::text = ANY($1::text[])`, [[...new Set([...heads.values()].map((h) => h.universeId))]])).rows.map((w) => [w.id, w]));
  return { clubs: mine.map(({ clubId, ...access }) => { const h = heads.get(clubId)!, w = worlds.get(h.universeId)!; return { ...h, ...access, worldName: w.name, people: w.people }; }) };
});

export async function club(db: Db, userId: string, clubId: string) {
  return snapshot(db, async (tx) => {
    await requireClub(tx, userId, clubId);
    const c = (await clubDetail(tx, clubId))!, coach = (await coachesOf(tx, [clubId])).get(clubId);
    // No clube de uma pessoa o treinador é ela: o da inteligência artificial (real ou inventado) não aparece enquanto ela estiver lá.
    const by = await managerOf(tx, clubId), manager = by ? (await handlesOf(tx, [by])).get(by)! : null;
    return { ...c, manager, coach: coach && !manager ? { name: coach.name, style: coach.style } : null, pace: (await paceOf(tx, [c.universeId])).get(c.universeId) ?? null, claimFrom: await waitsUntil(tx, userId, clubId) };
  });
}

export const clubAbout = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  await requireClub(tx, userId, clubId);
  return { ...(await clubProfile(tx, clubId))!, idols: await idolsOf(tx, clubId) };
});

export const squad = (db: Db, userId: string, teamId: string) => snapshot(db, async (tx) => {
  const team = await teamHead(tx, teamId);
  if (!team) throw new AppError('team_not_found');
  await mustSee(tx, userId, team.universeId, 'team_not_found');
  const can = await permissionsOf(tx, userId, team.clubId);
  if (!can.includes('squad.view')) throw new AppError('forbidden');
  const ids = await squadOn(tx, teamId, team.currentDay);
  const deals = new Map((await contractsOn(tx, team.clubId, ids, team.currentDay)).map((c) => [c.playerId, c]));
  const wages = can.includes('contracts.view'), condition = await conditionsOf(tx, ids), injuries = await injuriesOn(tx, ids, team.currentDay), cards = await cardsOn(tx, ids), registration = await registrationIssues(tx, teamId, team.currentDay);
  const fit = await candidates(tx, [teamId], team.currentDay), morale = await moraleOn(tx, fit, team.currentDay), available = new Set(fit.get(teamId)!.map((c) => c.playerId));
  const players = (await playersOn(tx, ids, team.currentDay)).map((p) => {
    const d = deals.get(p.id);
    return { ...p, condition: condition.get(p.id) ?? null, morale: available.has(p.id) ? morale.of(teamId, p.id) : null, injury: injuries.get(p.id) ?? null, cards: cards.get(p.id) ?? [], unregistered: registration.get(p.id) ?? [], contract: d ? { endsOn: d.endsOn, wageCentsMonth: wages ? d.wageCentsMonth : null } : null };
  });
  return { teamId: team.id, clubId: team.clubId, category: team.category, currentDay: team.currentDay, players };
});

export const fixtures = (db: Db, userId: string, clubId: string, page: FixturePage) => snapshot(db, async (tx) => {
  await requireClub(tx, userId, clubId);
  if (page.teamId && (await teamHead(tx, page.teamId))?.clubId !== clubId) throw new AppError('team_not_found');
  const rows = await clubFixtures(tx, clubId, { ...page, limit: page.limit + 1 }); // um a mais só para saber se há próxima página
  const list = rows.slice(0, page.limit), last = list.at(-1);
  const played = new Map((await matchesOfFixtures(tx, list.map((f) => f.id))).map(({ fixtureId, ...m }) => [fixtureId, m]));
  return { fixtures: list.map((f) => ({ ...f, match: played.get(f.id) ?? null })), nextCursor: rows.length > list.length ? `${last!.day}_${last!.id}` : null };
});

export const finance = (db: Db, userId: string, clubId: string, before: string | undefined, limit: number) => snapshot(db, async (tx) => {
  const head = await requireClub(tx, userId, clubId);
  if (!(await permissionsOf(tx, userId, clubId)).includes('finance.view')) throw new AppError('forbidden');
  const rows = await transactions(tx, clubId, before, limit + 1);
  const list = rows.slice(0, limit);
  return { health: await clubHealth(tx, clubId, head.currentDay), accounts: await balances(tx, clubId), transactions: list, nextCursor: rows.length > list.length ? list.at(-1)!.id : null };
});

export async function presence(db: Db, userId: string, clubId: string) {
  await requireClub(db, userId, clubId);
  return { members: await clubPresence(db, userId, clubId) };
}

export const match = (db: Db, userId: string, matchId: string) => snapshot(db, async (tx) => {
  const m = await matchView(tx, matchId, userId), at = (await venuesOf(tx, [m.fixtureId])).get(m.fixtureId);
  // O borderô é público, como na vida real: renda e público para quem abre a página; aluguel e média do estádio só para quem cuida das finanças.
  const may = await permissionsOf(tx, userId, m.home.clubId), full = may.includes('finance.view') || may.includes('stadium.manage'), books = await gateOfMatch(tx, matchId);
  const gate = books ? (full ? books : { ...books, rentCents: null, usualSpectators: null, usualRevenueCents: null }) : null;
  return { ...m, venue: at ? { ...at.stadium, reason: at.reason, weather: at.weather } : null, attendance: await attendanceOf(tx, matchId), gate };
});

/** Os oficiais e os mundos de que a pessoa faz parte. */
export const universes = (db: Db, userId?: string) => snapshot(db, async (tx) => {
  const mine = new Map((userId ? await worldsOf(tx, userId) : []).map((w) => [w.universeId, w.mode]));
  const list = [...await universesNamed(tx, [...mine.keys()]), ...await officialUniverses(tx)], paces = await paceOf(tx, list.map((u) => u.id));
  const clubs = await clubsPerCountry(tx, list.map((u) => u.id));
  return { universes: list.map((u) => ({ ...u, countries: u.countries.map((c) => ({ ...c, clubs: clubs.get(c.id) ?? 0 })), access: mine.get(u.id) ?? ('official' as const), pace: paces.get(u.id) ?? null })) };
});

export const universeClubs = (db: Db, userId: string, universeId: string, page: { country?: string | undefined; tier?: number | undefined; cursor?: string | undefined; limit: number }) => snapshot(db, async (tx) => {
  await mustSee(tx, userId, universeId, 'universe_not_found');
  const ids = page.tier === undefined ? undefined : await clubsInTier(tx, universeId, page.tier);
  const rows = await clubCards(tx, universeId, { country: page.country, ids, after: page.cursor, limit: page.limit + 1 });
  const list = rows.slice(0, page.limit), divisions = await divisionsOf(tx, list.map((c) => c.id));
  return { clubs: list.map((c) => ({ ...c, division: divisions.get(c.id) ?? null })), nextCursor: rows.length > list.length ? list.at(-1)!.id : null };
});

const publicEdition = ({ ranked: _, universeId: __, ...e }: EditionHead) => e;

/** Situação da equipe na copa pelo último confronto dela. */
async function cupRun(tx: Tx, e: EditionHead, teamId: string) {
  const { id: editionId, championTeamId: champion } = e;
  const last = (await bracket(tx, editionId)).filter((x) => x.homeTeamId === teamId || x.awayTeamId === teamId).at(-1);
  if (!last) return null;
  const status = champion === teamId ? 'champion' as const : last.winnerTeamId === null || last.winnerTeamId === teamId ? 'alive' as const : 'eliminated' as const;
  const stage = e.competition.format === 'staged' ? (await stagedProgress(tx, editionId)).stages.find((x) => x.kind === 'knockout' && x.firstRound === last.round)?.key ?? null : null;
  return { round: last.round, stage, rounds: (await cupCalendar(tx, editionId)).rounds, status };
}

async function exitLabel(tx: Tx, e: EditionHead, teamId: string) {
  const exit = await cupExitOf(tx, { id: e.id, format: e.competition.format, championTeamId: e.championTeamId, finished: e.state === 'finished' }, teamId);
  if (!exit) return null;
  const { byTeamId, ...where } = exit;
  return { ...where, by: byTeamId === null ? null : (await teamLabels(tx, [byTeamId])).get(byTeamId)! };
}

/** A tabela do último grupo que a equipe disputa ou disputou num torneio em fases. Sem jogos, ninguém tem posição. */
async function groupOf(tx: Tx, editionId: string, teamId: string): Promise<TableRow[]> {
  const group = (await stagedProgress(tx, editionId)).stages.flatMap((s) => s.groups).filter((g) => g.some((r) => r.teamId === teamId)).at(-1) ?? [];
  return group.some((r) => r.played > 0) ? group : group.map((r) => ({ ...r, position: null }));
}

/** Sem temporada, a mais recente de cada equipe. */
export const clubCompetitions = (db: Db, userId: string, clubId: string, season?: string) => snapshot(db, async (tx) => {
  await requireClub(tx, userId, clubId);
  const mine = await currentEntries(tx, clubId, season ?? null), ids = [...new Set(mine.map((m) => m.editionId))];
  const editions = new Map((await editionHeads(tx, ids)).map((e) => [e.id, e])), scoreless = await scorelessByEdition(tx, ids);
  const champions = await teamLabels(tx, [...editions.values()].flatMap((e) => e.championTeamId ?? []));
  const competitions = [];
  for (const { teamId, category, editionId } of mine) {
    const e = editions.get(editionId)!, league = e.competition.format === 'league';
    const table = league ? await tableOf(tx, e) : e.competition.format === 'staged' ? await groupOf(tx, editionId, teamId) : [], row = table.find((r) => r.teamId === teamId) ?? null;
    competitions.push({
      teamId, category, edition: publicEdition(e), champion: e.championTeamId === null ? null : champions.get(e.championTeamId)!, matchesWithoutScore: scoreless.get(editionId) ?? 0,
      league: row && { position: row.position, played: row.played, points: row.points },
      cup: league ? null : await cupRun(tx, e, teamId),
      eliminated: await exitLabel(tx, e, teamId),
    });
  }
  return { seasons: await seasonsOf(tx, clubId), competitions };
});

const shown = (hundredths: number): number => Math.floor((hundredths + 50) / 100); // como o banco mostra a reputação do clube
/**
 * O que o clube já fez, só com o que está gravado: edições encerradas e a reputação levada de um ano ao outro. A origem de cada parte da
 * reputação inclui o aperto financeiro, que é segredo do clube: só quem vê as finanças a recebe.
 */
export const clubHistory = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  await requireClub(tx, userId, clubId);
  const past = await pastEditions(tx, clubId), changes = new Map((await reputationHistory(tx, clubId)).map((r) => [String(r.season), r]));
  const inside = (await permissionsOf(tx, userId, clubId)).includes('finance.view'), first = past.filter((p) => p.category.endsWith('_first'));
  // A fase em que cada campanha de copa parou, pelo nome: o número da rodada não diz nada a quem joga.
  const stages = new Map<string, string | null>();
  for (const p of past) {
    if (p.lastRound === null || p.position !== null || p.champion) continue;
    stages.set(`${p.editionId}:${p.teamId}`, (await cupExitOf(tx, { id: p.editionId, format: p.format, championTeamId: null, finished: true }, p.teamId))?.stage ?? null);
  }
  return {
    totals: { titles: first.filter((p) => p.champion).length, youthTitles: past.filter((p) => p.champion).length - first.filter((p) => p.champion).length,
      promotions: first.filter((p) => p.outcome === 'promoted').length, relegations: first.filter((p) => p.outcome === 'relegated').length },
    seasons: [...new Set([...past.map((p) => p.season), ...changes.keys()])].sort().reverse().map((season) => {
      const r = changes.get(season), played = past.filter((p) => p.season === season);
      return {
        season, seasonStartsYear: Math.min(Number(season), ...played.map((p) => p.seasonStartsYear)), competitions: played.map(({ season: _, seasonStartsYear: __, teamId, ...p }) => ({ ...p, lastStage: stages.get(`${p.editionId}:${teamId}`) ?? null })),
        reputation: r ? { before: shown(r.before), after: shown(r.after), parts: inside ? { performance: r.performance, titles: r.titles, division: r.division, finance: r.finance, adjustment: r.adjustment } : null } : null,
      };
    }),
  };
});

export const seasonSummary = (db: Db, userId: string, clubId: string, season: string | null) => snapshot(db, async (tx) => {
  const c = await requireClub(tx, userId, clubId), seesMoney = (await permissionsOf(tx, userId, clubId)).includes('finance.view');
  return { currentDay: c.currentDay, ...await seasonSummaryOf(tx, c.universeId, clubId, c.currentDay, season, seesMoney) };
});

/** Como nas tabelas de verdade: quem começa a fase com metade dos pontos vê os trazidos à parte e, no resto, só os jogos dela. */
const phaseOnly = <T extends Omit<Standing, 'teamId' | 'position'>>({ before, ...r }: T, reg: Awaited<ReturnType<typeof stagedProgress>>['regulation'], key: string) => {
  if (!before) return r;
  const stage = reg.stages.find((x) => x.key === key)!, rule = stage.kind === 'groups' ? stage.table : undefined;
  const won = r.won - before.won, drawn = r.drawn - before.drawn;
  return { ...r, played: r.played - before.played, won, drawn, lost: r.lost - before.lost, goalsFor: r.goalsFor - before.goalsFor, goalsAgainst: r.goalsAgainst - before.goalsAgainst,
    brought: r.points - (rule!.pointsWin * won + rule!.pointsDraw * drawn) };
};

const carriedBy = (reg: Awaited<ReturnType<typeof stagedProgress>>['regulation'], key: string): 'all' | 'half' | 'half_among' | null => {
  const s = reg.stages.find((x) => x.key === key), carry = s?.kind === 'groups' ? s.carry : undefined;
  return !carry ? null : !carry.half ? 'all' : carry.among ? 'half_among' : 'half';
};

export const editionStandings = (db: Db, userId: string, editionId: string) => snapshot(db, async (tx) => {
  const e = (await editionHeads(tx, [editionId]))[0];
  if (!e) throw new AppError('edition_not_found');
  await mustSee(tx, userId, e.universeId, 'edition_not_found');
  const league = e.competition.format === 'league';
  const rows: TableRow[] = league ? await tableOf(tx, e) : [], ties = league ? [] : await bracket(tx, editionId);
  const cup = league ? null : await cupCalendar(tx, editionId), staged = e.competition.format === 'staged' ? await stagedProgress(tx, editionId) : null;
  const played = new Map((await matchesOfFixtures(tx, (cup?.games ?? []).map((g) => g.fixtureId))).map(({ fixtureId, ...m }) => [fixtureId, m]));
  const names = await teamLabels(tx, [...rows.map((r) => r.teamId), ...(staged?.annual ?? []).map((r) => r.teamId), ...(staged?.stages ?? []).flatMap((x) => x.groups.flat().map((r) => r.teamId)), ...ties.flatMap((x) => (x.awayTeamId === null ? [x.homeTeamId] : [x.homeTeamId, x.awayTeamId]))]);
  const team = (id: string) => names.get(id)!;
  const table = rows.map(({ teamId, ...r }) => ({ ...r, team: team(teamId) }));
  const zones = staged && zonesOf(staged.regulation);
  // Antes do primeiro jogo ninguém tem posição.
  const placed = (g: Standing[]) => g.map(({ teamId, ...r }) => ({ ...r, position: g.some((y) => y.played > 0) ? r.position : null, team: team(teamId) }));
  // Sem classificação, ordem alfabética: nenhuma ordem insinua vantagem.
  if (table[0]?.position === null) table.sort((a, b) => (a.team.name < b.team.name ? -1 : 1));
  return {
    edition: publicEdition(e), matchesWithoutScore: (await scorelessByEdition(tx, [editionId])).get(editionId) ?? 0, table: league ? table : null, zones: league ? await tableZones(tx, editionId) : null,
    stages: staged && staged.stages.map(({ ties: _, groups, ...x }) => ({ ...x, groups: groups.map((g) => placed(g).map((r) => phaseOnly(r, staged.regulation, x.key))), zones: zones!.stages[x.key] ?? [], carried: carriedBy(staged.regulation, x.key) })),
    annual: staged?.annual ? { table: placed(staged.annual), zones: zones!.annual } : null,
    waitingFor: staged?.waiting ?? null,
    rounds: cup?.rounds ?? null,
    bracket: league ? null : ties.map((x) => ({ round: x.round, slot: x.slot, home: team(x.homeTeamId), away: x.awayTeamId === null ? null : team(x.awayTeamId), winnerTeamId: x.winnerTeamId, decidedBy: x.decidedBy,
      games: cup!.games.filter((g) => g.round === x.round && g.slot === x.slot).map(({ fixtureId, day, homeTeamId }) => ({ fixtureId, day, homeTeamId, match: played.get(fixtureId) ?? null })),
    })),
  };
});

import { levelBand } from '../modules/academy/watch.ts';
/** Ritmo e auge provável, só com o que o clube vê: o nível atual (se for dele) contra a idade, e a faixa observada. Auge: faixa da posição, da curva medida. */
/** Faixa pública de potencial (não é o teto de ninguém): o dono usa para ver o ritmo dos seus garotos sem observação. */
export const PRIOR_BAND = { low: 37, high: 67 } as const;

export function growthView(card: { age: number; position: string }, level: number | null, watch: { low: number | null; high: number | null } | null): { pace: 'prodigy' | 'normal' | 'late' | 'unknown'; paceSpread: number | null; peakFrom: number; peakTo: number } {
  const gk = card.position === 'GK', peakFrom = gk ? 29 : 28, peakTo = gk ? 31 : 30;
  if (level === null || watch === null || watch.low === null || watch.high === null) return { pace: 'unknown', paceSpread: null, peakFrom, peakTo };
  const mid = (watch.low + watch.high) / 2, progress = Math.min(1, Math.max(0, (card.age - 16) / 13)), expected = 35 + (mid - 35) * progress;
  const gap = level - expected, pace = gap >= 5 ? 'prodigy' : gap <= -5 ? 'late' : 'normal';
  return { pace, paceSpread: Math.round((watch.high - watch.low) / 2), peakFrom, peakTo };
}

/** A observação do clube de quem pergunta: o que tem o atleta, se for um deles, ou o primeiro desse mundo. */
async function watchOf(tx: Tx, card: { universeId: string; currentDay: string; name: string; birthDate: string; age: number }, mine: readonly { clubId: string; permissions: readonly string[] }[], clubId: string | null, playerId: string) {
  const heads = mine.length ? await clubHeads(tx, mine.map((a) => a.clubId)) : [], here = heads.filter((h) => h.universeId === card.universeId).map((h) => h.id);
  const watcher = clubId !== null && here.includes(clubId) ? clubId : here[0];
  if (!watcher) return null;
  const seed = (await tx.query<{ seed: string }>('SELECT seed::text seed FROM world.universe WHERE id = $1', [card.universeId])).rows[0]!.seed;
  return watchView(tx, { seed, universeId: card.universeId, playerId, name: card.name, birthDate: card.birthDate, age: card.age, clubId, day: card.currentDay }, watcher,
    mine.find((a) => a.clubId === watcher)!.permissions.includes('academy.scout'));
}

/** Perfil público, mais o que o clube de quem pergunta sabe: atributos e lesões só do próprio atleta, estimativas só as próprias. */
export const player = (db: Db, userId: string, playerId: string) => snapshot(db, async (tx) => {
  const card = await playerCard(tx, playerId);
  if (!card) throw new AppError('player_not_found');
  await mustSee(tx, userId, card.universeId, 'player_not_found');
  const { real, ...open } = card, { currentDay } = card, current = await teamOn(tx, playerId, currentDay);
  const clubId = (await employersOn(tx, [playerId], currentDay)).get(playerId) ?? current?.clubId;
  const c = clubId ? (await clubHeads(tx, [clubId]))[0]! : null;
  const mine = (await administered(tx, userId)).filter((a) => a.permissions.includes('squad.view')), viewer = mine.map((a) => a.clubId);
  // Emprestado, o atleta continua sendo do dono, que acompanha a evolução dele.
  const owner = await lentBy(tx, playerId, currentDay);
  // O garoto da própria base não tem contrato: é do clube que o tem na academia.
  const inOwnAcademy = viewer.length > 0 && (await tx.query(`SELECT 1 FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id WHERE s.player_id = $1 AND t.club_id::text = ANY($2::text[]) AND upper_inf(s.period) AND NOT EXISTS (SELECT 1 FROM contracts.contract c WHERE c.player_id = $1 AND c.period @> $3::date) LIMIT 1`, [playerId, viewer, currentDay])).rowCount! > 0;
  const ours = (clubId !== undefined && viewer.includes(clubId)) || (owner !== null && viewer.includes(owner)) || inOwnAcademy;
  const history = ours ? await attributeHistory(tx, playerId, currentDay, 200) : null, estimates = await estimatesBy(tx, playerId, viewer, currentDay, 24);
  const levelOn = (day: string): number => { const a = history?.find((x) => x.effectiveOn <= day); return a ? rating(a, card.position === 'GK') : 0; };
  const past = real && card.age >= 18 ? careerOf(card.name, card.birthDate) : null;
  const ids = past ? await clubsNamed(tx, card.universeId, past.clubs.filter((x) => x.listed).map((x) => ({ name: x.name, country: x.country! }))) : new Map<string, string>();
  const spells = await formationSpells(tx, playerId, currentDay, clubId);
  const formers = new Map((await clubHeads(tx, [...new Set(spells.map((x) => x.clubId))])).map((x) => [x.id, x.name]));
  // O passe é do dono do contrato (emprestado, quem emprestou); outros clubes podem ter parte da próxima venda.
  const holder = owner ?? clubId, owed = holder ? await owedOnSale(tx, playerId, holder) : [];
  const heads = new Map(holder ? (await clubHeads(tx, [...new Set([holder, ...owed.map((x) => x.creditorClubId)])])).map((x) => [x.id, x.name]) : []);
  const pass = holder ? {
    clubId: holder, name: heads.get(holder)!, pct: 100 - owed.reduce((n, x) => n + (x.baseCents === null ? x.pct : 0), 0),
    others: owed.map((x) => ({ clubId: x.creditorClubId, name: heads.get(x.creditorClubId)!, pct: x.pct, profitOverCents: x.baseCents })),
  } : null;
  const career = past && { ...past, clubs: past.clubs.map(({ listed, ...x }) => ({ ...x, clubId: (listed && ids.get(`${x.country}|${x.name}`)) || null })) };
  const watch = await watchOf(tx, card, mine, clubId ?? null, playerId);
  // Nível atual em faixa para quem observa; o valor exato nunca sai. A posição na faixa vem do id do atleta: igual para todos os observadores.
  const last = watch && watch.low !== null && !ours ? (await attributeHistory(tx, playerId, currentDay, 1))[0] : undefined;
  const spot = (Number(BigInt('0x' + Buffer.from(playerId).toString('hex').slice(0, 12)) % 1000n)) / 1000;
  const observedLevel = last && watch ? levelBand(rating(last, card.position === 'GK'), Math.max(1, Math.floor(watch.daysWatched / watch.periodDays)), spot) : null;
  return {
    ...open, realPlayer: real, career, formation: spells.map((x) => ({ ...x, name: formers.get(x.clubId)! })), pass, estimated: real ? estimatedFields(card.name, card.birthDate) : [],
    careerEstimate: real && card.age >= 18 && !past?.clubs.some((x) => x.matches !== null) ? estimatedMatches(card.name, card.birthDate, card.position) : null,
    club: c && { id: c.id, name: c.name, shortName: c.shortName, colours: c.colours },
    team: current && current.clubId === clubId ? { id: current.teamId, category: current.category } : null,
    season: { year: Number(currentDay.slice(0, 4)), ...(await playedBetween(tx, playerId, `${currentDay.slice(0, 4)}-01-01`, currentDay)) },
    attributeHistory: history,
    marketValueCents: ours && clubId !== undefined ? await marketValueOf(tx, card.universeId, currentDay, owner !== null && viewer.includes(owner) ? owner : clubId, playerId, card.position as Position) : null,
    injuries: ours ? await injuryHistory(tx, playerId, currentDay, 100) : null,
    potentialEstimates: estimates.map((e) => ({ ...e, ...seenPotential(e, levelOn(e.estimatedOn)) })),
    watch: watch && { ...watch, observedLevel },
    listed: clubId ? ((await listedReasonOf(tx, [clubId])).get(clubId)?.has(playerId) ?? false) : false,
    listedWhy: clubId ? ((await listedReasonOf(tx, [clubId])).get(clubId)?.get(playerId) ?? null) : null,
    growth: growthView(card, ours ? levelOn(currentDay) : observedLevel && (observedLevel.low + observedLevel.high) / 2, ours ? (watch && watch.low !== null ? watch : PRIOR_BAND) : watch),
  };
});

/** O que o atleta fez em campo, por temporada e nas últimas partidas. Público, como na vida real. */
export const playerStats = (db: Db, userId: string, playerId: string) => snapshot(db, async (tx) => {
  const card = await playerCard(tx, playerId);
  if (!card) throw new AppError('player_not_found');
  await mustSee(tx, userId, card.universeId, 'player_not_found');
  const seasons = await seasonsOfPlayer(tx, playerId), last = await lastMatchesOf(tx, playerId, 10), lines = seasons.flatMap((s) => s.lines);
  const teams = await teamLabels(tx, [...new Set([...lines.map((l) => l.teamId), ...last.flatMap((m) => [m.teamId, m.opponentTeamId])])]);
  const editions = new Map((await editionHeads(tx, [...new Set([...lines, ...last].flatMap((l) => l.editionId ?? []))])).map((e) => [e.id, { id: e.competition.id, name: e.competition.name, season: e.season }]));
  const competition = (id: string | null) => (id === null ? null : editions.get(id)!);
  return {
    playerId, currentDay: card.currentDay,
    seasons: seasons.map((s) => ({ ...s, lines: s.lines.map(({ year: _y, teamId, clubId: _c, editionId, ...l }) => ({ team: teams.get(teamId)!, competition: competition(editionId), ...l })) })),
    matches: last.map(({ teamId, opponentTeamId, editionId, ...m }) => ({ ...m, team: teams.get(teamId)!, opponent: teams.get(opponentTeamId)!, competition: competition(editionId) })),
  };
});

export const teamStats = (db: Db, userId: string, teamId: string) => snapshot(db, async (tx) => {
  const team = await teamHead(tx, teamId);
  if (!team) throw new AppError('team_not_found');
  await mustSee(tx, userId, team.universeId, 'team_not_found');
  const day = team.currentDay, year = day.slice(0, 4), ids = await squadOn(tx, teamId, day), done = await teamTotals(tx, teamId, ids, `${year}-01-01`, day);
  return { teamId, currentDay: day, year: Number(year), players: (await playersOn(tx, ids, day)).map((p) => ({ playerId: p.id, name: p.name, position: p.position, ...(done.get(p.id) ?? NO_GAMES) })) };
});

export interface NewsFilter { locale?: Locale | undefined; minImportance: number; cursor?: string | undefined; limit: number }
/** Sem idioma no pedido, vale o do perfil; nada aqui depende de quem lê além disso. */
export const news = (db: Db, userId: string, of: { universeId: string } | { clubId: string }, f: NewsFilter) => snapshot(db, async (tx) => {
  if ('clubId' in of) await requireClub(tx, userId, of.clubId);
  else await mustSee(tx, userId, of.universeId, 'universe_not_found');
  const mine = f.locale ?? (await getProfile(tx, userId)).locale, locale = LOCALES.find((l) => l === mine) ?? 'pt-BR';
  const rows = await newsOf(tx, of, { minImportance: f.minImportance, before: f.cursor, limit: f.limit + 1 }), list = rows.slice(0, f.limit);
  return { locale, news: list.map((n) => ({ ...n, ...render(locale, n.code, n.params) })), nextCursor: rows.length > list.length ? list.at(-1)!.id : null };
});
