// Uso: WFE_DATABASE_URL=... WFE_MATCH_RUNNER=... node src/app/integrity.ts [--json] [--sample=20]
// Confere o que os gatilhos do banco já deveriam garantir. Sai com 0 se íntegro, 1 se achou problema, 2 se não pôde conferir.
import { access, constants } from 'node:fs/promises';
import { connect, inTx, type Db } from '../platform/db.ts';
import { verifyReplay } from '../modules/matches/contract.ts';

export interface Check {
  name: 'unbalanced_transaction' | 'incomplete_transaction' | 'missing_match_event' | 'overlapping_contract' | 'replay_mismatch';
  checked: number;
  problems: { id: string; detail: string }[];
  /** Partidas de outra versão do motor: este executável não serve para julgá-las. */
  inconclusive?: string[];
}
const ROWS = 100; // problemas listados por verificação

/** Os eventos não viajam com um universo importado: as partidas anteriores à importação, que a auditoria registra, não têm o seu. */
const IMPORTED = `EXISTS (SELECT 1 FROM platform.audit a JOIN calendar.fixture f ON a.target = 'universe:' || f.universe_id
  WHERE f.id = m.fixture_id AND a.action = 'universe.imported' AND a.at >= m.completed_at)`;

const QUERIES: [Check['name'], total: string, problems: string][] = [
  ['unbalanced_transaction', 'SELECT count(*)::int n FROM finance.transaction',
    `SELECT transaction_id id, 'soma ' || sum(amount_cents) || ' centavos' detail FROM finance.entry GROUP BY transaction_id HAVING sum(amount_cents) <> 0 ORDER BY 1`],
  ['incomplete_transaction', 'SELECT count(*)::int n FROM finance.transaction',
    `SELECT t.id, count(e.id) || ' lançamentos; o mínimo é 2' detail FROM finance.transaction t LEFT JOIN finance.entry e ON e.transaction_id = t.id GROUP BY t.id HAVING count(e.id) < 2 ORDER BY 1`],
  ['missing_match_event', `SELECT count(*)::int n FROM matches.match m WHERE status = 'completed' AND NOT ${IMPORTED}`,
    `SELECT m.id, CASE WHEN e.id IS NULL THEN 'evento match_completed ausente' ELSE 'evento anuncia outro resultado' END detail
     FROM matches.match m LEFT JOIN platform.event e ON e.dedupe_key = 'match-completed:' || m.id AND e.type = 'matches.match_completed'
     WHERE m.status = 'completed' AND (e.data->>'hash') IS DISTINCT FROM m.final_hash AND NOT ${IMPORTED} ORDER BY 1`],
  ['overlapping_contract', 'SELECT count(*)::int n FROM contracts.contract',
    `SELECT a.id, 'atleta ' || a.player_id || ' também no contrato ' || b.id || ', em ' || (a.period * b.period) detail
     FROM contracts.contract a JOIN contracts.contract b ON b.player_id = a.player_id AND b.period && a.period AND a.id < b.id ORDER BY 1, b.id`],
];

/** `sample` partidas concluídas, sorteadas, são refeitas do zero. */
export async function checkIntegrity(db: Db, sample = 20): Promise<Check[]> {
  // Sem o motor, toda partida pareceria adulterada: melhor não começar.
  if (sample > 0) await access(process.env['WFE_MATCH_RUNNER'] ?? '', constants.X_OK).catch(() => { throw new Error('WFE_MATCH_RUNNER não aponta para um executável'); });
  const { checks, ids } = await inTx(db, async (tx) => {
    await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    const checks: Check[] = [];
    for (const [name, total, problems] of QUERIES)
      checks.push({ name, checked: (await tx.query<{ n: number }>(total)).rows[0]!.n, problems: (await tx.query<{ id: string; detail: string }>(`${problems} LIMIT ${ROWS}`)).rows });
    const ids = (await tx.query<{ id: string }>(`SELECT id FROM matches.match WHERE status = 'completed' ORDER BY random() LIMIT $1`, [sample])).rows.map((r) => r.id);
    return { checks, ids };
  });
  const replay = { name: 'replay_mismatch', checked: ids.length, problems: [], inconclusive: [] } satisfies Check as Required<Check>;
  for (const id of ids) {
    try {
      const r = await verifyReplay(db, id);
      if (r.ok) continue;
      if (r.reason === 'wrong_engine') replay.inconclusive.push(id);
      else replay.problems.push({ id, detail: r.window ? `estado diverge entre os ticks ${r.window.afterTick} e ${r.window.byTick}` : r.reason === 'score_altered' ? `placar gravado ${r.expected}, refeito ${r.actual}` : 'súmula gravada difere da refeita' });
    } catch (e) {
      // O motor recusar a entrada gravada (código 2) também é sinal de adulteração. Erro do banco ou motor morto pelo sistema, não.
      if (!(e as Error).message.startsWith('match runner failed (2)')) throw e;
      replay.problems.push({ id, detail: `o motor não refaz a partida: ${(e as Error).message.slice(0, 300)}` });
    }
  }
  return [...checks, replay];
}

if (import.meta.main) {
  const args = process.argv.slice(2), url = process.env['WFE_DATABASE_URL'];
  const sample = Number(args.find((a) => a.startsWith('--sample='))?.slice(9) ?? 20);
  if (!url || !Number.isInteger(sample) || sample < 0 || args.some((a) => a !== '--json' && !a.startsWith('--sample='))) {
    console.error('uso: WFE_DATABASE_URL=... WFE_MATCH_RUNNER=... node src/app/integrity.ts [--json] [--sample=20]');
    process.exit(2);
  }
  const db = connect(url);
  try {
    const checks = await checkIntegrity(db, sample);
    if (args.includes('--json')) console.log(JSON.stringify(checks, null, 2));
    else for (const c of checks) {
      console.log(`${c.problems.length ? 'PROBLEMA' : 'ok'} ${c.name}: ${c.checked} conferidos, ${c.problems.length}${c.problems.length === ROWS ? ' ou mais' : ''} com problema${c.inconclusive?.length ? `, ${c.inconclusive.length} de outra versão do motor, não julgados: ${c.inconclusive.join(', ')}` : ''}`);
      for (const p of c.problems) console.log(`  ${p.id}: ${p.detail}`);
    }
    process.exitCode = checks.some((c) => c.problems.length) ? 1 : 0;
  } catch (e) { console.error((e as Error).message); process.exitCode = 2; } finally { await db.end(); }
}
