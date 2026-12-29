import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export interface EngineInput {
  seed: string; pitchLength: number; pitchWidth: number; halfSeconds: number; maxSubs: number; surface: string;
  rosters: [EnginePlayer[], EnginePlayer[]];
  commands: { receivedTick: string; team: number; seq: number; type: number; a: number; b: number }[];
}
export interface EnginePlayer { maxSpeed: number; accel: number; stamina: number }
export interface EngineResult {
  engineVersion: string; engineBuild: string; rulesVersion: number; stateFormat: number; ticks: number; hash: string;
  /** Hash encadeado nos ticks 0, trackPeriod, 2*trackPeriod...; 16 dígitos por ponto. */
  trackPeriod: number; track: string;
  events: { tick: number; type: string; team: number; seq: number; detail: string }[];
}

/** [nome, 1 se for double, 64 bits em hexadecimal] */
export interface StateDump { fields: [string, 0 | 1, string][] }
export interface EngineOutput extends EngineResult { setup?: StateDump; dumps: StateDump[] }
export interface RunOptions { runner?: string; dump?: [from: number, to: number] }

export const RUNNER = process.env['WFE_MATCH_RUNNER'];

/**
 * Executável que reproduz partidas desta versão. WFE_ENGINE_ARCHIVE guarda um por versão já publicada, com o nome
 * wfe_match_runner-r<regras>-s<estado>; sem ele, vale o atual, e quem chama confere a versão que ele declara.
 */
export function runnerFor(rules: number, stateFormat: number | null): string | undefined {
  const dir = process.env['WFE_ENGINE_ARCHIVE'], old = dir && join(dir, `wfe_match_runner-r${rules}-s${stateFormat}`);
  return old && existsSync(old) ? old : RUNNER;
}

export const protocol = (i: EngineInput): string => [
  `MATCH ${i.seed} ${i.pitchLength} ${i.pitchWidth} ${i.halfSeconds} ${i.maxSubs} ${i.surface} 1`,
  ...i.rosters.flatMap((r, t) => r.map((p) => `PLAYER ${t} ${p.maxSpeed} ${p.accel} ${p.stamina}`)),
  ...i.commands.map((c) => `CMD ${c.receivedTick} ${c.team} ${c.seq} ${c.type} ${c.a} ${c.b}`),
  'RUN', '',
].join('\n');

/** Executa a partida no processo C++. O backend nunca calcula resultado esportivo. Aceita a entrada já em texto. */
export async function simulate(input: EngineInput | string, o: RunOptions = {}): Promise<EngineOutput> {
  const runner = o.runner ?? RUNNER;
  if (!runner) throw new Error('WFE_MATCH_RUNNER is not set');
  let text = typeof input === 'string' ? input : protocol(input);
  if (o.dump) text = text.replace(/^RUN\r?$/m, `DUMP ${o.dump[0]} ${o.dump[1]}\nRUN`);
  const { code, out, err } = await new Promise<{ code: number | null; out: string; err: string }>((resolve, reject) => {
    const p = spawn(runner, { stdio: 'pipe', timeout: 60_000 });
    let out = '', err = '';
    p.stdout.setEncoding('utf8').on('data', (d: string) => { out += d; });
    p.stderr.setEncoding('utf8').on('data', (d: string) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => resolve({ code, out, err }));
    p.stdin.on('error', () => {}); // o código de saída já conta a história
    p.stdin.end(text);
  });
  if (code !== 0) throw new Error(`match runner failed (${code}): ${err.trim()}`);
  const rows = out.trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
  const last = rows.pop();
  if (last?.['result'] !== true) throw new Error('match runner returned no result');
  const { result: _, ...result } = last;
  const setup = rows.find((r) => 'setup' in r) as StateDump | undefined;
  return {
    ...(result as unknown as Omit<EngineResult, 'events'>), ...(setup ? { setup } : {}),
    dumps: rows.filter((r) => 'dump' in r) as unknown as StateDump[],
    events: rows.filter((r) => 'type' in r) as unknown as EngineResult['events'],
  };
}

export const runMatch = (i: EngineInput): Promise<EngineResult> => simulate(i);
