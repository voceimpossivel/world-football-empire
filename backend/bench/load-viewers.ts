// Quem assiste, no laboratório de carga: abre muitas transmissões e confere se os quadros chegam, em ordem e no ritmo.
import { request } from 'node:http';

const token = process.argv[2]!;
let open = 0, bytes = 0, messages = 0, gaps = 0, late: number[] = [];
function watch(port: number, id: string): Promise<void> {
  return new Promise((ok, fail) => {
    const req = request({ port, host: '127.0.0.1', path: `/v1/matches/${id}/live`, headers: { authorization: `Bearer ${token}` }, agent: false }, (res) => {
      if (res.statusCode !== 200) { fail(new Error(`resposta ${res.statusCode}`)); return; }
      open++; ok();
      let rest = '', tick = -1, base = Infinity;
      res.setEncoding('latin1').on('data', (c: string) => {
        bytes += c.length;
        const parts = (rest + c).split('\n\n'), now = performance.now(); rest = parts.pop()!;
        for (const p of parts) {
          const m = /"tick":(\d+),"count":(\d+)/.exec(p);
          if (!m) continue;
          const t = Number(m[1]), n = Number(m[2]);
          messages++;
          if (tick >= 0 && n !== Math.floor(t / 2) - Math.floor(tick / 2)) gaps++;
          tick = t;
          // Atraso em relação ao melhor momento desta transmissão: a diferença de relógio com o servidor não entra.
          const at = now - t * 20; base = Math.min(base, at);
          if (messages % 7 === 0) late.push(at - base);
        }
      }).on('close', () => { open--; });
    });
    req.on('error', fail); req.end();
  });
}
process.on('message', async (m: 'reset' | 'stats' | { targets: { port: number; id: string }[] }) => {
  if (m === 'reset') { bytes = messages = gaps = 0; late = []; process.send!('ok'); return; }
  if (m === 'stats') { process.send!({ open, bytes, messages, gaps, late }); return; }
  const queue = [...m.targets];
  await Promise.all(Array.from({ length: 50 }, async () => { for (let t = queue.pop(); t; t = queue.pop()) await watch(t.port, t.id); }));
  process.send!('ok');
});
