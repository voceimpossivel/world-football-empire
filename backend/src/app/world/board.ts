import type { Tx } from '../../platform/db.ts';
import { BOARD, confidenceOf, partsOf, endSpell, fallStep, goalFor, judge, relegatedNow, makeOffer, offersOf, openSpell, openSpells, recordReview, reviewsOf, type Goal, type Money, type Spell } from '../../modules/board/contract.ts';
import { stagedProgress, standings } from '../../modules/competitions/contract.ts';
import { lockClubRoles, ownersIn } from '../../modules/permissions/contract.ts';
import { recordNews } from '../../modules/press/contract.ts';
import { release } from '../claims.ts';
import { benches } from './coaches.ts';
import { financialHealth } from './finance.ts';

const daysBetween = (a: string, b: string): number => (Date.parse(b) - Date.parse(a)) / 86_400_000;
const plus = (day: string, n: number): string => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);

export interface Standing {
  competition: string; season: string; goal: Goal; target: number; teams: number;
  /** Nulo antes do primeiro jogo da liga. */
  position: number | null; played: number; confidence: number;
  /** Pontos de cada parte da confiança: a tela explica por que está onde está. */
  parts: { table: number; form: number; money: number };
}

/** Como o clube está hoje diante da meta. Nulo para quem não disputa liga na temporada. */
export async function standingOf(tx: Tx, clubId: string, day: string): Promise<Standing | null> {
  // A divisão da temporada corrente; no calendário que vira no meio do ano, a de league_season mais recente até o ano do dia.
  const league = (await tx.query<{ teamId: string; editionId: string; tier: number; name: string; season: string; staged: boolean }>(
    `SELECT t.id "teamId", d.id "editionId", k.tier, k.name, d.season, d.regulation_id IS NOT NULL staged
     FROM clubs.team t JOIN competitions.entry e ON e.team_id = t.id AND e.league_season IS NOT NULL JOIN competitions.edition d ON d.id = e.edition_id JOIN competitions.competition k ON k.id = d.competition_id
     WHERE t.club_id = $1 AND t.category = 'men_first' AND e.league_season <= $2 ORDER BY e.league_season DESC LIMIT 1`, [clubId, day.slice(0, 4)])).rows[0];
  if (!league) return null;
  const entered = (await tx.query<{ teamId: string; reputation: number }>(
    `SELECT t.id "teamId", c.reputation FROM competitions.entry e JOIN clubs.team t ON t.id = e.team_id JOIN clubs.club c ON c.id = t.club_id WHERE e.edition_id = $1 ORDER BY c.reputation DESC, c.name`, [league.editionId])).rows;
  // Em torneio com grupos, a tabela e a força que contam são as do grupo em que a equipe está.
  const table = league.staged
    ? (await stagedProgress(tx, league.editionId)).stages.flatMap((s) => s.groups).filter((g) => g.some((r) => r.teamId === league.teamId)).at(-1) ?? []
    : await standings(tx, league.editionId);
  const among = table.length > 1 ? new Set(table.map((r) => r.teamId)) : null, field = entered.filter((e) => !among || among.has(e.teamId));
  if (field.length < 2) return null;
  const row = table.find((r) => r.teamId === league.teamId), played = row?.played ?? 0;
  const position = row && played > 0 ? table.indexOf(row) + 1 : null;
  const { goal, target } = goalFor(field.findIndex((e) => e.teamId === league.teamId) + 1, field.length, league.tier);
  const form = (await benches(tx, [league.teamId], plus(day, 1))).get(league.teamId)!.public;
  const health = (await financialHealth(tx, [clubId])).get(clubId);
  const money: Money = health?.recovery ? 'recovery' : health && health.payablesCents > 0n ? 'late' : 'ok';
  const facts = { target, teams: field.length, position, played, points: form.points, games: form.games, money };
  return { competition: league.name, season: league.season, goal, target, teams: field.length, position, played, confidence: confidenceOf(facts), parts: partsOf(facts) };
}

/** Quem está na meta ou acima dela não é cobrado: a cobrança é por estar abaixo do que a diretoria pediu. */
export const onTarget = (s: { position: number | null; target: number }): boolean => s.position !== null && s.position <= s.target;

/** Antes de um turno inteiro, ou de dez jogos nas divisões grandes, ninguém é cobrado. */
export const tooEarly = (played: number, teams: number): boolean => played < Math.min(BOARD.reviewFrom, teams - 1);

/** Quem dirige cada clube de pessoa: abre a passagem de quem ainda não tem e fecha a de quem já não é o dono. */
async function passages(tx: Tx, universeId: string, day: string): Promise<Spell[]> {
  const owners = new Map((await ownersIn(tx, universeId)).map((o) => [o.clubId, o.userId]));
  let open = await openSpells(tx, universeId), changed = false;
  for (const s of open) if (owners.get(s.clubId) !== s.userId) { await endSpell(tx, s.clubId, day, 'left'); changed = true; }
  const has = new Map(open.map((s) => [s.clubId, s.userId]));
  for (const [clubId, userId] of owners) if (has.get(clubId) !== userId) { await openSpell(tx, { universeId, userId, clubId, fromDay: day }); changed = true; }
  if (changed) open = await openSpells(tx, universeId);
  return open;
}

/** Clubes sem pessoa numa faixa de reputação, os do mesmo país primeiro. A ordem entre iguais sai do nome e do dia. */
async function clubsWanting(tx: Tx, clubId: string, day: string, from: number, to: number, n: number): Promise<string[]> {
  return (await tx.query<{ id: string }>(
    `SELECT c.id FROM clubs.club me JOIN clubs.club c ON c.universe_id = me.universe_id AND c.id <> me.id AND c.control = 'ai'
     WHERE me.id = $1 AND c.reputation BETWEEN greatest(1, me.reputation + $3) AND greatest(1, me.reputation + $4)
       AND EXISTS (SELECT 1 FROM clubs.team t JOIN competitions.entry e ON e.team_id = t.id AND e.league_season = $5 WHERE t.club_id = c.id AND t.category = 'men_first')
     ORDER BY c.country_id <> me.country_id, md5(c.name || $2) LIMIT $6`, [clubId, day, from, to, day.slice(0, 4), n])).rows.map((r) => r.id);
}

/**
 * Demissão só se o clube não está na metade de cima da tabela, e se nenhum técnico dele foi demitido no ano. Sem o dado da tabela (antes do primeiro jogo), ninguém cai.
 */
export async function mayBeSacked(tx: Tx, clubId: string, day: string, now: Standing): Promise<boolean> {
  if (now.position === null || now.position <= Math.ceil(now.teams / 2)) return false;
  const again = await tx.query(`SELECT 1 FROM board.spell WHERE club_id = $1 AND ended = 'dismissed' AND to_day >= $2::date LIMIT 1`, [clubId, `${day.slice(0, 4)}-01-01`]);
  return again.rowCount === 0;
}

/** Roda na transação que fecha o dia. A reunião é no último dia do mês, só para clube de pessoa. */
export async function boardDay(tx: Tx, u: { id: string; day: string }): Promise<void> {
  const spells = await passages(tx, u.id, u.day);
  if (!spells.length || !plus(u.day, 1).endsWith('-01')) return;
  const last = new Map((await reviewsOf(tx, spells.map((s) => s.id))).map((r) => [r.spellId, r]));
  for (const s of spells) {
    const now = await standingOf(tx, s.clubId, u.day);
    if (!now) continue;
    const before = last.get(s.id), age = daysBetween(s.fromDay, u.day);
    const decided = relegatedNow(now.goal, now.position, now.target, now.played, now.teams) ? fallStep(before?.verdict ?? 'ok') : judge(before?.verdict ?? 'ok', now.confidence, age < BOARD.honeymoonDays || tooEarly(now.played, now.teams) || onTarget(now));
    // Com a chave desligada, a demissão fica no ultimato: a diretoria cobra, mas ninguém perde o cargo.
    const verdict = decided === 'dismissed' && (!BOARD.dismissals || !(await mayBeSacked(tx, s.clubId, u.day, now))) ? 'ultimatum' : decided;
    await recordReview(tx, { spellId: s.id, day: u.day, goal: now.goal, target: now.target, teams: now.teams, position: now.position, confidence: now.confidence, verdict });
    const offer = async (clubs: string[], reason: 'dismissed' | 'performance') => {
      for (const clubId of clubs) await makeOffer(tx, { universeId: u.id, userId: s.userId, clubId, reason, madeOn: u.day, expiresOn: plus(u.day, 45) });
    };
    if (verdict === 'dismissed') {
      // Quem chama já segura o universo. Um pedido da pessoa em andamento pode travar em cruz; o fechamento do dia é repetido.
      await lockClubRoles(tx, s.clubId, 'change');
      const wanting = await clubsWanting(tx, s.clubId, u.day, -20, -3, 3);
      const club = (await tx.query<{ name: string }>('SELECT name FROM clubs.club WHERE id = $1', [s.clubId])).rows[0]!.name;
      await release(tx, s.userId, s.clubId, 'dismissed');
      await offer(wanting, 'dismissed');
      await recordNews(tx, u.id, u.day, [{ code: 'manager_dismissed', importance: 3, category: 'men_first', clubId: s.clubId, params: { club } }]);
    } else if (['06', '12'].includes(u.day.slice(5, 7)) && age >= BOARD.courtedAfterDays && now.confidence >= BOARD.happy && (before?.confidence ?? 0) >= BOARD.happy
      && !(await offersOf(tx, s.userId)).some((o) => o.universeId === u.id)) {
      await offer(await clubsWanting(tx, s.clubId, u.day, 3, 15, 1), 'performance');
    }
  }
}
