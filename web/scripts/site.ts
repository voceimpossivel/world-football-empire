// Porta única do jogo publicado: serve a interface já compilada e repassa /v1/ ao backend.
// Uso: node scripts/site.ts PASTA PORTA http://127.0.0.1:PORTA_DO_BACKEND
// Escuta só na própria máquina. Quem abre o endereço para a internet é o túnel, que cuida do HTTPS.
import { stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createServer, request, type Server, type ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.woff2': 'font/woff2',
};
const SAFE = { 'content-security-policy': "frame-ancestors 'none'", 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' };

export function site(root: string, api: string): Server {
  const base = resolve(root), { hostname, port } = new URL(api);
  const plain = (res: ServerResponse, status: number): void => { res.writeHead(status, SAFE).end(); };
  return createServer((req, res) => {
    let path: string;
    try { path = decodeURIComponent((req.url ?? '/').split('?')[0]!); } catch { return plain(res, 400); }
    if (path.startsWith('/v1/')) {
      // O backend cobra os limites de uso pelo endereço de quem pede. O túnel o informa; de fora ninguém chega aqui sem passar por ele.
      const from = req.headers['cf-connecting-ip']?.toString() ?? req.socket.remoteAddress ?? '';
      // Pelo túnel sorteado a tela pede a partida ao vivo por POST (ver liveMethod em src/api/client.ts); o backend a conhece por GET.
      const live = req.method === 'POST' && /^\/v1\/matches\/[^/]+\/live$/.test(path);
      const headers = { ...req.headers, 'x-forwarded-for': from };
      if (live) delete headers['content-length'];
      const up = request({ hostname, port, method: live ? 'GET' : req.method, path: req.url, headers }, (r) => {
        res.writeHead(r.statusCode!, r.headers);
        pipeline(r, res, () => {});
      });
      up.on('error', () => { if (res.headersSent) res.destroy(); else plain(res, 502); });
      res.on('close', () => up.destroy());
      return void pipeline(req, up, () => {});
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return plain(res, 405);
    void (async () => {
      const asked = resolve(join(base, path));
      if (asked !== base && !asked.startsWith(base + sep)) return plain(res, 404);
      let file = asked, size = (await stat(asked).catch(() => null))?.isFile() ? (await stat(asked)).size : -1;
      if (size < 0) {
        if (extname(path)) return plain(res, 404); // imagem que falta é falta, não a página inicial
        file = join(base, 'index.html'); size = (await stat(file)).size;
      }
      const cache = path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : extname(file) === '.html' || extname(file) === '.json' ? 'no-cache' : 'public, max-age=3600';
      res.writeHead(200, { ...SAFE, 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'content-length': size, 'cache-control': cache });
      if (req.method === 'HEAD') return void res.end();
      pipeline(createReadStream(file), res, () => {});
    })().catch(() => { if (res.headersSent) res.destroy(); else plain(res, 500); });
  });
}

if (import.meta.main) {
  const [root, port, api] = process.argv.slice(2);
  if (!root || !Number(port) || !api) { console.error('uso: node scripts/site.ts PASTA PORTA URL_DO_BACKEND'); process.exit(2); }
  site(root, api).listen(Number(port), '127.0.0.1');
}
