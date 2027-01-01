import type { Tx } from '../platform/db.ts';

/**
 * O que é de um universo vem do catálogo do PostgreSQL: a tabela pertence a ele se alcança world.universe por chaves
 * estrangeiras. Só o que as chaves não dizem está escrito aqui; o que ninguém classificou interrompe a exportação.
 */
const SKIP: Record<string, string> = {
  'identity.app_user': 'dado pessoal', 'identity.external_identity': 'dado pessoal', 'identity.session': 'dado pessoal', 'identity.used_login_token': 'da instalação de origem',
  'permissions.club_role': 'liga pessoas a clubes; no destino, os cargos são dados de novo',
  'permissions.role_invite': 'liga pessoas a clubes; os convites da origem não valem no destino',
  'permissions.private_world': 'diz de quem é o mundo; no destino, quem importa decide', 'permissions.world_member': 'liga pessoas ao mundo',
  'permissions.world_closed_role': 'cargos guardados de um mundo fechado; fala de pessoas',
  'permissions.world_departure': 'aviso de quem saiu; fala de pessoas',
  'permissions.departure': 'liga pessoas a clubes; no destino, ninguém largou nada',
  'permissions.operator': 'papel da instalação de origem', 'permissions.role_permission': 'vem das migrações', 'clubs.team_category': 'vem das migrações',
  'board.spell': 'liga pessoas a clubes', 'board.review': 'da passagem de uma pessoa', 'board.offer': 'convite a uma pessoa', 'finance.sponsor_deal': 'escolha de uma pessoa; sem ela vale o contrato fixo',
  'multiplayer.presence': 'descartável e pessoal',
  'notifications.push': 'aparelhos de pessoas', 'notifications.sent': 'idem', 'notifications.sender': 'chave privada desta instalação; nunca sai dela',
  'matches.preferred_lineup': 'escolha de uma pessoa; sem dono no destino, vale a mesma regra de quando o clube é largado', 'matches.preferred_player': 'idem',
  'matches.live': 'só existe com partida em andamento', 'matches.checkpoint': 'só existe com partida em andamento', 'matches.live_event': 'só existe com partida em andamento',
  'world.pace': 'hora real da instalação de origem; no destino, quem opera define o ritmo', 'matches.kickoff': 'idem',
  'matches.replay_cache': 'refeito a partir do registro', 'matches.replay_keyframe': 'refeito a partir do registro',
  'matches.failure': 'diagnóstico dos servidores de origem',
  'platform.event': 'fila de entrega da instalação de origem; o efeito já está nos dados', 'platform.event_consumption': 'idem', 'platform.event_cursor': 'idem',
  'platform.audit': 'auditoria da instalação de origem, com ações de pessoas',
  'transfers.pending_reply': 'hora de relógio de uma resposta; no destino, o fechamento do dia responde',
  'platform.integrity_run': 'conferência do banco de origem', 'platform.alert': 'operação da instalação de origem',
  'public.schema_migration': 'conferida pelo manifesto',
};
/** Catálogo comum a todos os universos: viaja só o que é usado e é reconhecido no destino por esta chave. */
const SHARED: Record<string, string[]> = { 'competitions.rule_set': ['name', 'version'], 'competitions.table_rule': ['name', 'version'], 'competitions.regulation': ['name', 'version'] };
/** Referência dentro de um jsonb: a lista `list` tem objetos cujo campo `field` é o id, em texto, de uma linha de `ref`. */
export interface Inside { list: string; field: string; ref: string }
/**
 * O que as chaves estrangeiras não dizem de uma coluna. user: pessoa, vira conta anônima. key: chave de idempotência, que pode citar ids da origem.
 * plain: parece referência pelo nome e não é. ref: id de outra tabela. inside: ids dentro de um jsonb. fixed: viaja com este valor, seja qual for o da origem.
 */
const COLUMNS: Record<string, 'user' | 'key' | 'plain' | { ref: string } | { inside: Inside } | { fixed: string }> = {
  'matches.rollback.actor_user_id': 'user', 'transfers.move.actor_user_id': 'user', 'world.universe_version_change.approved_by': 'user', 'finance.transaction.idempotency_key': 'key',
  'academy.match_minutes.match_id': { ref: 'matches.match' }, 'competitions.tie.winner_team_id': { ref: 'clubs.team' }, 'competitions.tie.decided_by': 'plain',
  'competitions.regulation.body': 'plain', // regras; clubes e datas ficam na edição
  'infrastructure.show.answer_by': 'plain', 'infrastructure.rent_deal.answer_by': 'plain', // datas
  'infrastructure.stadium.plan': 'plain', // medidas do desenho
  'infrastructure.stadium.sectors': 'plain', 'infrastructure.work.sectors': 'plain', // milésimos de lugares por setor
  'competitions.edition.opening': 'plain', // placares por força no torneio, não por id
  'academy.tryout_candidate.draft': 'plain', // nome, nascimento, posição e atributos do garoto
  'press.news.params': 'plain', // só nomes e números; os ids da notícia estão nas colunas
  'staff.match_plan.reasons': 'plain', // só códigos e números; os índices são do elenco da própria partida
  'squad.day_note.reasons': 'plain', // códigos da moral e números
  'world.season_turn.summary': { inside: { list: 'held', field: 'countryId', ref: 'world.country' } },
  // Os donos não viajam. Clube 'human' sem dono nunca mais poderia ser assumido: chega como quem foi largado, com a IA.
  'clubs.club.control': { fixed: 'ai' },
};
/** Chaves que fecham um ciclo entre tabelas. A coluna só é preenchida no fim da importação, e por isso não conta na ordem. */
const CLOSES_CYCLE = new Set(['competitions.edition.champion_team_id']);
/** Escritas só por gatilhos de outra tabela: viajam para conferência, e a importação espera que os gatilhos as refaçam iguais. */
const GENERATED = new Set(['calendar.team_day']);
/** Ordem que os gatilhos exigem: o passado do aperto entra antes do razão; público, só com a partida encerrada e, portanto, completa. */
const AFTER: Record<string, string[]> = {
  'finance.transaction': ['finance.distress'],
  'matches.attendance': ['matches.lineup', 'matches.command', 'matches.match_event', 'matches.rollback', 'matches.command_void', 'matches.control_change'],
};
/** Igual em toda instalação com as mesmas migrações: pode ser referenciada sem viajar. */
const CONSTANT = 'clubs.team_category';
const ROOT = 'world.universe', PERSON = 'identity.app_user';

export interface Column { name: string; notNull: boolean; /** Tabela cujo id está nesta coluna; PERSON para usuário. */ ref?: string; key?: boolean; inside?: Inside; fixed?: string }
export interface Table { name: string; shared?: string[]; generated?: true; /** Coluna numerada pelo banco. */ id?: string; columns: Column[] }
export { PERSON, ROOT };

/** Tabelas a exportar, com as referenciadas antes de quem as referencia. */
export async function universeTables(tx: Tx): Promise<Table[]> {
  const cols = (await tx.query<{ t: string; c: string; type: string; identity: boolean; nn: boolean }>(
    `SELECT n.nspname || '.' || r.relname t, attname c, format_type(atttypid, NULL) type, attidentity <> '' identity, attnotnull nn
     FROM pg_attribute JOIN pg_class r ON r.oid = attrelid JOIN pg_namespace n ON n.oid = relnamespace
     WHERE relkind IN ('r', 'p') AND NOT relispartition AND attnum > 0 AND NOT attisdropped AND attgenerated = '' AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' ORDER BY 1, attnum`)).rows;
  const fks = (await tx.query<{ k: string; t: string; c: string; rt: string; rc: string }>(
    `SELECT k.oid k, n.nspname || '.' || r.relname t, a.attname c, rn.nspname || '.' || rr.relname rt, ra.attname rc
     FROM pg_constraint k CROSS JOIN LATERAL unnest(conkey, confkey) u(a, b)
     JOIN pg_class r ON r.oid = conrelid JOIN pg_namespace n ON n.oid = r.relnamespace JOIN pg_attribute a ON a.attrelid = conrelid AND a.attnum = u.a
     JOIN pg_class rr ON rr.oid = confrelid JOIN pg_namespace rn ON rn.oid = rr.relnamespace JOIN pg_attribute ra ON ra.attrelid = confrelid AND ra.attnum = u.b
     WHERE contype = 'f' AND conparentid = 0`)).rows;
  const uniques = (await tx.query<{ t: string; index: string; cols: string[] }>(
    `SELECT n.nspname || '.' || r.relname t, i.indexrelid::regclass::text index, array_agg(attname::text) cols FROM pg_index i JOIN pg_class r ON r.oid = indrelid
     JOIN pg_namespace n ON n.oid = relnamespace JOIN pg_attribute ON attrelid = indrelid AND attnum = ANY(indkey) WHERE indisunique GROUP BY 1, 2`)).rows;

  const all = [...new Set(cols.map((c) => c.t))];
  const parents = (t: string) => fks.filter((f) => f.t === t).map((f) => f.rt);
  const late = new Set(fks.filter((f) => CLOSES_CYCLE.has(`${f.t}.${f.c}`)).map((f) => f.k));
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
      const rule = COLUMNS[`${name}.${c.c}`], more = typeof rule === 'object' ? rule : undefined;
      const ref = rule === 'user' ? PERSON : more && 'ref' in more ? more.ref : refOf(name, c.c);
      const looksLikeRef = /(_id|_by)$|(^|_)(user|actor)(_|$)|^jsonb?$/;
      if (!ref && !rule && (looksLikeRef.test(c.c) || looksLikeRef.test(c.type))) problems.push(`${name}.${c.c}: pode guardar uma referência e não está classificada`);
      return { name: c.c, notNull: c.nn, ...(ref ? { ref } : {}), ...(rule === 'key' ? { key: true } : {}), ...(more && !('ref' in more) ? more : {}) };
    });
    // Sem isto, a segunda importação do mesmo universo colidiria com a primeira.
    if (!SHARED[name]) for (const u of uniques) if (u.t === name && !u.cols.some((c) => columns.find((x) => x.name === c)?.ref)) problems.push(`${name}: ${u.index} é única entre universos`);
    return { name, columns, ...(id ? { id } : {}), ...(SHARED[name] ? { shared: SHARED[name] } : {}), ...(GENERATED.has(name) ? { generated: true as const } : {}) };
  });
  if (problems.length) throw new Error(`exportação de universo não sabe tratar:\n${[...new Set(problems)].join('\n')}`);

  const before = new Map(tables.map((t) => [t.name, new Set([
    ...fks.filter((f) => f.t === t.name && !late.has(f.k)).map((f) => f.rt), ...t.columns.flatMap((c) => c.inside?.ref ?? c.ref ?? []), ...AFTER[t.name] ?? [],
  ].filter((p) => p !== t.name && names.includes(p)))]));
  const sorted: Table[] = [];
  while (sorted.length < tables.length) {
    const next = tables.filter((t) => !sorted.includes(t) && [...before.get(t.name)!].every((p) => sorted.some((s) => s.name === p)));
    if (!next.length) throw new Error('exportação de universo não sabe tratar: referência circular entre tabelas');
    sorted.push(...next);
  }
  return sorted;
}
