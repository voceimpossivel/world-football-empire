// Baixa para web/public/photos/ as fotos listadas em src/app/photos.json. O Git ignora a pasta.
// O Wikimedia limita os pedidos: com 429 ou 503, o programa espera o tempo que ele pede e continua. Interrompido, retoma de onde parou.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const AGENT = 'WorldFootballEmpireBot/1.0 (https://github.com/voceimpossivel/world-football-empire)';
const NAME = /^Q\d+\.(jpe?g|png|webp)$/;
const LIMIT = 2_000_000;

export interface Photo { file: string; thumb: string }
export interface Options { photos: Photo[]; dir: URL; pauseMs?: number; get?: typeof fetch; wait?: (ms: number) => Promise<unknown>; log?: (line: string) => void }

const image = (b: Uint8Array) =>
  (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) || (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)
  || (String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP');

/** Devolve quantas fotos estão na pasta e quais falharam. */
export async function download({ photos, dir, pauseMs = 1500, get = fetch, wait = sleep, log = console.log }: Options) {
  mkdirSync(dir, { recursive: true });
  for (const { file, thumb } of photos) if (!NAME.test(file) || !thumb.startsWith('https://upload.wikimedia.org/')) throw new Error(`entrada inválida: ${file}`);
  const failed: string[] = [];
  let ready = 0;
  for (const { file, thumb } of photos) {
    const to = new URL(file, dir);
    if (existsSync(to)) { ready++; continue; }
    let why = '';
    for (let turn = 0; turn < 5; turn++) {
      try {
        const r = await get(thumb, { headers: { 'user-agent': AGENT }, signal: AbortSignal.timeout(30_000) });
        if (r.status === 429 || r.status === 503) {
          await r.body?.cancel();
          const asked = Number(r.headers.get('retry-after'));
          const seconds = Math.min(3600, Math.max(5, Number.isFinite(asked) && asked > 0 ? asked : 60));
          why = `limite do Wikimedia (${r.status})`;
          log(`${ready} de ${photos.length} prontas. O Wikimedia pediu ${seconds} s de espera.`);
          await wait(seconds * 1000);
          continue;
        }
        if (!r.ok) { await r.body?.cancel(); why = `resposta ${r.status}`; break; }
        const body = new Uint8Array(await r.arrayBuffer());
        if (body.length > LIMIT || !image(body)) { why = 'não é uma imagem aceita'; break; }
        const part = new URL(`${file}.part`, dir);
        writeFileSync(part, body); renameSync(part, to);
        ready++; why = '';
        break;
      } catch (e) { why = e instanceof Error ? e.message : String(e); await wait(5000); }
    }
    if (why) { failed.push(file); log(`${file}: ${why}`); }
    await wait(pauseMs);
  }
  return { ready, failed };
}

if (import.meta.main) {
  const photos = JSON.parse(readFileSync(new URL('../src/app/photos.json', import.meta.url), 'utf8')) as Photo[];
  const { ready, failed } = await download({ photos, dir: new URL('../public/photos/', import.meta.url) });
  console.log(`${ready} de ${photos.length} fotos prontas. Abra o jogo de novo para vê-las.`);
  if (failed.length) { console.log(`${failed.length} falharam. Rode outra vez para tentar só elas.`); process.exitCode = 1; }
}
