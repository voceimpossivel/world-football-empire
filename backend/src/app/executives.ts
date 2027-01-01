import type { Db } from '../platform/db.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { inShortTx } from '../platform/db.ts';
import { clubControl, clubHeads } from '../modules/clubs/contract.ts';
import { lockClubRoles, permissionsOf } from '../modules/permissions/contract.ts';
import { lockUniverse } from '../modules/world/contract.ts';
import { mustSee, snapshot } from './reads.ts';
import { releaseFee, signingFee, EXEC, type Role } from '../modules/executives/rules.ts';
import { postMany } from '../modules/finance/contract.ts';

/** Milhares de reais para centavos. */
const cents = (thousands: number): bigint => BigInt(thousands) * 100_000n;

/** Uma linha de dirigente com a última avaliação do mês. Traços escondidos nunca entram aqui. */
interface Row {
  id: string; role: Role; name: string; salary: number; contractUntil: string | null; fineThousands: number;
  finance: number; negotiation: number; youth: number; fans: number;
}

/** A multa de demissão hoje (mesma conta de releaseFee, em meses inteiros do dia atual do universo). */
const SELECT = `SELECT e.id::text id, e.role, e.name, e.salary, e.contract_until::text "contractUntil",
    COALESCE(ROUND(e.salary / 12.0 * 0.5 * GREATEST(0, (EXTRACT(YEAR FROM e.contract_until) * 12 + EXTRACT(MONTH FROM e.contract_until))
      - (EXTRACT(YEAR FROM u.current_day) * 12 + EXTRACT(MONTH FROM u.current_day))))::int, 0) "fineThousands",
    COALESCE(v.finance, 50)::int finance, COALESCE(v.negotiation, 50)::int negotiation,
    COALESCE(v.youth, 50)::int youth, COALESCE(v.fans, 50)::int fans
  FROM executives.executive e
  JOIN world.universe u ON u.id = e.universe_id
  LEFT JOIN LATERAL (SELECT * FROM executives.evaluation x WHERE x.executive_id = e.id ORDER BY x.day DESC LIMIT 1) v ON true`;

/** Presidente e diretor do clube, com avaliações. */
export const clubExecutives = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  if (!(await permissionsOf(tx, userId, clubId)).includes('finance.view')) throw new AppError('forbidden');
  const { rows } = await tx.query<Row>(`${SELECT} WHERE e.club_id = $1 AND e.state = 'active' ORDER BY e.role`, [clubId]);
  return { clubId, executives: rows };
});

/** Dirigentes livres no universo do clube, com avaliações e salário pedido. */
export const executiveMarket = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  if (!(await permissionsOf(tx, userId, clubId)).includes('finance.view')) throw new AppError('forbidden');
  const { rows } = await tx.query<Row>(`${SELECT} WHERE e.universe_id = $1 AND e.state = 'free' ORDER BY e.id LIMIT ${EXEC.marketSize}`, [c.universeId]);
  return { clubId, executives: rows };
});

/** Contrata um dirigente livre para o cargo. Bônus de assinatura registrado no histórico. */
export const hireExecutive = (db: Db, userId: string, clubId: string, executiveId: string) => inShortTx(db, async (tx) => {
  await lockClubRoles(tx, clubId, 'use');
  const c = await clubControl(tx, clubId);
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  if (!(await permissionsOf(tx, userId, clubId)).includes('finance.post')) throw new AppError('forbidden');
  const day = (await lockUniverse(tx, c.universeId)).day;
  const e = (await tx.query<{ role: Role; salary: number; name: string }>(
    `SELECT role, salary, name FROM executives.executive WHERE id = $1 AND universe_id = $2 AND state = 'free' FOR UPDATE`, [executiveId, c.universeId])).rows[0];
  if (!e) throw new AppError('invalid_request');
  const held = await tx.query(`SELECT 1 FROM executives.executive WHERE club_id = $1 AND role = $2 AND state = 'active'`, [clubId, e.role]);
  if (held.rowCount) throw new AppError('role_already_held');
  const fee = signingFee(e.salary);
  await tx.query(
    `UPDATE executives.executive SET club_id = $2, state = 'active', contract_until = ($3::date + interval '24 months')::date WHERE id = $1`,
    [executiveId, clubId, day]);
  await tx.query(
    `INSERT INTO executives.move (universe_id, club_id, executive_id, kind, day, fee) VALUES ($1, $2, $3, 'hired', $4, $5)`,
    [c.universeId, clubId, executiveId, day, fee]);
  if (fee > 0) await postMany(tx, [{ clubId, worldDay: day, description: `Bônus de assinatura: ${e.name}`, idempotencyKey: `executive:hired:${executiveId}`,
    entries: [{ account: 'operations', cents: cents(fee) }, { account: 'cash', cents: -cents(fee) }] }]);
  await audit(tx, userId, 'executives.hire', `club:${clubId}`, { executiveId, role: e.role, fee });
  return { clubId, hired: executiveId, feeThousands: fee };
});

/** Demite um dirigente do clube. Multa pelos meses que faltam; ele sai do mercado por uma temporada. */
export const dismissExecutive = (db: Db, userId: string, clubId: string, executiveId: string) => inShortTx(db, async (tx) => {
  await lockClubRoles(tx, clubId, 'use');
  const c = await clubControl(tx, clubId);
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  if (!(await permissionsOf(tx, userId, clubId)).includes('finance.post')) throw new AppError('forbidden');
  const day = (await lockUniverse(tx, c.universeId)).day;
  const row = (await tx.query<{ salary: number; role: Role; until: string | null }>(
    `SELECT salary, role, contract_until::text until FROM executives.executive WHERE id = $1 AND club_id = $2 AND state = 'active' FOR UPDATE`, [executiveId, clubId])).rows[0];
  if (!row) throw new AppError('invalid_request');
  const e = { salary: row.salary, role: row.role, monthsLeft: monthsBetween(day, row.until) };
  const fee = releaseFee(e.salary, e.monthsLeft);
  await tx.query(`UPDATE executives.executive SET club_id = NULL, state = 'dismissed' WHERE id = $1`, [executiveId]);
  await tx.query(
    `INSERT INTO executives.move (universe_id, club_id, executive_id, kind, day, fee) VALUES ($1, $2, $3, 'dismissed', $4, $5)`,
    [c.universeId, clubId, executiveId, day, fee]);
  if (fee > 0) await postMany(tx, [{ clubId, worldDay: day, description: `Multa de rescisão: dirigente`, idempotencyKey: `executive:dismissed:${executiveId}`,
    entries: [{ account: 'operations', cents: cents(fee) }, { account: 'cash', cents: -cents(fee) }] }]);
  await audit(tx, userId, 'executives.dismiss', `club:${clubId}`, { executiveId, role: e.role, fee });
  return { clubId, dismissed: executiveId, feeThousands: fee };
});

/** Meses inteiros de `from` até `until` (zero se já passou ou não há contrato). */
function monthsBetween(from: string, until: string | null): number {
  if (!until) return 0;
  const [fy, fm] = from.split('-').map(Number), [uy, um] = until.split('-').map(Number);
  return Math.max(0, (uy! - fy!) * 12 + (um! - fm!));
}
