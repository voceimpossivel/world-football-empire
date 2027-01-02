import type { Tx } from '../platform/db.ts';
import { BOARD, coachJudge, coachRoll, type Verdict } from '../modules/board/rules.ts';
import { coachForm } from './coach-form.ts';
import { STYLES } from '../modules/staff/contract.ts';
import { recordNews } from '../modules/press/service.ts';
import { geography } from './universe/generate.ts';
import { namePool } from './universe/names.ts';
import { onTarget, standingOf, tooEarly } from './world/board.ts';

/**
 * Nome e estilo de um treinador novo, inventados pela semente do universo, do clube e do dia. Nunca é nome de pessoa real.
 * Estilo e reputação seguem a mesma conta de appointCoaches: reputação do clube, com um sorteio.
 */
export async function replacementCoach(tx: Tx, universeId: string, seed: string, club: { id: string; name: string; countryId: string; reputation: number }, day: string): Promise<{ name: string; style: string; reputation: number }> {
  const countries = (await tx.query<{ id: string }>('SELECT id FROM world.country WHERE universe_id = $1 ORDER BY id', [universeId])).rows.map((c) => c.id);
  const { root, cultures } = geography(seed), r = root.fork(`coach-replaced/${club.name}/${day}`);
  const n = namePool(r, cultures[countries.indexOf(club.countryId) % cultures.length]!, 1, 1);
  return { name: `${n.given[0]} ${n.family[0]}`, style: r.pick(STYLES), reputation: Math.min(100, Math.max(1, Math.round(club.reputation + 6 * r.gauss()))) };
}

/** Troca o treinador do clube da IA no mesmo registro (o histórico de planos aponta para ele). Volta a ser inventado. */
export async function replaceCoach(tx: Tx, universeId: string, seed: string, club: { id: string; name: string; countryId: string; reputation: number }, day: string): Promise<string> {
  const c = await replacementCoach(tx, universeId, seed, club, day);
  await tx.query(`UPDATE staff.coach SET name = $2, style = $3, reputation = $4, content_origin = 'procedural' WHERE club_id = $1`, [club.id, c.name, c.style, c.reputation]);
  return c.name;
}

/** Fim do mês: a diretoria de cada clube da IA julga com a mesma régua; demissão troca o treinador e sai notícia. */
export async function aiCoachMonth(tx: Tx, u: { id: string; day: string; seed: string }): Promise<void> {
  const next = new Date(`${u.day}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  if (!next.toISOString().slice(0, 10).endsWith('-01')) return;
  const clubs = (await tx.query<{ id: string; name: string; country_id: string; reputation: number }>(
    `SELECT c.id, c.name, c.country_id, c.reputation FROM clubs.club c
     WHERE c.universe_id = $1 AND c.control = 'ai' AND NOT EXISTS (SELECT 1 FROM board.spell s WHERE s.club_id = c.id AND s.to_day IS NULL) ORDER BY c.id`, [u.id])).rows;
  for (const c of clubs) {
    const now = await standingOf(tx, c.id, u.day);
    if (!now) continue;
    const row = (await tx.query<{ verdict: Verdict; hired: string | null }>(`SELECT verdict, hired_on::text hired FROM board.coach_review WHERE club_id = $1`, [c.id])).rows[0];
    const before = row?.verdict ?? 'ok', tenure = row?.hired ? daysBetween(row.hired, u.day) < BOARD.coachTenureDays : false;
    const form = await coachForm(tx, c.id, u.day), distance = now.position === null ? 0 : now.position - now.target;
    const verdict = coachJudge(before, now.confidence, tenure || tooEarly(now.played, now.teams) || onTarget(now), coachRoll(`coach|${u.id}|${c.id}|${u.day}`), distance, form.noWin);
    if (verdict === 'dismissed') {
      await tx.query(`INSERT INTO board.coach_review (club_id, universe_id, day, verdict, hired_on) VALUES ($1, $2, $3, 'ok', $3)
        ON CONFLICT (club_id) DO UPDATE SET day = EXCLUDED.day, verdict = 'ok', hired_on = EXCLUDED.hired_on`, [c.id, u.id, u.day]);
      await replaceCoach(tx, u.id, u.seed, { id: c.id, name: c.name, countryId: c.country_id, reputation: c.reputation }, u.day);
      await recordNews(tx, u.id, u.day, [{ code: 'manager_dismissed', importance: 2, category: 'men_first', clubId: c.id, params: { club: c.name } }]);
    } else {
      await tx.query(`INSERT INTO board.coach_review (club_id, universe_id, day, verdict) VALUES ($1, $2, $3, $4)
        ON CONFLICT (club_id) DO UPDATE SET day = EXCLUDED.day, verdict = EXCLUDED.verdict`, [c.id, u.id, u.day, verdict]);
    }
  }
}

const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
