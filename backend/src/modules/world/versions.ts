import { inTx, type Db, type Tx } from '../../platform/db.ts';

/**
 * Leva os dados de um universo de `to - 1` para `to`. automatic: não muda nada que o jogador perceba e é aplicado
 * sozinho. assisted: muda regra ou resultado, e só é aplicado com aprovação. Um passo publicado nunca é editado.
 */
export interface UniverseStep {
  to: number; name: string; mode: 'automatic' | 'assisted';
  /** O que muda, para quem vai aprovar. */
  summary: string;
  /** Só toca o universo recebido. Roda na mesma transação que registra a nova versão. */
  apply(tx: Tx, universeId: string): Promise<void>;
}
/** Vale para um único passo: aprovar o 3 não aprova o 4. */
export interface Approval { version: number; userId: string; note: string }
export interface UpgradeResult { universeId: string; version: number; applied: string[]; pending?: { version: number; name: string; summary: string } }

/** A versão 1 é a que existia quando o controle nasceu. */
export function currentVersion(steps: readonly UniverseStep[]): number {
  for (const [i, s] of steps.entries()) if (s.to !== i + 2) throw new Error(`passo ${s.name}: esperada a versão ${i + 2}, veio ${s.to}`);
  return steps.length + 1;
}

/** Universo novo já nasce na versão atual: não há dado antigo para converter. */
export async function createUniverse(tx: Tx, u: { name: string; kind: 'official' | 'custom' | 'competitive'; currentDay: string; seed?: string }, steps: readonly UniverseStep[]): Promise<string> {
  const id = (await tx.query<{ id: string }>('INSERT INTO world.universe (name, kind, current_day, seed) VALUES ($1,$2,$3,$4) RETURNING id', [u.name, u.kind, u.currentDay, u.seed ?? null])).rows[0]!.id;
  await tx.query('INSERT INTO world.universe_version VALUES ($1,$2)', [id, currentVersion(steps)]);
  return id;
}

/** Avança até a versão atual ou até um passo assistido sem aprovação. Uma transação por passo: a falha de um preserva os anteriores. */
export async function upgradeUniverse(db: Db, universeId: string, steps: readonly UniverseStep[], approval?: Approval): Promise<UpgradeResult> {
  const latest = currentVersion(steps), applied: string[] = [];
  for (;;) {
    const r = await inTx(db, async (tx): Promise<{ version: number; done?: string; pending?: UniverseStep }> => {
      const version = (await tx.query<{ version: number }>('SELECT version FROM world.universe_version WHERE universe_id = $1 FOR UPDATE', [universeId])).rows[0]?.version;
      if (!version) throw new Error(`universo ${universeId} não existe`);
      if (version > latest) throw new Error(`universo ${universeId} está na versão ${version}, e este código só conhece até a ${latest}`);
      const step = steps[version - 1];
      if (!step) return { version };
      const by = step.mode === 'assisted' && approval?.version === step.to ? approval : undefined;
      if (step.mode === 'assisted' && !by) return { version, pending: step };
      await step.apply(tx, universeId);
      await tx.query('INSERT INTO world.universe_version_change (universe_id, to_version, step, mode, approved_by, note) VALUES ($1,$2,$3,$4,$5,$6)', [universeId, step.to, step.name, step.mode, by?.userId ?? null, by?.note ?? null]);
      await tx.query('UPDATE world.universe_version SET version = $2 WHERE universe_id = $1', [universeId, step.to]);
      return { version: step.to, done: step.name };
    });
    if (r.done) { applied.push(r.done); continue; }
    return { universeId, version: r.version, applied, ...(r.pending ? { pending: { version: r.pending.to, name: r.pending.name, summary: r.pending.summary } } : {}) };
  }
}
