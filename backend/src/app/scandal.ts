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

/** Reais para centavos. */
const centsOf = (reais: number): bigint => BigInt(Math.round(reais * 100));
const previousMonth = (day: string): string => {
  const [y, m] = day.slice(0, 7).split('-').map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};
const cashOf = async (tx: Tx, clubId: string): Promise<bigint> =>
  BigInt((await tx.query<{ cents: string }>(`SELECT balance_cents::text cents FROM finance.account WHERE club_id = $1 AND code = 'cash'`, [clubId])).rows[0]?.cents ?? '0');

/**
 * Passo mensal (dia 1), depois do pagamento dos dirigentes. Ordem: desvio, sinal, auditoria e revelação.
 * O desvio é uma despesa comum de operações: só a pessoa vê o sinal quando o total passa do limite.
 */
export async function scandalMonth(tx: Tx, universeId: string, day: string): Promise<void> {
  if (day.slice(8) !== '01') return;
  const previous = previousMonth(day);

  // 1. Desvio: diretor financeiro ativo e desonesto, só enquanto o caso está escondido e é dele.
  const thieves = (await tx.query<{ execId: string; clubId: string; caseId: string | null }>(
    `SELECT e.id::text "execId", e.club_id::text "clubId", s.id::text "caseId"
     FROM executives.executive e LEFT JOIN executives.scandal s ON s.club_id = e.club_id AND s.state IN ('hidden', 'signal', 'audit')
     WHERE e.universe_id = $1 AND e.state = 'active' AND e.role = 'director' AND e.honesty < $2
       AND (s.id IS NULL OR (s.state = 'hidden' AND s.executive_id = e.id))`, [universeId, SCANDAL.honestyBelow])).rows;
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

  // 2. Sinal: o total desviado passa do limite do ano de referência do clube.
  const hidden = await tx.query<{ id: string; clubId: string; cents: string }>(
    `SELECT id::text, club_id::text "clubId", diverted_cents::text cents FROM executives.scandal WHERE universe_id = $1 AND state = 'hidden'`, [universeId]);
  for (const h of hidden.rows) {
    const limit = centsOf(await clubReferenceThousands(tx, h.clubId) * 1000 * SCANDAL.signShare);
    if (BigInt(h.cents) >= limit) await tx.query(`UPDATE executives.scandal SET state = 'signal', signal_on = $2 WHERE id = $1`, [h.id, day]);
  }

  // 3. Revelação: auditoria feita no mês anterior, ou sinal parado por tempo demais.
  const due = await tx.query<{ id: string; clubId: string; execId: string; cents: string; state: string }>(
    `SELECT id::text, club_id::text "clubId", executive_id::text "execId", diverted_cents::text cents, state FROM executives.scandal
     WHERE universe_id = $1 AND ((state = 'audit' AND audit_on < $2::date)
       OR (state = 'signal' AND signal_on <= ($2::date - make_interval(months => $3))))`, [universeId, day, SCANDAL.autoRevealMonths]);
  for (const d of due.rows) {
    const diverted = BigInt(d.cents);
    const recovered = BigInt(Math.round(Number(diverted) * SCANDAL.recoverShare));
    const fineShare = d.state === 'audit' ? 0.5 : 1;
    const fine = BigInt(Math.round(Number(diverted) * SCANDAL.fineTimes * fineShare));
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
    // O diretor sai: demissão por justa causa, sem multa de rescisão.
    const out = await tx.query<{ id: string }>(
      `UPDATE executives.executive SET state = 'dismissed', club_id = NULL WHERE id = $1 AND state = 'active' RETURNING id::text`, [d.execId]);
    if (out.rowCount) await tx.query(
      `INSERT INTO executives.move (universe_id, club_id, executive_id, kind, day, fee) VALUES ($1, $2, $3, 'dismissed', $4, 0)`,
      [universeId, d.clubId, d.execId, day]);
  }
}

/** Patrocínio cai durante um ano depois da revelação. Fator sobre o patrocínio do ano. */
export async function scandalSponsorFactor(tx: Tx, clubId: string, day: string): Promise<number> {
  const hit = await tx.query(
    `SELECT 1 FROM executives.scandal WHERE club_id = $1 AND state = 'revealed' AND revealed_on > ($2::date - make_interval(months => $3)) LIMIT 1`,
    [clubId, day, SCANDAL.sponsorMonths]);
  return hit.rowCount ? SCANDAL.sponsorFactor : 1;
}

/** Tela de finanças: o sinal com o diretor e o que a revelação causou. Sem sinal, nada aparece. */
export const scandalOf = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  if (!(await permissionsOf(tx, userId, clubId)).includes('finance.view')) throw new AppError('forbidden');
  const row = (await tx.query<{ id: string; state: string; signalOn: string | null; auditOn: string | null; revealedOn: string | null; cents: string; name: string | null; fans: number | null }>(
    `SELECT s.id::text id, s.state, s.signal_on::text "signalOn", s.audit_on::text "auditOn", s.revealed_on::text "revealedOn", s.diverted_cents::text cents,
       e.name, s.fans_effect fans
     FROM executives.scandal s JOIN executives.executive e ON e.id = s.executive_id
     WHERE s.club_id = $1 AND s.state IN ('signal', 'audit', 'revealed') ORDER BY s.id DESC LIMIT 1`, [clubId])).rows[0];
  if (!row) return { clubId, case: null };
  const reference = await clubReferenceThousands(tx, clubId);
  return {
    clubId,
    case: {
      id: row.id, state: row.state as 'signal' | 'audit' | 'revealed', signalOn: row.signalOn, auditOn: row.auditOn, revealedOn: row.revealedOn,
      director: row.name, divertedThousands: Math.round(Number(row.cents) / 100_000),
      auditCostThousands: Math.round(reference * SCANDAL.auditShare), fansEffect: row.fans,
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
  const found = (await tx.query<{ id: string }>(`SELECT id::text FROM executives.scandal WHERE club_id = $1 AND state = 'signal' FOR UPDATE`, [clubId])).rows[0];
  if (!found) throw new AppError('invalid_request');
  const cost = centsOf(await clubReferenceThousands(tx, clubId) * 1000 * SCANDAL.auditShare);
  if (cost > 0n && (await cashOf(tx, clubId)) < cost) throw new AppError('invalid_request');
  if (cost > 0n) await postMany(tx, [{ clubId, worldDay: day, description: 'Auditoria independente', idempotencyKey: `scandal:audit:${found.id}`,
    entries: [{ account: 'operations', cents: cost }, { account: 'cash', cents: -cost }] }]);
  await tx.query(`UPDATE executives.scandal SET state = 'audit', audit_on = $2 WHERE id = $1`, [found.id, day]);
  await audit(tx, userId, 'scandal.audit', `club:${clubId}`, { caseId: found.id });
  return { clubId, audited: true };
});
