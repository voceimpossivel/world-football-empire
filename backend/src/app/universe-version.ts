import { connect, type Db } from '../platform/db.ts';
import { upgradeUniverse, type Approval, type UniverseStep, type UpgradeResult } from '../modules/world/contract.ts';

/** Passos de produção, em ordem e só com acréscimos. Vazio: nenhuma regra do mundo mudou desde a versão 1. */
export const UNIVERSE_STEPS: readonly UniverseStep[] = [];

export type Outcome = UpgradeResult | { universeId: string; error: string };

/** Aplica os passos automáticos em todos os universos. O problema de um não impede os outros nem o altera. */
export async function upgradeAll(db: Db, steps = UNIVERSE_STEPS): Promise<Outcome[]> {
  const out: Outcome[] = [];
  for (const { id } of (await db.query<{ id: string }>('SELECT id FROM world.universe ORDER BY id')).rows)
    out.push(await upgradeUniverse(db, id, steps).catch((e: Error) => ({ universeId: id, error: e.message })));
  return out;
}

/** Aprova e aplica o próximo passo assistido. Quem chama responde por conferir se a pessoa pode aprovar. */
export async function approveStep(db: Db, universeId: string, approval: Approval, steps = UNIVERSE_STEPS): Promise<UpgradeResult> {
  if (!approval.note.trim()) throw new Error('a aprovação precisa de uma justificativa');
  if (!(await db.query('SELECT 1 FROM identity.app_user WHERE id = $1 AND deleted_at IS NULL', [approval.userId])).rowCount) throw new Error(`usuário ${approval.userId} não existe`);
  const before = await upgradeUniverse(db, universeId, steps); // os automáticos anteriores vêm primeiro
  if (before.pending?.version !== approval.version) throw new Error(before.pending ? `o próximo passo a aprovar é o ${before.pending.version}` : 'não há passo esperando aprovação');
  return upgradeUniverse(db, universeId, steps, approval);
}

if (import.meta.main) {
  const [op, universeId, version, userId, ...note] = process.argv.slice(2);
  const url = process.env['WFE_DATABASE_URL'];
  if (!url || !(op === 'upgrade' || (op === 'approve' && note.length))) {
    console.error('uso: WFE_DATABASE_URL=... node src/app/universe-version.ts upgrade | approve <universo> <versão> <usuário> <justificativa>');
    process.exit(2);
  }
  const db = connect(url);
  try {
    const all: Outcome[] = op === 'upgrade' ? await upgradeAll(db) : [await approveStep(db, universeId!, { version: Number(version), userId: userId!, note: note.join(' ') })];
    for (const r of all) {
      if ('error' in r) { console.error(`universo ${r.universeId}: ${r.error}`); process.exitCode = 1; continue; }
      console.log(`universo ${r.universeId}: versão ${r.version}${r.pending ? `; espera aprovação do passo ${r.pending.version} (${r.pending.name}): ${r.pending.summary}` : ''}`);
    }
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
}
