import { spawn } from 'node:child_process';

export interface EngineInput {
  seed: string; pitchLength: number; pitchWidth: number; halfSeconds: number; maxSubs: number; surface: string;
  rosters: [EnginePlayer[], EnginePlayer[]];
  commands: { receivedTick: string; team: number; seq: number; type: number; a: number; b: number }[];
}
export interface EnginePlayer { maxSpeed: number; accel: number; stamina: number }
export interface EngineResult {
  rulesVersion: number; ticks: number; hash: string;
  events: { tick: number; type: string; team: number; seq: number; detail: string }[];
}

const RUNNER = process.env['WFE_MATCH_RUNNER'];

/** Executa a partida no processo C++. O backend nunca calcula resultado esportivo. */
export async function runMatch(i: EngineInput): Promise<EngineResult> {
  if (!RUNNER) throw new Error('WFE_MATCH_RUNNER is not set');
  const lines = [
    `MATCH ${i.seed} ${i.pitchLength} ${i.pitchWidth} ${i.halfSeconds} ${i.maxSubs} ${i.surface} 1`,
    ...i.rosters.flatMap((r, t) => r.map((p) => `PLAYER ${t} ${p.maxSpeed} ${p.accel} ${p.stamina}`)),
    ...i.commands.map((c) => `CMD ${c.receivedTick} ${c.team} ${c.seq} ${c.type} ${c.a} ${c.b}`),
    'RUN', '',
  ];
  const { code, out, err } = await new Promise<{ code: number | null; out: string; err: string }>((resolve, reject) => {
    const p = spawn(RUNNER, { stdio: 'pipe', timeout: 60_000 });
    let out = '', err = '';
    p.stdout.setEncoding('utf8').on('data', (d: string) => { out += d; });
    p.stderr.setEncoding('utf8').on('data', (d: string) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => resolve({ code, out, err }));
    p.stdin.on('error', () => {}); // o código de saída já conta a história
    p.stdin.end(lines.join('\n'));
  });
  if (code !== 0) throw new Error(`match runner failed (${code}): ${err.trim()}`);
  const rows = out.trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
  const last = rows.pop();
  if (last?.['result'] !== true) throw new Error('match runner returned no result');
  return { ...(last as unknown as Omit<EngineResult, 'events'>), events: rows as unknown as EngineResult['events'] };
}
