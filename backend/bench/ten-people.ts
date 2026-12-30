/**
 * N pessoas usando o jogo ao mesmo tempo, contra um servidor que já está no ar: cada uma comanda um clube, passa pelas telas fazendo os mesmos
 * pedidos que a interface faz, avisa presença a cada 20 s e assiste ao próprio jogo ao vivo quando ele começa. Mede a espera de cada tela.
 * Uso: node bench/ten-people.ts --api=http://127.0.0.1:P --login=http://127.0.0.1:P --clubs=1,2,3 --seconds=60 [--prefix=a] [--out=telas.csv]
 */
import { appendFileSync } from 'node:fs';
import { request } from 'node:http';
const arg = (k: string, d = ''): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const API = arg('api'), LOGIN = arg('login'), SECONDS = Number(arg('seconds', '60')), clubs = arg('clubs').split(','), prefix = arg('prefix', 'pessoa'), OUT = arg('out');
const sleep = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms)), end = performance.now() + SECONDS * 1000;
const screens = new Map<string, number[]>(), routes = new Map<string, number[]>(), errors = new Map<string, number>();
let frames = 0, bytes = 0, watching = 0, watched = 0; const late: number[] = [];
const note = (m: Map<string, number[]>, k: string, v: number): void => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
/* eslint-disable @typescript-eslint/no-explicit-any */
async function person(club: string, n: number): Promise<void> {
  const signup = await (await fetch(`${LOGIN}/login/auth/v1/signup`, { method: 'POST', headers: { apikey: 'chave-publica', 'content-type': 'application/json' }, body: JSON.stringify({ email: `${prefix}${n}@teste.local`, password: 'senha-de-teste' }) })).json() as any;
  const s = await (await fetch(`${API}/v1/sessions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ loginToken: signup.access_token, device: 'medição' }) })).json() as any;
  const headers = { authorization: `Bearer ${s.token}` };
  const get = async (path: string, name = path.replace(/\d+/g, 'N').replace(/\?.*/, '')): Promise<any> => {
    const t = performance.now(), r = await fetch(API + path, { headers }), body = await r.text();
    note(routes, name, performance.now() - t);
    if (!r.ok) { errors.set(`${r.status} ${name}`, (errors.get(`${r.status} ${name}`) ?? 0) + 1); return null; }
    return JSON.parse(body);
  };
  const claim = await fetch(`${API}/v1/clubs/${club}/claim`, { method: 'POST', headers });
  if (!claim.ok && claim.status !== 409) errors.set(`${claim.status} claim`, 1);
  const c = await get(`/v1/clubs/${club}`), team = c.teams.find((t: any) => t.category === 'men_first').id, u = c.universeId;
  const list = (await get(`/v1/clubs/${club}/competitions`))?.competitions ?? [], edition = list[0]?.editionId as string | undefined;
  const player = (await get(`/v1/teams/${team}/squad`)).players[0].id;
  const day = (): string => c.currentDay as string, F = `/v1/clubs/${club}/fixtures`;
  const pages: Record<string, string[]> = {
    'início': [`/v1/me/clubs`, `/v1/clubs/${club}/about`, `/v1/clubs/${club}/finance?limit=1`, `${F}?from=${day()}&limit=10`, `/v1/clubs/${club}/news?locale=pt-BR&limit=1`, `/v1/teams/${team}/squad`, `/v1/teams/${team}/training`, `/v1/clubs/${club}/transfers?state=open&limit=1`],
    'painel': [`/v1/clubs/${club}/competitions`, `/v1/clubs/${club}/finance?limit=1`, `/v1/clubs/${club}/season-preview`, `/v1/teams/${team}/squad`, `/v1/universes/${u}/news?locale=pt-BR&limit=10`, ...(edition ? [`/v1/editions/${edition}/standings`] : [])],
    'escalação': [`/v1/teams/${team}/lineup`, `/v1/teams/${team}/squad`, `/v1/clubs/${club}/call-ups`, `/v1/teams/${team}/lineup/suggested`],
    'mercado': [`/v1/clubs/${club}/transfer-targets?position=ST&limit=12`, `/v1/clubs/${club}/transfers?state=open&limit=100`, `/v1/clubs/${club}/transfers?state=closed&limit=20`, `/v1/clubs/${club}/finance?limit=1`, `/v1/universes`],
    'campeonatos': [`/v1/universes/${u}/competitions`, ...(edition ? [`/v1/editions/${edition}/fixtures`, `/v1/editions/${edition}/standings`, `/v1/editions/${edition}/leaders`] : [])],
    'base': [`/v1/clubs/${club}/academy`, `/v1/clubs/${club}/season-preview`],
    'contratos': [`/v1/clubs/${club}/contracts`, `/v1/clubs/${club}/season-preview`],
    'finanças': [`/v1/clubs/${club}/finance?limit=50`],
    'atleta': [`/v1/players/${player}`, `/v1/players/${player}/stats`],
    'livres': [`/v1/clubs/${club}/free-agents?position=ST&limit=12`],
    'estádio': [`/v1/clubs/${club}/stadium`],
    'dia a dia': [`/v1/teams/${team}/squad-life`, `/v1/teams/${team}/stats`],
    'criação do clube': [`/v1/universes/${u}/clubs?limit=100`],
  };
  const names = Object.keys(pages);
  const beat = setInterval(() => void fetch(`${API}/v1/me/presence`, { method: 'PUT', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ status: 'online' }) }).then((r) => r.text()).catch(() => {}), 20_000);
  // O jogo do dia, quando está ao vivo: uma transmissão por pessoa.
  let on = false;
  const watch = async (): Promise<void> => {
    while (performance.now() < end) {
      if (!on) {
        const f = (await get(`${F}?from=${day()}&limit=100`))?.fixtures ?? [], id = f.find((x: any) => x.match?.status === 'live' && x.match.kickoffAt && Date.parse(x.match.kickoffAt) < Date.now())?.match.id;
        if (id) {
          on = true; watching++; watched++;
          let rest = '', base = Infinity;
          const req = request(`${API}/v1/matches/${id}/live`, { headers, agent: false }, (res) => {
            if (res.statusCode !== 200) { errors.set(`${res.statusCode} live`, (errors.get(`${res.statusCode} live`) ?? 0) + 1); res.resume(); }
            res.setEncoding('latin1').on('data', (d: string) => {
              bytes += d.length; const parts = (rest + d).split('\n\n'), now = performance.now(); rest = parts.pop()!;
              for (const p of parts) { const m = /"tick":(\d+),"count":(\d+)/.exec(p); if (!m) continue; frames++; const at = now - Number(m[1]) * 20 / Number(arg('speed', '8')); base = Math.min(base, at); late.push(at - base); }
            }).on('close', () => { on = false; watching--; });
          });
          req.on('error', () => { on = false; }); req.end();
          const left = setInterval(() => { if (performance.now() >= end) { req.destroy(); clearInterval(left); } }, 500);
        }
      }
      await sleep(10_000);
    }
  };
  void watch().catch(() => {});
  await sleep(n * 700);
  for (let i = n; performance.now() < end; i++) {
    const name = names[i % names.length]!, t = performance.now();
    await Promise.all(pages[name]!.map((p) => get(p).catch(() => { errors.set(`rede ${name}`, (errors.get(`rede ${name}`) ?? 0) + 1); })));
    note(screens, name, performance.now() - t);
    if (OUT) appendFileSync(OUT, `${new Date().toISOString().slice(11, 19)},${name},${Math.round(performance.now() - t)}\n`);
    await sleep(4000 + Math.random() * 4000);
  }
  clearInterval(beat);
}
await Promise.all(clubs.map(person));
const q = (l: number[], p: number): number => Math.round([...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * p))] ?? 0);
const row = (l: number[]) => ({ vezes: l.length, mediana: q(l, .5), p95: q(l, .95), pior: q(l, 1) });
console.log(JSON.stringify({ telas: row([...screens.values()].flat()), porTela: Object.fromEntries([...screens].map(([k, l]) => [k, row(l)]).sort((a: any, b: any) => b[1].p95 - a[1].p95)),
  piores: Object.fromEntries([...routes].map(([k, l]) => [k, row(l)] as const).sort((a, b) => b[1].p95 - a[1].p95).slice(0, 10)), erros: Object.fromEntries(errors),
  aoVivo: { assistidas: watched, quadros: frames, megabytes: +(bytes / 1e6).toFixed(1), atrasoMediano: q(late, .5), atrasoP95: q(late, .95), piorAtraso: q(late, 1) } }, null, 1));
process.exit(0);
