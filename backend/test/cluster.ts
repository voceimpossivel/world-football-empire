import { execFileSync } from 'node:child_process';
import { chownSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

const base = '/usr/lib/postgresql';
export const pgBin = join(base, readdirSync(base).sort((a, b) => Number(b) - Number(a))[0]!, 'bin');

/** PostgreSQL próprio do teste, com fsync ligado, para poder ser derrubado de verdade. */
export async function cluster(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'wfe-pg-'));
  // O PostgreSQL recusa rodar como root.
  const num = (f: string) => Number(execFileSync('id', [f, 'postgres'], { encoding: 'utf8' }));
  const as = process.getuid!() === 0 ? { uid: num('-u'), gid: num('-g') } : {};
  if ('uid' in as) chownSync(dir, as.uid!, as.gid!);
  const run = (cmd: string, args: string[]) => execFileSync(join(pgBin, cmd), args, { ...as, cwd: dir, stdio: 'ignore' });
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address() as AddressInfo;
  probe.close();
  const data = join(dir, 'data');
  run('initdb', ['-D', data, '-U', 'wfe', '-A', 'trust']);
  const start = () => run('pg_ctl', ['-D', data, '-w', '-l', join(dir, 'log'), '-o', `-p ${port} -k ${dir} -c listen_addresses=127.0.0.1`, 'start']);
  const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  /** SIGKILL no processo principal: sem desligamento limpo, sem gravação final. */
  const kill = async () => {
    const pid = Number(readFileSync(join(data, 'postmaster.pid'), 'utf8').split('\n')[0]);
    process.kill(pid, 'SIGKILL');
    while (alive(pid)) await new Promise((r) => setTimeout(r, 5));
    await new Promise((r) => setTimeout(r, 300)); // os filhos percebem a morte do pai e saem
  };
  t.after(() => { try { run('pg_ctl', ['-D', data, '-m', 'immediate', 'stop']); } catch { /* já parado */ } rmSync(dir, { recursive: true, force: true }); });
  start();
  return { url: `postgresql://wfe@127.0.0.1:${port}/postgres`, start, kill };
}
