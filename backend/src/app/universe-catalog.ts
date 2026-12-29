import type { Tx } from '../platform/db.ts';

/**
 * O que é de um universo vem do catálogo do PostgreSQL: a tabela pertence a ele se alcança world.universe por chaves
 * estrangeiras. Só o que as chaves não dizem está escrito aqui; o que ninguém classificou interrompe a exportação.
 */
const SKIP: Record<string, string> = {
  'identity.app_user': 'dado pessoal', 'identity.external_identity': 'dado pessoal', 'identity.session': 'dado pessoal', 'identity.used_login_token': 'da instalação de origem',
  'permissions.club_role': 'liga pessoas a clubes; no destino, os cargos são dados de novo',
  'permissions.operator': 'papel da instalação de origem', 'permissions.role_permission': 'vem das migrações', 'clubs.team_category': 'vem das migrações',
  'multiplayer.presence': 'descartável e pessoal',
  'matches.live': 'só existe com partida em andamento', 'matches.checkpoint': 'só existe com partida em andamento', 'matches.live_event': 'só existe com partida em andamento',
  'matches.replay_cache': 'refeito a partir do registro', 'matches.replay_keyframe': 'refeito a partir do registro',
  'matches.failure': 'diagnóstico dos servidores de origem',
  'platform.event': 'fila de entrega da instalação de origem; o efeito já está nos dados', 'platform.event_consumption': 'idem',
  'platform.audit': 'auditoria da instalação de origem, com ações de pessoas',
  'public.schema_migration': 'conferida pelo manifesto',
};
/** Catálogo comum a todos os universos: viaja só o que é usado e é reconhecido no destino por esta chave. */
const SHARED: Record<string, string[]> = { 'competitions.rule_set': ['name', 'version'] };
/** Colunas que guardam referência sem chave estrangeira. user: vira conta anônima. key: chave de idempotência, que pode citar ids da origem. */
const COLUMNS: Record<string, 'user' | 'key'> = {
  'matches.rollback.actor_user_id': 'user', 'world.universe_version_change.approved_by': 'user', 'finance.transaction.idempotency_key': 'key',
};
/** Igual em toda instalação com as mesmas migrações: pode ser referenciada sem viajar. */
const CONSTANT = 'clubs.team_category';
const ROOT = 'world.universe', PERSON = 'identity.app_user';

export interface Column { name: string; notNull: boolean; /** Tabela cujo id está nesta coluna; PERSON para usuário. */ ref?: string; key?: boolean }
export interface Table { name: string; shared?: string[]; /** Coluna numerada pelo banco. */ id?: string; columns: Column[] }
export { PERSON, ROOT };

/** Tabelas a exportar, com as referenciadas antes de quem as referencia. */
export async function universeTables(tx: Tx): Promise<Table[]> {
  const cols = (await tx.query<{ t: string; c: string; type: string; identity: boolean; nn: boolean }>(
    `SELECT n.nspname || '.' || r.relname t, attname c, format_type(atttypid, NULL) type, attidentity <> '' identity, attnotnull nn
     FROM pg_attribute JOIN pg_class r ON r.oid = attrelid JOIN pg_namespace n ON n.oid = relnamespace
     WHERE relkind IN ('r', 'p') AND NOT relispartition AND attnum > 0 AND NOT attisdropped AND attgenerated = '' AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' ORDER BY 1, attnum`)).rows;
  const fks = (await tx.query<{ t: string; c: string; rt: string; rc: string }>(
    `SELECT n.nspname || '.' || r.relname t, a.attname c, rn.nspname || '.' || rr.relname rt, ra.attname rc
     FROM pg_constraint k CROSS JOIN LATERAL unnest(conkey, confkey) u(a, b)
     JOIN pg_class r ON r.oid = conrelid JOIN pg_namespace n ON n.oid = r.relnamespace JOIN pg_attribute a ON a.attrelid = conrelid AND a.attnum = u.a
     JOIN pg_class rr ON rr.oid = confrelid JOIN pg_namespace rn ON rn.oid = rr.relnamespace JOIN pg_attribute ra ON ra.attrelid = confrelid AND ra.attnum = u.b
     WHERE contype = 'f' AND conparentid = 0`)).rows;
  const uniques = (await tx.query<{ t: string; index: string; cols: string[] }>(
    `SELECT n.nspname || '.' || r.relname t, i.indexrelid::regclass::text index, array_agg(attname::text) cols FROM pg_index i JOIN pg_class r ON r.oid = indrelid
     JOIN pg_namespace n ON n.oid = relnamespace JOIN pg_attribute ON attrelid = indrelid AND attnum = ANY(indkey) WHERE indisunique GROUP BY 1, 2`)).rows;

  const all = [...new Set(cols.map((c) => c.t))];
  const parents = (t: string) => fks.filter((f) => f.t === t).map((f) => f.rt);
  const owned = new Set([ROOT]);
  for (let size = 0; size !== owned.size;) { size = owned.size; for (const t of all) if (parents(t).some((p) => owned.has(p))) owned.add(t); }
  const problems = all.filter((t) => !owned.has(t) && !SKIP[t] && !SHARED[t]).map((t) => `${t}: tabela não classificada`);
  const names = all.filter((t) => (owned.has(t) || SHARED[t]) && !SKIP[t]);

  const identity = new Set(cols.filter((c) => c.identity).map((c) => `${c.t}.${c.c}`));
  const refOf = (t: string, c: string, path: string[] = []): string | undefined => {
    if (identity.has(`${t}.${c}`)) return t;
    if (path.includes(`${t}.${c}`)) return undefined;
    const found = new Set(fks.filter((f) => f.t === t && f.c === c).map((f) => refOf(f.rt, f.rc, [...path, `${t}.${c}`])).filter((r) => r !== undefined));
    if (found.size > 1) problems.push(`${t}.${c}: aponta para ${[...found].join(' e ')}`);
    return [...found][0];
  };
  const tables = names.map((name): Table => {
    const own = cols.filter((c) => c.t === name);
    const id = own.find((c) => c.identity)?.c;
    for (const f of fks) if (f.t === name && f.rt !== PERSON && !names.includes(f.rt) && f.rt !== CONSTANT) problems.push(`${name}.${f.c}: depende de ${f.rt}, que não é exportada`);
    const columns = own.map((c): Column => {
      const rule = COLUMNS[`${name}.${c.c}`], ref = rule === 'user' ? PERSON : refOf(name, c.c);
      const looksLikeRef = /(_id|_by)$|(^|_)(user|actor)(_|$)|^jsonb?$/;
      if (!ref && !rule && (looksLikeRef.test(c.c) || looksLikeRef.test(c.type))) problems.push(`${name}.${c.c}: pode guardar uma referência e não está classificada`);
      return { name: c.c, notNull: c.nn, ...(ref ? { ref } : {}), ...(rule === 'key' ? { key: true } : {}) };
    });
    // Sem isto, a segunda importação do mesmo universo colidiria com a primeira.
    if (!SHARED[name]) for (const u of uniques) if (u.t === name && !u.cols.some((c) => columns.find((x) => x.name === c)?.ref)) problems.push(`${name}: ${u.index} é única entre universos`);
    return { name, columns, ...(id ? { id } : {}), ...(SHARED[name] ? { shared: SHARED[name] } : {}) };
  });
  if (problems.length) throw new Error(`exportação de universo não sabe tratar:\n${[...new Set(problems)].join('\n')}`);

  const sorted: Table[] = [];
  while (sorted.length < tables.length) {
    const next = tables.filter((t) => !sorted.includes(t) && parents(t.name).every((p) => p === t.name || !names.includes(p) || sorted.some((s) => s.name === p)));
    if (!next.length) throw new Error('exportação de universo não sabe tratar: referência circular entre tabelas');
    sorted.push(...next);
  }
  return sorted;
}
