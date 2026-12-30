/** Gera src/api/v1.gen.ts (fora do Git) a partir do contrato publicado pelo backend. Só entende o que o contrato usa; o resto é erro. */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

type Schema = { [k: string]: unknown };
const IGNORED = new Set(['$schema', 'pattern', 'format', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'minLength', 'maxLength', 'minItems', 'maxItems', 'multipleOf', 'default', 'description', 'propertyNames']);
const KNOWN = new Set([...IGNORED, 'type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const', 'anyOf', 'oneOf']);

export function toType(s: Schema): string {
  for (const k of Object.keys(s)) if (!KNOWN.has(k)) throw new Error(`JSON Schema não suportado: ${k}`);
  if ('const' in s) return JSON.stringify(s['const']);
  if (s['enum']) return (s['enum'] as unknown[]).map((v) => JSON.stringify(v)).join(' | ');
  const union = (s['anyOf'] ?? s['oneOf']) as Schema[] | undefined;
  if (union) return union.map(toType).join(' | ');
  if (Array.isArray(s['type'])) return (s['type'] as string[]).map((type) => toType({ ...s, type })).join(' | ');
  switch (s['type']) {
    case 'string': return 'string';
    case 'integer': case 'number': return 'number';
    case 'boolean': return 'boolean';
    case 'null': return 'null';
    case 'array': return `(${toType(s['items'] as Schema)})[]`;
    case 'object': {
      const props = Object.entries((s['properties'] ?? {}) as Record<string, Schema>);
      const extra = s['additionalProperties'];
      if (!props.length) return extra && typeof extra === 'object' && Object.keys(extra).length ? `Record<string, ${toType(extra as Schema)}>` : 'Record<string, never>';
      const req = new Set((s['required'] ?? []) as string[]);
      return `{ ${props.map(([k, v]) => `${JSON.stringify(k)}${req.has(k) ? '' : '?'}: ${toType(v)}`).join('; ')} }`;
    }
    default: throw new Error(`tipo não suportado: ${JSON.stringify(s)}`);
  }
}

interface Doc { version: number; errors: Record<string, { status: number; retry: boolean }>; routes: Record<string, { method: string; path: string; status: number; auth: boolean; params: Schema; query: Schema; body: Schema | null; response: Schema | null; stream?: Schema }> }

/** O contrato publicado: _v1.json com a versão e os erros, e um arquivo por rota. */
export function contract(): Doc {
  const read = (name: string) => JSON.parse(readFileSync(new URL(name, CONTRACT), 'utf8')) as unknown;
  const names = readdirSync(CONTRACT).filter((n) => n.endsWith('.json') && n !== '_v1.json').sort();
  return { ...read('_v1.json') as Omit<Doc, 'routes'>, routes: Object.fromEntries(names.map((n) => [n.slice(0, -5), read(n) as Doc['routes'][string]])) };
}

export function generate(d: Doc): string {
  const routes = Object.entries(d.routes);
  return [
    '// Gerado por scripts/generate-api.ts a partir de docs/api/v1/. Não edite.',
    `export type ErrorCode = ${Object.keys(d.errors).map((e) => `'${e}'`).join(' | ')};`,
    'export interface Routes {',
    ...routes.map(([n, r]) => `  ${n}: { params: ${toType(r.params)}; query: ${toType(r.query)}; body: ${r.body ? toType(r.body) : 'undefined'}; response: ${r.response ? toType(r.response) : 'undefined'}${r.stream ? `; stream: ${toType(r.stream)}` : ''} };`),
    '}',
    'export const routes: { [K in keyof Routes]: { method: string; path: string; auth: boolean } } = {',
    ...routes.map(([n, r]) => `  ${n}: { method: '${r.method}', path: '${r.path}', auth: ${r.auth} },`),
    '};', '',
  ].join('\n');
}

export const CONTRACT = new URL('../../docs/api/v1/', import.meta.url);
export const OUTPUT = new URL('../src/api/v1.gen.ts', import.meta.url);
if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(OUTPUT, generate(contract()));
