import type { Db, Tx } from '../platform/db.ts';
import { referenceRevenue } from './world/economy.ts';
import { audit } from '../platform/audit.ts';
import { AppError } from '../platform/errors.ts';
import { inShortTx, inTx } from '../platform/db.ts';
import { clubControl, clubHeads } from '../modules/clubs/contract.ts';
import { lockClubRoles, permissionsOf } from '../modules/permissions/contract.ts';
import { lockUniverse } from '../modules/world/contract.ts';
import { mustSee, snapshot } from './reads.ts';
import { ageOf, draftOf, effectsOf, EXEC, faceSeedOf, personOf, qualityOf, releaseFee, salaryFrom, sexOf, signingFee, unitOf, willAccept, type Evaluations, type Role } from '../modules/executives/rules.ts';
import { postMany } from '../modules/finance/contract.ts';

/** Milhares de reais para centavos. */
const cents = (thousands: number): bigint => BigInt(thousands) * 100_000n;

/** Uma linha de dirigente com a última avaliação do mês. Traços escondidos nunca entram aqui. */
interface Row {
  id: string; role: Role; name: string; sex: 'f' | 'm'; age: number; universe: string; salary: number; contractUntil: string | null; fineThousands: number;
  finance: number; negotiation: number; youth: number; fans: number;
}

/** A multa de demissão hoje (mesma conta de releaseFee, em meses inteiros do dia atual do universo). */
const SELECT = `SELECT e.id::text id, e.role, e.name, e.sex, e.age, u.name "universe", e.salary, e.contract_until::text "contractUntil",
    COALESCE(ROUND(e.salary / 12.0 * 0.5 * GREATEST(0, (EXTRACT(YEAR FROM e.contract_until) * 12 + EXTRACT(MONTH FROM e.contract_until))
      - (EXTRACT(YEAR FROM u.current_day) * 12 + EXTRACT(MONTH FROM u.current_day))))::int, 0) "fineThousands",
    COALESCE(v.finance, 50)::int finance, COALESCE(v.negotiation, 50)::int negotiation,
    COALESCE(v.youth, 50)::int youth, COALESCE(v.fans, 50)::int fans
  FROM executives.executive e
  JOIN world.universe u ON u.id = e.universe_id
  LEFT JOIN LATERAL (SELECT * FROM executives.evaluation x WHERE x.executive_id = e.id ORDER BY x.day DESC LIMIT 1) v ON true`;

/** Da linha ao que a API mostra: sem o nome do universo, com a semente do rosto. */
function presentRow({ universe, ...r }: Row): Omit<Row, 'universe'> & { faceSeed: number } {
  return { ...r, faceSeed: faceSeedOf(universe, r.name) };
}

/** Presidente e diretor do clube, com avaliações. */
export const clubExecutives = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  if (!(await permissionsOf(tx, userId, clubId)).includes('finance.view')) throw new AppError('forbidden');
  const { rows } = await tx.query<Row>(`${SELECT} WHERE e.club_id = $1 AND e.state = 'active' ORDER BY e.role`, [clubId]);
  return { clubId, executives: rows.map(presentRow) };
});

/** Dirigentes livres no universo do clube, com avaliações e salário pedido. */
export const executiveMarket = (db: Db, userId: string, clubId: string) => snapshot(db, async (tx) => {
  const c = (await clubHeads(tx, [clubId]))[0];
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  if (!(await permissionsOf(tx, userId, clubId)).includes('finance.view')) throw new AppError('forbidden');
  const { rows } = await tx.query<Row>(`${SELECT} WHERE e.universe_id = $1 AND e.state = 'free' ORDER BY e.id LIMIT ${EXEC.marketSize}`, [c.universeId]);
  const reference = await clubReferenceThousands(tx, clubId);
  const latest = await tx.query<{ executive_id: string; finance: number; negotiation: number; youth: number; fans: number }>(
    `SELECT DISTINCT ON (executive_id) executive_id::text, finance, negotiation, youth, fans FROM executives.evaluation
     WHERE executive_id = ANY($1::bigint[]) ORDER BY executive_id, day DESC`, [rows.map((r) => r.id)]);
  const byId = new Map(latest.rows.map((r) => [r.executive_id, r]));
  const executives = rows.map((r) => {
    const ev = byId.get(r.id);
    return presentRow(ev ? { ...r, salary: salaryFrom(reference, ev) } : r);
  });
  return { clubId, executives };
});

/** Contrata um dirigente livre para o cargo. Bônus de assinatura registrado no histórico. */
export const hireExecutive = (db: Db, userId: string, clubId: string, executiveId: string) => inShortTx(db, async (tx) => {
  await lockClubRoles(tx, clubId, 'use');
  const c = await clubControl(tx, clubId);
  if (!c) throw new AppError('club_not_found');
  await mustSee(tx, userId, c.universeId, 'club_not_found');
  if (!(await permissionsOf(tx, userId, clubId)).includes('finance.post')) throw new AppError('forbidden');
  const day = (await lockUniverse(tx, c.universeId)).day;
  const found = (await tx.query<{ role: Role; salary: number; name: string }>(
    `SELECT role, salary, name FROM executives.executive WHERE id = $1 AND universe_id = $2 AND state = 'free' FOR UPDATE`, [executiveId, c.universeId])).rows[0];
  if (!found) throw new AppError('invalid_request');
  const reference = await clubReferenceThousands(tx, clubId);
  const e = found;
  const held = await tx.query(`SELECT 1 FROM executives.executive WHERE club_id = $1 AND role = $2 AND state = 'active'`, [clubId, e.role]);
  if (held.rowCount) throw new AppError('role_already_held');
  const tier = (await tx.query<{ tier: number | null }>(`SELECT (SELECT min(k.tier) FROM clubs.team t JOIN competitions.entry en ON en.team_id = t.id AND en.league_season IS NOT NULL
      JOIN competitions.edition d ON d.id = en.edition_id JOIN competitions.competition k ON k.id = d.competition_id WHERE t.club_id = c.id AND t.category = 'men_first') tier
    FROM clubs.club c WHERE c.id = $1`, [clubId])).rows[0]?.tier ?? 4;
  const ratings = (await tx.query<{ finance: number; negotiation: number; youth: number; fans: number }>(
    `SELECT finance, negotiation, youth, fans FROM executives.evaluation WHERE executive_id = $1 ORDER BY day DESC LIMIT 1`, [executiveId])).rows[0];
  if (ratings && !willAccept(tier, ratings)) throw new AppError('invalid_request');
  const salary = ratings ? salaryFrom(reference, ratings) : e.salary;
  const fee = signingFee(salary);
  await tx.query(
    `UPDATE executives.executive SET club_id = $2, state = 'active', salary = $4, contract_until = ($3::date + interval '24 months')::date WHERE id = $1`,
    [executiveId, clubId, day, salary]);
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
  // Presidente só sai por fim de mandato ou eleição (ainda não existe): a gestão não o demite.
  if (row.role === 'president') throw new AppError('forbidden');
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


/**
 * Mundo que já existe: todo clube ganha presidente e diretor, e o mercado ganha candidatos. Sem bônus de assinatura, porque quem
 * já estava no cargo não foi contratado. Idempotente: rodar de novo não cria ninguém.
 */
export async function ensureExecutives(tx: Tx, universeId: string): Promise<void> {
  const u = (await tx.query<{ name: string; day: string }>(`SELECT name, current_day::text AS day FROM world.universe WHERE id = $1`, [universeId])).rows[0];
  if (!u) return;
  const until = (await tx.query<{ d: string }>(`SELECT (($1::date) + interval '24 months')::date::text d`, [u.day])).rows[0]!.d;
  // Dirigentes de mundo antigo sem sexo ou idade: sai do primeiro nome e do nome do universo (mesmo resultado em qualquer instalação).
  const bare = (await tx.query<{ id: string; name: string }>(`SELECT id::text id, name FROM executives.executive WHERE universe_id = $1 AND (sex IS NULL OR age IS NULL)`, [universeId])).rows;
  for (const b of bare) await tx.query(`UPDATE executives.executive SET sex = $2, age = $3 WHERE id = $1`, [b.id, sexOf(b.name), ageOf(u.name, b.name)]);
  // Dirigentes gerados pelo gerador antigo (as três notas iguais, sem avaliação nova): refaz com o gerador atual, sem mexer em quem já evoluiu.
  const legacy = (await tx.query<{ id: string; role: Role; name: string; clubId: string | null; tier: number | null; day: string }>(
    `SELECT e.id::text id, e.role, e.name, e.club_id::text "clubId", v.day::text AS day,
       (SELECT min(k.tier) FROM clubs.team t JOIN competitions.entry en ON en.team_id = t.id AND en.league_season IS NOT NULL
          JOIN competitions.edition d ON d.id = en.edition_id JOIN competitions.competition k ON k.id = d.competition_id
          WHERE t.club_id = e.club_id AND t.category = 'men_first') tier
     FROM executives.executive e
     JOIN LATERAL (SELECT * FROM executives.evaluation x WHERE x.executive_id = e.id ORDER BY x.day DESC LIMIT 1) v ON true
     WHERE e.universe_id = $1 AND v.finance = v.negotiation AND v.negotiation = v.youth
       AND (SELECT count(*) FROM executives.evaluation x WHERE x.executive_id = e.id) = 1`, [universeId])).rows;
  for (const g of legacy) {
    const median = g.clubId ? EXEC.medianByTier[(g.tier ?? 4) - 1] ?? 50 : EXEC.marketMedian;
    const { traits, ev } = draftOf(u.name, g.role, g.name, median);
    const tier = g.clubId ? g.tier ?? 4 : 2;
    const salary = g.clubId ? salaryFrom(await clubReferenceThousands(tx, g.clubId), ev) : 0;
    await tx.query(`UPDATE executives.executive SET honesty = $2, competence = $3, ambition = $4, salary = $5 WHERE id = $1`,
      [g.id, traits.honesty, traits.competence, traits.ambition, salary]);
    await tx.query(`UPDATE executives.evaluation SET finance = $3, negotiation = $4, youth = $5, fans = $6 WHERE executive_id = $1 AND day = $2`,
      [g.id, g.day, ev.finance, ev.negotiation, ev.youth, ev.fans]);
  }
  const clubs = (await tx.query<{ id: string; tier: number | null }>(
    `SELECT c.id::text id, (SELECT min(k.tier) FROM clubs.team t JOIN competitions.entry e ON e.team_id = t.id AND e.league_season IS NOT NULL
        JOIN competitions.edition d ON d.id = e.edition_id JOIN competitions.competition k ON k.id = d.competition_id
        WHERE t.club_id = c.id AND t.category = 'men_first') tier
     FROM clubs.club c WHERE c.universe_id = $1 ORDER BY c.id`, [universeId])).rows;
  // Cada pessoa nova recebe o próximo número da universo: sexo e nome são de quem chega, não do clube.
  let seq = (await tx.query<{ n: number }>(`SELECT count(*)::int n FROM executives.executive WHERE universe_id = $1`, [universeId])).rows[0]!.n;
  for (const club of clubs) {
    const have = new Set((await tx.query<{ role: Role }>(`SELECT role FROM executives.executive WHERE club_id = $1 AND state = 'active'`, [club.id])).rows.map((r) => r.role));
    for (const role of ['president', 'director'] as const) {
      if (have.has(role)) continue;
      const tier = club.tier ?? 4, { sex, name } = personOf(u.name, `person|${seq++}`);
      const { traits, ev } = draftOf(u.name, role, name, EXEC.medianByTier[tier - 1] ?? 50);
      const salary = salaryFrom(await clubReferenceThousands(tx, club.id), ev);
      await insertExecutive(tx, { universeId, clubId: club.id, role, name, sex, age: ageOf(u.name, name), salary, until, traits, ev, day: u.day });
    }
  }
  const free = (await tx.query<{ n: number }>(`SELECT count(*)::int n FROM executives.executive WHERE universe_id = $1 AND state = 'free'`, [universeId])).rows[0]!.n;
  for (let i = free; i < EXEC.marketSize; i++) {
    const role: Role = i % 2 ? 'director' : 'president', { sex, name } = personOf(u.name, `person|${seq++}`);
    const { traits, ev } = draftOf(u.name, role, name, EXEC.marketMedian);
    await insertExecutive(tx, { universeId, clubId: null, role, name, sex, age: ageOf(u.name, name), salary: 0, until: null, traits, ev, day: u.day });
  }
}

/** Grava um dirigente e a avaliação do dia (sem movimento e sem lançamento: é o cargo que já existia ou o mercado). */
async function insertExecutive(tx: Tx, d: { universeId: string; clubId: string | null; role: Role; name: string; sex: 'f' | 'm'; age: number; salary: number; until: string | null; traits: { honesty: number; competence: number; ambition: number }; ev: Evaluations; day: string }): Promise<void> {
  const e = (await tx.query<{ id: string }>(
    `INSERT INTO executives.executive (universe_id, club_id, role, name, sex, age, salary, contract_until, state, honesty, competence, ambition)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id::text id`,
    [d.universeId, d.clubId, d.role, d.name, d.sex, d.age, d.salary, d.until, d.clubId ? 'active' : 'free', d.traits.honesty, d.traits.competence, d.traits.ambition])).rows[0]!;
  await tx.query(`INSERT INTO executives.evaluation (executive_id, day, finance, negotiation, youth, fans) VALUES ($1, $2, $3, $4, $5, $6)`,
    [e.id, d.day, d.ev.finance, d.ev.negotiation, d.ev.youth, d.ev.fans]);
}

/** Chamado ao abrir o dia: cobre mundo antigo e mundo novo. */
export const backfillExecutives = (db: Db, universeId: string) => inTx(db, async (tx) => {
  await ensureExecutives(tx, universeId);
  const day = (await tx.query<{ d: string }>(`SELECT current_day::text AS d FROM world.universe WHERE id = $1`, [universeId])).rows[0]?.d;
  if (day) await payMonthlyFor(tx, universeId, day);
});

/**
 * Salário mensal dos dirigentes pelo financeiro: no dia 1, paga o mês anterior (um doze avos do salário anual) de cada cargo ativo.
 * Chave idempotente por dirigente e mês: rodar de novo no mesmo dia não cobra duas vezes.
 */
export async function payMonthlyFor(tx: Tx, universeId: string, day: string): Promise<void> {
  if (day.slice(8) !== '01') return;
  const [y, m] = day.slice(0, 7).split('-').map(Number) as [number, number];
  const previous = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  const rows = (await tx.query<{ id: string; clubId: string; name: string; salary: number }>(
    `SELECT id::text id, club_id::text "clubId", name, salary FROM executives.executive WHERE universe_id = $1 AND state = 'active'`, [universeId])).rows;
  // Caixa que sobra paga; o que faltar vai para contas a pagar (como o clube deve, sem derrubar o dia).
  const clubIds = [...new Set(rows.map((r) => r.clubId))];
  const cash = new Map((await tx.query<{ club: string; cents: string }>(
    `SELECT club_id::text club, balance_cents::text cents FROM finance.account WHERE code = 'cash' AND club_id = ANY($1::bigint[])`, [clubIds])).rows.map((r) => [r.club, BigInt(r.cents)]));
  const postings = rows.map((r) => {
    const cents = BigInt(Math.round((r.salary * 100_000) / 12)), left = cash.get(r.clubId) ?? 0n;
    const from = left >= cents ? 'cash' : 'payables';
    cash.set(r.clubId, left - (from === 'cash' ? cents : 0n));
    return {
      clubId: r.clubId, worldDay: day, description: `Salário do mês: ${r.name}`, idempotencyKey: `executive:wages:${previous}:${r.id}`,
      entries: [{ account: 'wages', cents }, { account: from, cents: -cents }],
    };
  });
  if (postings.length) await postMany(tx, postings);
}

/**
 * Efeito real de um cargo sobre uma conta do clube (fração: 1 é neutro). Sem o cargo preenchido, vale 1. Quem chama escolhe o cargo:
 * finanças usa o diretor, negociação o diretor, base o diretor, torcida o presidente.
 */
export async function effectOfClub(tx: Tx, clubId: string, role: Role, key: keyof ReturnType<typeof effectsOf>): Promise<number> {
  const ev = (await tx.query<Evaluations>(
    `SELECT v.finance, v.negotiation, v.youth, v.fans FROM executives.executive e
     JOIN LATERAL (SELECT * FROM executives.evaluation x WHERE x.executive_id = e.id ORDER BY x.day DESC LIMIT 1) v ON true
     WHERE e.club_id = $1 AND e.role = $2 AND e.state = 'active' LIMIT 1`, [clubId, role])).rows[0];
  return ev ? effectsOf(ev)[key] : 1;
}

/** Receita do clube no último ano (em milhares), pelas contas de receita. Zero se ainda não há receita. */
/** Receita de referência do próprio clube (reputação e divisão), em milhares: mesma curva do motor econômico. */
async function clubReferenceThousands(tx: Tx, clubId: string): Promise<number> {
  const { rows } = await tx.query<{ reputation: number; tier: number | null }>(
    `SELECT c.reputation, (SELECT min(k.tier) FROM clubs.team t JOIN competitions.entry en ON en.team_id = t.id AND en.league_season IS NOT NULL
       JOIN competitions.edition d ON d.id = en.edition_id JOIN competitions.competition k ON k.id = d.competition_id
       WHERE t.club_id = c.id AND t.category = 'men_first') tier
     FROM clubs.club c WHERE c.id = $1`, [clubId]);
  const r = rows[0];
  if (!r) return 0;
  return referenceRevenue({ reputation: r.reputation, tier: r.tier, profile: 'conservative', capacity: null, market: 1 }) / 1000;
}
