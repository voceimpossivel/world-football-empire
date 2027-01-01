import type { Db, Tx } from '../platform/db.ts';
import { inShortTx } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { clubHeads } from '../modules/clubs/contract.ts';
import { lockClubRoles, permissionsOf } from '../modules/permissions/contract.ts';
import { lockUniverse } from '../modules/world/contract.ts';
import { postMany } from '../modules/finance/contract.ts';
import { SCANDAL } from '../modules/executives/rules.ts';
import { mustSee, snapshot } from './reads.ts';
import { clubReferenceThousands } from './club-reference.ts';
import { dismissExecutive } from './executives.ts';

/** Reais para centavos. */
const centsOf = (reais: number): bigint => BigInt(Math.round(reais * 100));
const previousMonth = (day: string): string => {
  const [y, m] = day.slice(0, 7).split('-').map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};
const cashOf = async (tx: Tx, clubId: string): Promise<bigint> =>
  BigInt((await tx.query<{ cents: string }>(`SELECT balance_cents::text cents FROM finance.account WHERE club_id = $1 AND code = 'cash'`, [clubId])).rows[0]?.cents ?? '0');
/** Estados em que o caso ainda não é sinal: o desvio continua e as pistas vão aparecendo. */
const QUIET = ['hidden', 'clue', 'rumor'];
const OPEN = [...QUIET, 'signal', 'audit'];

/** Revela o caso: recupera parte, cobra multa e tira o diretor (se ainda estiver no cargo). */
async function reveal(tx: Tx, d: { id: string; clubId: string; execId: string; cents: string; state: string }, day: string, how: 'audit' | 'auto' | 'fire'): Promise<void> {
  const diverted = BigInt(d.cents);
  const recovered = how === 'fire' ? 0n : BigInt(Math.round(Number(diverted) * SCANDAL.recoverShare));
  const fine = BigInt(Math.round(Number(diverted) * SCANDAL.fineTimes * (how === 'audit' ? 0.5 : 1)));
  if (recovered > 0n) await postMany(tx, [{ clubId: d.clubId, worldDay: day, description: 'Devolução de valores desviados', idempotencyKey: `scandal:recovered:${d.id}`,
    entries: [{ account: 'cash', cents: recovered }, { account: 'operations', cents: -recovered }] }]);
  if (fine > 0n) {
    const from: 'cash' | 'payables' = (await cashOf(tx, d.clubId)) >= fine ? 'cash' : 'payables';
    await postMany(tx, [{ clubId: d.clubId, worldDay: day, description: 'Multa da federação', idempotencyKey: `scandal:fine:${d.id}`,
      entries: [{ account: 'operations', cents: fine }, { account: from, cents: -fine }] }]);
  }
  await tx.query(
    `UPDATE executives.scandal SET state = 'revealed', revealed_on = $2, recovered_cents = $3, fine_cents = $4, fans_effect = $5 WHERE id = $1`,
    [d.id, day, recovered, fine, SCANDAL.fansEffect]);
  // Quem auditoria ou o tempo revela demite o diretor sem multa de rescisão (se ainda estiver no cargo).
  const out = await tx.query<{ id: string }>(
    `UPDATE executives.executive SET state = 'dismissed', club_id = NULL WHERE id = $1 AND state = 'active' RETURNING id::text`, [d.execId]);
  if (out.rowCount) await tx.query(
    `INSERT INTO executives.move (universe_id, club_id, executive_id, kind, day, fee) SELECT universe_id, $1, $2, 'dismissed', $3, 0 FROM executives.executive WHERE id = $2`,
    [d.clubId, d.execId, day]);
}

/**
 * Passo mensal (dia 1), depois do pagamento dos dirigentes. Ordem: desvio, pistas e sinal, revelação.
 * O desvio é uma despesa comum de operações: a pessoa vê só as pistas, e o sinal quando o total passa do limite.
 */
export async function scandalMonth(tx: Tx, universeId: string, day: string): Promise<void> {
  if (day.slice(8) !== '01') return;
  const previous = previousMonth(day);

  // 1. Desvio: diretor financeiro ativo e desonesto, só enquanto o caso não é sinal e é dele.
  const thieves = (await tx.query<{ execId: string; clubId: string; caseId: string | null }>(
    `SELECT e.id::text "execId", e.club_id::text "clubId", s.id::text "caseId"
     FROM executives.executive e LEFT JOIN executives.scandal s ON s.club_id = e.club_id AND s.state = ANY($3::text[])
     WHERE e.universe_id = $1 AND e.state = 'active' AND e.role = 'director' AND e.honesty < $2
       AND (s.id IS NULL OR (s.executive_id = e.id AND s.state = ANY($4::text[])))`, [universeId, SCANDAL.honestyBelow, OPEN, QUIET])).rows;
  for (const t of thieves) {
    const ref = await clubReferenceThousands(tx, t.clubId);
    const cents = centsOf(ref * 1000 / 12 * SCANDAL.monthlyShare);
    if (cents <= 0n || (await cashOf(tx, t.clubId)) < cents) continue; // não há o que desviar
    await postMany(tx, [{ clubId: t.clubId, worldDay: day, description: 'Despesa de operações', idempotencyKey: `scandal:diverted:${t.clubId}:${previous}`,
      entries: [{ account: 'operations', cents }, { account: 'cash', cents: -cents }] }]);
    if (t.caseId) await tx.query(`UPDATE executives.scandal SET diverted_cents = diverted_cents + $2 WHERE id = $1`, [t.caseId, cents]);
    else await tx.query(
      `INSERT INTO executives.scandal (universe_id, club_id, executive_id, state, opened_on, diverted_cents) VALUES ($1, $2, $3, 'hidden', $4, $5)`,
      [universeId, t.clubId, t.execId, day, cents]);
  }

  // 2. Pistas e sinal, conforme o total desviado passa de cada limite do ano de referência.
  const quiet = await tx.query<{ id: string; clubId: string; cents: string; state: string }>(
    `SELECT id::text, club_id::text "clubId", diverted_cents::text cents, state FROM executives.scandal WHERE universe_id = $1 AND state = ANY($2::text[])`, [universeId, QUIET]);
  for (const q of quiet.rows) {
    const annual = await clubReferenceThousands(tx, q.clubId) * 1000 * 100;
    const total = Number(q.cents);
    const next = total >= annual * SCANDAL.signShare ? 'signal' : total >= annual * SCANDAL.rumorShare ? 'rumor' : total >= annual * SCANDAL.clueShare ? 'clue' : 'hidden';
    if (next === q.state) continue;
    await tx.query(`UPDATE executives.scandal SET state = $2, signal_on = CASE WHEN $2 = 'signal' THEN $3::date ELSE NULL END WHERE id = $1`, [q.id, next, day]);
  }

  // 3. Revelação: auditoria feita no mês anterior, ou sinal parado por tempo demais.
  const due = await tx.query<{ id: string; clubId: string; execId: string; cents: string; state: string }>(
    `SELECT id::text, club_id::text "clubId", executive_id::text "execId", diverted_cents::text cents, state FROM executives.scandal
     WHERE universe_id = $1 AND ((state = 'audit' AND audit_on < $2::date)
       OR (state = 'signal' AND signal_on <= ($2::date - make_interval(months => $3))))`, [universeId, day, SCANDAL.autoRevealMonths]);
  for (const d of due.rows) await reveal(tx, d, day, d.state === 'audit' ? 'audit' : 'auto');
}

/** Patrocínio cai durante um ano depois da revelação. Fator sobre o patrocínio do ano. */
export async function scandalSponsorFactor(tx: Tx, clubId: string, day: string): Promise<number> {
  const hit = await tx.query(
    `SELECT 1 FROM executives.scandal WHERE club_id = $1 AND state = 'revealed' AND revealed_on > ($2::date - make_interval(months => $3)) LIMIT 1`,
    [clubId, day, SCANDAL.sponsorMonths]);
  return hit.rowCount ? SCANDAL.sponsorFactor : 1;
}

/** Tela de finanças: pistas desde a primeira, o sinal com o diretor, e o que a revelação causou. Sem pista, nada aparece. */
export const scandalOf = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  if (!(await permissionsOf(tx, userId, clubId)).includes('finance.view')) throw new AppError('forbidden');
  const row = (await tx.query<{ id: string; state: string; signalOn: string | null; auditOn: string | null; revealedOn: string | null; cents: string; name: string | null; fans: number | null }>(
    `SELECT s.id::text id, s.state, s.signal_on::text "signalOn", s.audit_on::text "auditOn", s.revealed_on::text "revealedOn", s.diverted_cents::text cents,
       e.name, s.fans_effect fans
     FROM executives.scandal s JOIN executives.executive e ON e.id = s.executive_id
     WHERE s.club_id = $1 AND s.state <> 'hidden' ORDER BY s.id DESC LIMIT 1`, [clubId])).rows[0];
  if (!row) return { clubId, case: null };
  // Pista: só o estado. Boato e sinal mostram o diretor e o total; a revelação mostra as consequências.
  const named = row.state !== 'clue';
  const reference = await clubReferenceThousands(tx, clubId);
  return {
    clubId,
    case: {
      id: row.id, state: row.state as 'clue' | 'rumor' | 'signal' | 'audit' | 'revealed', signalOn: row.signalOn, auditOn: row.auditOn, revealedOn: row.revealedOn,
      director: named ? row.name : null, divertedThousands: named ? Math.round(Number(row.cents) / 100_000) : null,
      auditCostThousands: Math.round(reference * SCANDAL.auditShare), fansEffect: row.state === 'revealed' ? row.fans : null,
    },
  };
});

/** Decisão da pessoa: auditar. Paga a auditoria, para o desvio e revela no mês seguinte. */
export const auditScandal = (db: Db, userId: string, clubId: string) => inShortTx(db, async (tx) => {
  await lockClubRoles(tx, clubId, 'use');
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  if (!(await permissionsOf(tx, userId, clubId)).includes('finance.post')) throw new AppError('forbidden');
  const day = (await lockUniverse(tx, c.universeId)).day;
  const found = (await tx.query<{ id: string }>(`SELECT id::text FROM executives.scandal WHERE club_id = $1 AND state IN ('clue', 'rumor', 'signal') FOR UPDATE`, [clubId])).rows[0];
  if (!found) throw new AppError('invalid_request');
  const cost = centsOf(await clubReferenceThousands(tx, clubId) * 1000 * SCANDAL.auditShare);
  if (cost > 0n && (await cashOf(tx, clubId)) < cost) throw new AppError('invalid_request');
  if (cost > 0n) await postMany(tx, [{ clubId, worldDay: day, description: 'Auditoria independente', idempotencyKey: `scandal:audit:${found.id}`,
    entries: [{ account: 'operations', cents: cost }, { account: 'cash', cents: -cost }] }]);
  await tx.query(`UPDATE executives.scandal SET state = 'audit', audit_on = $2 WHERE id = $1`, [found.id, day]);
  await audit(tx, userId, 'scandal.audit', `club:${clubId}`, { caseId: found.id });
  return { clubId, audited: true };
});

/**
 * Decisão da pessoa: demitir o diretor já, sem prova. Paga a rescisão normal e a multa inteira, e não recupera nada.
 * Para o desvio no ato. O caso vira revelado para a torcida e para a federação.
 */
export const fireScandal = async (db: Db, userId: string, clubId: string) => {
  const found = (await db.query<{ id: string; execId: string }>(
    `SELECT s.id::text id, s.executive_id::text "execId" FROM executives.scandal s WHERE s.club_id = $1 AND s.state IN ('clue', 'rumor', 'signal')`, [clubId])).rows[0];
  if (!found) throw new AppError('invalid_request');
  await dismissExecutive(db, userId, clubId, found.execId); // rescisão normal, com permissão e registro
  return inShortTx(db, async (tx) => {
    const d = (await tx.query<{ id: string; clubId: string; execId: string; cents: string; state: string }>(
      `SELECT id::text, club_id::text "clubId", executive_id::text "execId", diverted_cents::text cents, state FROM executives.scandal WHERE id = $1 FOR UPDATE`, [found.id])).rows[0]!;
    const day = (await tx.query<{ day: string }>(`SELECT current_day::text AS day FROM world.universe WHERE id = (SELECT universe_id FROM clubs.club WHERE id = $1)`, [clubId])).rows[0]!.day;
    await reveal(tx, d, day, 'fire');
    await audit(tx, userId, 'scandal.fire', `club:${clubId}`, { caseId: d.id });
    return { clubId, fired: true };
  });
};
