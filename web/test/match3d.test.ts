import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ApiError } from '../src/api/client.ts';
import { revelAt } from '../src/match3d/revel.ts';
import { leaversAt } from '../src/match3d/leavers.ts';
import { Actions, wallOf } from '../src/match3d/actions.ts';
import { readFaces, readPlayer } from '../src/match3d/asset.ts';
import { CUTS, lookFor, lookOf, type Portraits } from '../src/match3d/look.ts';
import { Sculptor } from '../src/match3d/sculpt.ts';
import { callAt, clipAt, highlights, kicksAt, LiveFeed, Reel, skipTo } from '../src/match3d/feed.ts';
import { Clock, emptyMoment, PHASE, PLAYERS, RESTART, TICKS, Track } from '../src/match3d/frames.ts';
import { breathe, mannerOf, Motion } from '../src/match3d/motion.ts';
import { asides, holder, Lean, reaches, runup, tuck } from '../src/match3d/touch.ts';
import { benchSeats } from '../src/match3d/stadium.ts';
import { InstancedMesh, Matrix4, Vector3, Texture } from 'three';
import { town } from '../src/match3d/town.ts';
import { layoutOf, seatsOf } from '../src/match3d/ground.ts';
import { recapOf, reviewed, reviewsOf, stillOf } from '../src/match3d/review.ts';
import { varKey, varSide } from '../src/app/game.ts';
import { darkAt } from '../src/match3d/daylight.ts';
import { CHEER, CLOSE, FACE, GoalShow, KICK } from '../src/match3d/goalshow.ts';
import { cuesBetween, tension } from '../src/match3d/sound.ts';
import { lineOf, Officials } from '../src/match3d/officials.ts';
import { apart, kitOf, kitsFor } from '../src/match3d/kit.ts';
import { PATTERNS, identityOf } from '../src/app/identity.ts';

/** Quadro no formato de backend/src/modules/engine/frame.ts: 221 bytes. */
interface Shot { ball?: [number, number, number]; speed?: [number, number, number]; men?: Record<number, [number, number]>; score?: [number, number]; off?: number[] }
function frame(tick: number, o: Shot = {}): Uint8Array {
  const v = new DataView(new ArrayBuffer(221)), cm = (at: number, m: number) => v.setInt16(at, Math.round(m * 100), true);
  v.setUint32(0, tick, true);
  (o.ball ?? [0, 0, 0]).forEach((m, i) => cm(4 + i * 2, m)); (o.speed ?? [0, 0, 0]).forEach((m, i) => cm(10 + i * 2, m));
  for (let p = 0; p < 22; p++) { const at = 16 + p * 9, [x, y] = o.men?.[p] ?? [p - 11, 30]; v.setUint8(at, p % 11); cm(at + 1, x); cm(at + 3, y); }
  v.setUint8(214, o.score?.[0] ?? 0); v.setUint8(215, o.score?.[1] ?? 0);
  let mask = 0x3fffff; for (const p of o.off ?? []) mask &= ~(1 << p);
  for (const i of [0, 1, 2]) v.setUint8(218 + i, (mask >> (8 * i)) & 255);
  return new Uint8Array(v.buffer);
}
const join = (...f: Uint8Array[]): Uint8Array => { const out = new Uint8Array(f.length * 221); f.forEach((b, i) => out.set(b, i * 221)); return out; };
const base64 = (b: Uint8Array): string => Buffer.from(b).toString('base64');

test('quadros: lê, interpola e não desliza quem foi reposicionado', () => {
  const track = new Track(), m = emptyMoment();
  assert.equal(track.sample(0, m), false);
  track.add(join(frame(10, { ball: [0, 0, 0], men: { 0: [-50, 0], 5: [1, 1] }, off: [3] }), frame(12, { ball: [1, 2, 0.5], men: { 0: [-49, 0], 5: [20, 1] }, score: [1, 0] })), 2);
  assert.ok(track.sample(11, m));
  assert.deepEqual([m.ball.x, m.ball.y, m.ball.z], [0.5, 1, 0.25]);
  assert.equal(m.players[0]!.x, -49.5);
  assert.equal(m.players[5]!.x, 1, 'salto de 19 m em 0,04 s é reposição');
  assert.deepEqual([m.players[3]!.on, m.players[4]!.on], [false, true]);
  assert.deepEqual(m.score, [0, 0]);
  track.sample(12, m);
  assert.deepEqual(m.score, [1, 0]);
});

test('quadros: ordem, repetidos, buracos, limite e volta no tempo', () => {
  const track = new Track(4);
  track.add(join(frame(20), frame(22)), 2); track.add(join(frame(10), frame(12)), 2); track.add(frame(22), 1);
  assert.deepEqual([track.size, track.first, track.last], [4, 10, 22]);
  assert.deepEqual([track.reach(10), track.reach(30), track.reach(5)], [22, null, null]);
  track.add(join(frame(100), frame(102)), 2);
  assert.deepEqual([track.size, track.first], [4, 20], 'saem os mais antigos');
  assert.deepEqual([track.reach(20), track.reach(50)], [22, null]);
  track.add(frame(22, { score: [2, 0] }), 1, true);
  assert.equal(track.last, 22, 'o que foi desfeito some');
  track.add(new Uint8Array(7), 1);
  assert.equal(track.size, 2, 'tamanho estranho é ignorado');
});

test('batida na bola vira chute de quem estava junto dela', () => {
  const track = new Track(), men = { 9: [0.4, 0] as [number, number] };
  track.add(join(frame(0, { men }), frame(2, { men, ball: [0.8, 0, 0], speed: [20, 0, 1] }), frame(4, { men, ball: [1.6, 0, 0], speed: [19.5, 0, 1] })), 3);
  assert.deepEqual(track.strikes.map((s) => [s.tick, s.player, s.kind]), [[2, 9, 'foot']]);
  const acts = new Actions(track), m = emptyMoment();
  track.sample(2, m);
  const did = acts.read(m, 1);
  assert.equal(did[9]!.action?.kind, 'kick');
  assert.equal(did.filter((a) => a.action).length, 1, 'ninguém mais se mexe por isso');
});

test('machucado cai no lance e depois manca; quem não se machucou segue normal', () => {
  const track = new Track(), men = { 9: [10, 0] as [number, number], 12: [20, 0] as [number, number] };
  track.add(join(...Array.from({ length: 200 }, (_, i) => frame(i * 2, { men }))), 200);
  const m = emptyMoment(), acts = new Actions(track);
  track.sample(100, m);
  acts.events = [{ tick: 100, type: 'injury', side: 'home', detail: `player=${m.players[9]!.roster} kind=strain` }];
  const at = (tick: number) => { track.sample(tick, m); return acts.read(m, 1); };
  assert.deepEqual([at(90)[9]!.limp, at(90)[9]!.action], [undefined, null]);
  assert.equal(at(130)[9]!.action?.kind, 'fall');
  const late = at(350);
  assert.deepEqual([late[9]!.action, late[9]!.limp, late.filter((a) => a.limp).length], [null, true, 1]);
});

test('quem sai caminha até a lateral mais próxima e some; no intervalo ninguém sai sozinho', () => {
  const track = new Track(), men = { 9: [10, 20] as [number, number] };
  track.add(join(...Array.from({ length: 60 }, (_, i) => frame(i * 2, { men }))), 60);
  const m = emptyMoment(); track.sample(100, m);
  const n = m.players[9]!.roster, change = { tick: 100, type: 'substitution', side: 'home' as const, detail: `out=${n} in=14` };
  const at = (tick: number, more: { tick: number; type: string; side: 'home' | null; detail: string }[] = []) => leaversAt(track, [...more, change], tick, 34);
  assert.deepEqual(at(90), []);
  const walk = at(200)[0]!;
  assert.deepEqual([walk.slot, walk.roster, walk.x, walk.limp, walk.action], [9, n, 10, false, null]);
  assert.ok(walk.y > 24 && walk.y < 26, `andou até ${walk.y}`);
  assert.deepEqual(at(100 + 50 * 8), [], 'já saiu');
  const hurt = [{ tick: 100, type: 'injury', side: 'home' as const, detail: `player=${n} kind=contact` }];
  assert.deepEqual([at(200, hurt)[0]!.y, at(200, hurt)[0]!.action?.kind, at(400, hurt)[0]!.limp], [20, 'fall', true], 'machucado: primeiro fica no chão');
  assert.deepEqual(at(200, [{ tick: 100, type: 'half_time', side: null, detail: '' }]), []);
});

test('relógio ao vivo fica logo atrás da transmissão e salta quando ela volta ou some', () => {
  const c = new Clock();
  c.follow(0.02, 4, 5000);
  assert.equal(c.tick, 4900);
  let last = 5000;
  for (let i = 0; i < 200; i++) { if (i % 5 === 0) last += 20; const before = c.tick; c.follow(0.02, 4, last); assert.ok(c.tick >= before && c.tick <= last); }
  assert.ok(last - c.tick < 150, `atraso de ${last - c.tick}`);
  c.follow(0.02, 4, 1000);
  assert.equal(c.tick, 900);
  c.tick = 100; c.play(10, 1, 130);
  assert.equal(c.tick, 130, 'a repetição para no que já chegou');
});

test('gol na tela: segura, revê em câmera lenta e segue adiante, uma vez só', () => {
  for (const replay of [true, false]) {
    const show = new GoalShow(), log: string[] = [];
    show.goals = [500, 900];
    let tick = 480, seconds = 0;
    // O mesmo passo da cena: ou a comemoração anda, ou o relógio.
    for (; tick < 1000 && seconds < 60; seconds += 1 / 60) {
      const before = tick, held = show.hold !== null, was = show.hold?.again ?? null, out = held ? show.step(1 / 60, replay ? () => true : null) : null;
      if (out && out !== 'cut') { tick = out.tick; log.push(`segue ${tick}`); } else if (!held) tick += TICKS / 60;
      const stop = show.meet(before, tick);
      if (stop !== null) { tick = stop; log.push(`para ${stop}`); }
      if (was === null && show.hold?.again) log.push(`revê ${show.hold.again}`);
    }
    const goal = (g: number) => [`para ${g - 2}`, ...(replay ? [`revê ${g - 160}`] : []), `segue ${g}`];
    assert.deepEqual(log, [...goal(500), ...goal(900)]);
    assert.ok(seconds < 40, `presa por ${seconds} s`);
  }
  const show = new GoalShow(); show.goals = [500];
  assert.equal(show.meet(0, 2000), null, 'salto na barra não é passar pelo gol');
  assert.equal(show.meet(499, 501), 498);
  show.clear(); assert.equal(show.meet(499, 501), 498, 'quem volta na barra vê o gol outra vez');
});

test('som: apito, chute e trave na hora certa, sem repetir nem disparar tudo em um salto', () => {
  const e = (tick: number, type: string) => ({ tick, type, side: 'home' as const, detail: '' }), k = (tick: number, power: number) => ({ tick, player: 3, kind: 'foot' as const, power, dx: 1, dy: 0 });
  const events = [e(100, 'foul'), e(200, 'woodwork'), e(300, 'full_time'), e(301, 'throw_in')], strikes = [k(100, 8), k(102, 20)];
  assert.deepEqual(cuesBetween(events, strikes, 98, 102).map((c) => c.kind), ['whistle', 'kick']);
  assert.equal(cuesBetween(events, strikes, 98, 102).find((c) => c.kind === 'kick')?.power, 20);
  assert.deepEqual(cuesBetween(events, strikes, 102, 104), []);
  assert.deepEqual(cuesBetween(events, strikes, 199, 201).map((c) => c.kind), ['post', 'gasp']);
  assert.deepEqual(cuesBetween(events, strikes, 299, 301), [{ kind: 'whistle', times: 3 }]);
  assert.deepEqual(cuesBetween(events, strikes, 0, 400), []); assert.deepEqual(cuesBetween(events, strikes, 150, 90), []);
  const m = emptyMoment(); assert.equal(tension(m, 52.5), 0); m.ball.x = 48; m.ball.vx = 20; assert.ok(tension(m, 52.5) > 0.6);
});

test('arbitragem: acompanha a jogada sem correr demais, assistentes na linha da defesa, cartão e bandeira na hora', () => {
  const m = emptyMoment(), o = new Officials(), [L, W] = [52.5, 34], ev = (type: string) => [{ tick: 100, type, side: 'home' as const, detail: '' }];
  m.players.forEach((p, i) => { const home = i < 11; p.x = (home ? -1 : 1) * (i % 11 === 0 ? 50 : 30 - (i % 11)); p.y = (i % 11) * 5 - 25; });
  assert.equal(lineOf(m, 1), 29); assert.equal(lineOf(m, -1), 29);
  m.tick = 50; m.ball.x = 40; o.step(m, [], 0.02, L, W);
  assert.deepEqual([o.men[1].x, o.men[2].x], [40, -29], 'a bola além da defesa puxa o assistente');
  const does = (i: 0 | 1 | 2) => o.men[i].action?.kind;
  let fastest = 0;
  for (let i = 0; i < 600; i++) { m.ball.x = 40 * Math.cos(i / 90); m.ball.y = 25 * Math.sin(i / 60); const was = { ...o.men[0] }; o.step(m, [], 0.04, L, W); fastest = Math.max(fastest, Math.hypot(o.men[0].x - was.x, o.men[0].y - was.y) / 0.04); }
  assert.ok(fastest > 2 && fastest < 7.3, `${fastest} m/s`);
  assert.ok(Math.abs(o.men[1].y) > W && Math.abs(o.men[2].y) > W, 'assistentes fora do campo');
  m.ball.x = 20; m.tick = 130;
  o.step(m, [...ev('foul'), ...ev('yellow_card')], 0.04, L, W); assert.equal(o.men[0].holds, 'yellow'); assert.equal(does(0), 'raise'); assert.equal(does(1), undefined);
  o.step(m, ev('offside'), 0.04, L, W); assert.ok(!o.men[0].holds); assert.equal(does(1), 'raise'); assert.equal(does(2), undefined);
  m.tick = 400; o.step(m, ev('offside'), 0.04, L, W); assert.equal(does(1), undefined);
});

test('banco: oito pessoas de cada time atrás da linha lateral, e quem senta dobra os joelhos', () => {
  const seats = benchSeats({ length: 105, width: 68 });
  assert.deepEqual([seats.filter((s) => !s.away).length, seats.filter((s) => s.away).length], [8, 8]);
  assert.ok(seats.every((s) => s.z < -35 && (s.x > 0) === s.away));
  const b = readFileSync(new URL('../public/match3d/player.bin', import.meta.url)), a = readPlayer(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer), m = new Motion(a);
  m.step({ dt: 0.05, game: 0.05, vx: 0, vy: 0, bx: 0, by: -1, keeper: false, action: { kind: 'sit', at: 0 }, aim: null });
  const x = (n: string) => m.quat[a.bones.findIndex((k) => k.name === n) * 4]!;
  for (const s of ['L', 'R']) { assert.ok(x(`thigh${s}`) < -0.6); assert.ok(x(`shin${s}`) > 0.6); }
  assert.ok(m.hips[1]! < -0.3);
  for (let i = 0; i < m.quat.length; i += 4) assert.ok(Math.abs(Math.hypot(...m.quat.slice(i, i + 4)) - 1) < 1e-3);
});

test('gol: a transmissão corta para o autor e depois fecha no rosto dele, antes de seguir', () => {
  const show = new GoalShow(); show.goals = [500]; show.meet(498, 500);
  const cuts: number[] = [];
  let out: ReturnType<typeof show.step> = null, at = 0;
  while (at < 10 && (out === null || out === 'cut')) { out = show.step(1 / 60, null); at += 1 / 60; if (out === 'cut') cuts.push(at); }
  assert.deepEqual(cuts.map((c) => c.toFixed(1)), [CLOSE.toFixed(1), FACE.toFixed(1)]);
  assert.ok(at - FACE > 1 && at < CHEER + 0.1, `acabou em ${at} s`);
});

test('pênaltis: cobranças por time, pausa em cada uma sem repetição, e avisos que não são de um time só', () => {
  const ev = (tick: number, type: string, side: 'home' | 'away' | null = null) => ({ tick, type, side });
  const list = [ev(100, 'stoppage_time'), ev(900, 'shootout_started'), ev(1600, 'shootout_miss', 'home'), ev(2400, 'shootout_goal', 'away')];
  assert.equal(kicksAt(list, 899), null);
  assert.deepEqual(kicksAt(list, 1700), { home: [false], away: [] });
  assert.deepEqual(kicksAt(list, 2400), { home: [false], away: [true] });
  assert.equal(callAt(list, 150, 1)?.type, 'stoppage_time'); assert.equal(callAt(list, 2410, 1)?.type, 'shootout_goal');
  const show = new GoalShow(); show.kicks = [1600];
  assert.equal(show.meet(1598, 1601), 1598);
  let at = 0, out: ReturnType<typeof show.step> = null;
  while (at < 5 && out === null) { out = show.step(1 / 60, () => true); at += 1 / 60; }
  assert.deepEqual(out, { tick: 1600 }); assert.ok(Math.abs(at - KICK) < 0.05);
  assert.equal(show.meet(1599, 1601), null, 'não para duas vezes na mesma');
  assert.deepEqual(cuesBetween([ev(1600, 'shootout_miss', 'home')].map((e) => ({ ...e, detail: '' })), [], 1590, 1601), [{ kind: 'gasp' }]);
});

test('luz: noite das 18h às 6h, na hora do jogo', () => {
  const at = (h: number) => { const d = new Date(2026, 5, 1, h); return d.toISOString(); };
  assert.deepEqual([null, at(16), at(18), at(21), at(3), at(9)].map(darkAt), [false, false, true, true, true, false]);
});

test('transmissão: guarda os quadros e recomeça quando o servidor manda', () => {
  const feed = new LiveFeed(), state = (tick: number, reset: boolean) => ({ event: 'state', data: { tick, reset, speed: 8, pitch: { length: 105, width: 68, surface: 'dry_grass' }, frame: base64(frame(tick)) } }) as never;
  feed.push(state(100, true));
  feed.push({ event: 'play', data: { tick: 104, count: 2, frames: base64(join(frame(102), frame(104))) } } as never);
  assert.deepEqual([feed.track.size, feed.track.last, feed.speed, feed.pitch?.length], [3, 104, 8, 105]);
  feed.push(state(50, true));
  assert.deepEqual([feed.track.size, feed.track.last], [1, 50]);
});

test('repetição: um pedido por vez, o que falta primeiro, e insiste só no que passa', async () => {
  const asked: number[] = [], errors: unknown[] = [];
  let answer: 'ok' | 'replay_busy' | 'replay_unavailable' = 'ok';
  const reel = new Reel(4000, async (from, to) => { asked.push(from, to); if (answer !== 'ok') throw new ApiError(answer); return { fromTick: from, every: 2, frameBytes: 221, count: 1, frames: base64(frame(from)) }; }, 1);
  reel.onError = (e) => errors.push(e);
  const rest = () => new Promise((ok) => setTimeout(ok, 5));
  reel.need(1600); reel.need(1600);
  assert.deepEqual(asked, [1500, 3000]);
  await rest();
  assert.deepEqual(asked.slice(2), [3000, 4000], 'adianta o trecho seguinte assim que o primeiro chega');
  reel.need(1600); await rest();
  assert.equal(asked.length, 4, 'tudo que falta está depois do fim');
  answer = 'replay_busy'; reel.need(0); await rest(); reel.need(0); await rest();
  assert.equal(asked.length, 8); assert.deepEqual(errors, []);
  answer = 'replay_unavailable'; await rest(); await rest(); reel.need(0); await rest();
  assert.equal(errors.length, 1);
});

test('melhores momentos juntam trechos vizinhos; avisos do árbitro têm ordem de importância', () => {
  const e = (tick: number, type: string) => ({ tick, type, side: 'home' as const, detail: '', clip: { fromTick: tick - 400, toTick: tick + 200 } });
  const clips = highlights([e(5000, 'goal'), e(1000, 'save'), e(1300, 'woodwork'), e(9000, 'throw_in')]);
  assert.deepEqual(clips, [{ fromTick: 600, toTick: 1500 }, { fromTick: 4600, toTick: 5200 }]);
  assert.deepEqual([clipAt(clips, 0), clipAt(clips, 1500), clipAt(clips, 5200)], [clips[0], clips[1], null]);
  const events = [e(100, 'foul'), e(101, 'yellow_card'), e(101, 'red_card'), e(900, 'offside'), e(950, 'throw_in')];
  assert.equal(callAt(events, 99, 1), null);
  assert.equal(callAt(events, 100, 1)?.type, 'foul');
  assert.equal(callAt(events, 110, 1)?.type, 'red_card');
  assert.equal(callAt(events, 960, 1)?.type, 'offside');
  assert.equal(callAt(events, 1200, 1), null);
  assert.equal(callAt(events, 1200, 8)?.type, 'offside');
});

test('VAR: o aviso fica até a decisão, e o impedimento só tem linha com as medidas do motor', () => {
  const e = (tick: number, type: string, detail = '') => ({ tick, type, side: 'home' as const, detail });
  const events = [e(100, 'var_check', 'reason=goal of=90 player=9'), e(1600, 'var_decision', 'reason=goal of=90 result=overturned player=9'), e(1600, 'offside', 'player=9 pass=60 line=-3512 x=-3540')];
  assert.equal(callAt(events, 1500, 1)?.type, 'var_check');
  assert.equal(callAt(events, 1600, 1)?.type, 'var_decision');
  assert.equal(callAt(events, 1900, 1), null, 'a revisão encerrada não volta');
  assert.deepEqual(events.map((x) => varKey(x.type, x.detail)), ['var.goal.check', 'var.goal.overturned', null]);
  assert.deepEqual(['goal', 'penalty', 'red_card'].map((r) => varSide(`reason=${r} of=90 player=9`, 'home')), [null, 'away', 'home'], 'de quem é o atleta citado');
  assert.equal(varKey('var_decision', 'reason=other of=1 result=confirmed'), null);
  assert.deepEqual(stillOf(events[2]!), { home: true, player: 9, tick: 1600, pass: 60, line: -35.12, x: -35.4 });
  assert.deepEqual(reviewsOf(events), [{ from: 100, to: 1600, of: 90 }]);
  assert.deepEqual(reviewsOf(events.slice(0, 1)), [{ from: 100, to: Infinity, of: 90 }], 'ao vivo a decisão ainda não chegou');
  const review = { from: 1000, to: 3500, of: 1000 };
  assert.deepEqual([1000, 1400, 1460].map((x) => reviewed(review, x)), [800, 1000, 800], 'recomeça o lance');
  for (const d of ['player=9', 'player=9 pass=60 line=10', 'pass=1700 line=1 x=2', 'pass=a line=1 x=2']) assert.equal(stillOf(e(1600, 'offside', d)), null, d);
});

test('uniformes: os dois times e os goleiros nunca se confundem', () => {
  const names = ['Porto Verde', 'Atlético Serrano', 'Janmave Esporte', 'Náutico Cadave', 'Atlético Farol', 'União Bela'];
  const looks = [...names.map((name) => ({ name })), { name: 'Rubro', colours: { main: '#c8102e', second: '#10131a' } }, { name: 'Colorado', colours: { main: '#c8102e', second: '#ffffff' } }];
  for (const h of looks) for (const a of looks) {
    if (h === a) continue;
    const k = kitsFor(h, a);
    assert.ok(apart(k.home.shirt, k.away.shirt) > 90, `${h.name} x ${a.name}: ${k.home.shirt} ${k.away.shirt}`);
    assert.ok(Math.min(apart(k.referee.shirt, k.home.shirt), apart(k.referee.shirt, k.away.shirt)) > 90, `árbitro em ${h.name} x ${a.name}`);
    for (const g of [k.homeKeeper, k.awayKeeper]) for (const s of [k.home, k.away]) assert.ok(apart(g.shirt, s.shirt) > 60, `goleiro em ${h.name} x ${a.name}`);
  }
  // O visitante só larga a cor dele quando confunde: Palmeiras de verde contra listras brancas e pretas, e de branco contra outro verde.
  const club = (name: string, main: string, second: string) => ({ name, colours: { main, second } }), palmeiras = club('Palmeiras', '#006437', '#FFFFFF');
  for (const h of [club('Santos', '#FFFFFF', '#111111'), club('Corinthians', '#111111', '#FFFFFF'), club('Flamengo', '#C8102E', '#111111')]) assert.equal(kitsFor(h, palmeiras).away.shirt, '#006437', h.name);
  assert.equal(kitsFor(club('Goiás', '#00693E', '#FFFFFF'), palmeiras).away.shirt.toLowerCase().slice(0, 2), '#f');
  assert.equal(kitsFor(club('Coritiba', '#00693E', '#FFFFFF'), palmeiras).home.shirt, '#FFFFFF', 'branca com faixas verdes');
});

test('estádio: a torcida fica fora do gramado, sob a mesma cobertura que faz a sombra, com ala visitante', () => {
  const pitch = { length: 105, width: 68 }, land = layoutOf(pitch, null), seats = seatsOf(land), roof = land.opening;
  assert.ok(seats.length > 20_000 && seats.length < 45_000, `${seats.length} lugares`);
  assert.ok(seats.every((s) => (Math.abs(s.x) > pitch.length / 2 + 5 || Math.abs(s.z) > pitch.width / 2 + 5) && s.y > 1 && s.y < roof.y));
  const away = seats.filter((s) => s.away).length / seats.length;
  assert.ok(away > 0.03 && away < 0.25, `visitantes: ${away}`);
  assert.deepEqual(seatsOf(land).slice(0, 50), seats.slice(0, 50), 'o mesmo estádio a cada visita');
});

test('arquivo do jogador: completo, com todos os movimentos e pesos que somam um', () => {
  const b = readFileSync(new URL('../public/match3d/player.bin', import.meta.url));
  const p = readPlayer(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  for (const name of ['walk', 'jog', 'run', 'sprint', 'back', 'left', 'right', 'idle', 'ready', 'kickR', 'kickL', 'jump', 'catch', 'reach', 'getup', 'wings']) assert.ok(JSON.stringify(p.clips).includes(`"${name}"`), name);
  for (let i = 0; i < p.weight.length; i += 4) assert.equal(p.weight[i]! + p.weight[i + 1]! + p.weight[i + 2]! + p.weight[i + 3]!, 255);
  assert.ok(p.index.every((i) => i < p.position.length / 3));
  assert.ok(p.bone.every((i) => i < p.bones.length));
});

test('queda: o corpo encosta no chão do começo ao fim', () => {
  const b = readFileSync(new URL('../public/match3d/player.bin', import.meta.url)), m = new Motion(readPlayer(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)));
  const still = { dt: 0.02, game: 0.02, vx: 0, vy: 0, bx: 5, by: 0, keeper: false, aim: null };
  for (let at = 0.4; at < 2.2; at += 0.1) { m.reset(); m.step({ ...still, action: { kind: 'fall', at } }); assert.ok(Math.abs(m.lowest()) < 0.03, `${at.toFixed(1)} s: ${m.lowest()}`); }
});

const file = (name: string): ArrayBuffer => { const b = readFileSync(new URL(`../public/match3d/${name}`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
test('corpo: proporção de atleta adulto, conferida em números', () => {
  const p = readPlayer(file('player.bin')), at = (n: string) => p.bones.find((b) => b.name === n)!.at, far = (a: string, b: string) => Math.hypot(...[0, 1, 2].map((k) => at(a)[k]! - at(b)[k]!));
  const near = (what: string, got: number, want: number, give: number) => assert.ok(Math.abs(got - want) <= give, `${what}: ${got.toFixed(3)} m, o certo é ${want} ± ${give}`);
  near('entre os ombros', at('armL')[0]! - at('armR')[0]!, 0.375, 0.02); near('braço', far('armL', 'forearmL'), 0.305, 0.02); near('antebraço', far('forearmL', 'handL'), 0.265, 0.015);
  near('coxa', far('thighL', 'shinL'), 0.44, 0.025); near('canela', far('shinL', 'footL'), 0.435, 0.025); near('altura do quadril', at('thighL')[1]!, 0.93, 0.03);
  // Mão esticada: 19 cm. A envergadura de um adulto fica perto da altura.
  near('envergadura', at('armL')[0]! - at('armR')[0]! + 2 * (far('armL', 'forearmL') + far('forearmL', 'handL') + 0.19), 1.86, 0.05);
});
test('aparência: a inventada é sempre a mesma, a real vale pelo nome e pelo clube, e um só botão desliga todas', () => {
  assert.deepEqual(lookOf('a1'), lookOf('a1'));
  assert.notDeepEqual(lookOf('a1').shape, lookOf('a2').shape);
  const real = { skin: '#101010', hair: '#202020', cut: 'bald', beard: 'full', shape: { noseLong: 0.5 } } as const;
  const known: Portraits = { enabled: true, players: { Um: [{ club: 'A', ...real }], Dois: [{ club: 'A', ...real }, { club: 'B', ...real, skin: '#303030' }] } }, p = (name: string) => ({ playerId: 'a1', name, heightCm: 189 });
  assert.equal(lookFor(p('Um Só'), 'Outro clube', { ...known, players: { 'Um Só': known.players['Um']! } }).skin, '#101010');
  assert.deepEqual(lookFor(p('Um'), 'Outro clube', known).shape, lookOf('a1').shape, 'nome de uma palavra não passa para outro clube');
  assert.deepEqual(lookFor(p('Um Só'), 'Outro clube', { ...known, players: { 'Um Só': [{ ...known.players['Um']![0]!, only: true }] } }).shape, lookOf('a1').shape, 'homônimo conhecido só vale no clube da coleta');
  assert.equal(lookFor(p('Dois'), 'B', known).skin, '#303030');
  assert.deepEqual(lookFor(p('Dois'), 'C', known).shape, lookOf('a1').shape, 'homônimo de outro clube não herda rosto');
  assert.deepEqual(lookFor(p('Um'), 'A', { ...known, enabled: false }).shape, lookOf('a1').shape);
  const heavy = lookFor(p('Dois'), 'C', { ...known, builds: { Dois: [{ club: 'C', kg: 95, cm: 180 }] } });
  assert.ok(heavy.shape['weight']! > 0.5 && heavy.shape['noseLong'] === lookOf('a1').shape['noseLong'], 'o peso só muda o corpo');
  assert.ok(Math.abs(lookFor(p('Um'), 'A', known).height * 1.8 - 1.89) < 1e-9);
});
test('aparência: looks.json só usa medidas, cortes e barbas que existem', () => {
  const measures = readFaces(file('faces.bin')), known = JSON.parse(new TextDecoder().decode(file('looks.json'))) as Portraits;
  for (const [name, all] of Object.entries(known.players)) for (const x of all) {
    assert.ok(x.cut in CUTS, name); assert.match(x.skin + x.hair, /^(#[0-9a-f]{6}){2}$/, name);
    for (const [k, v] of Object.entries(x.shape)) assert.ok(k in measures && Math.abs(v) <= 1, `${name}: ${k} ${v}`);
  }
});
test('escultura: cada um fica diferente, sem ponto perdido, e a costura da textura não abre', () => {
  const asset = readPlayer(file('player.bin')), sculptor = new Sculptor(asset, readFaces(file('faces.bin'))), make = (id: string) => { const p = new Float32Array(asset.vertices * 3), n = new Int8Array(asset.vertices * 3); sculptor.carve(lookOf(id), p, n); return p; };
  const a = make('a1'), b = make('a2');
  assert.deepEqual(make('a1'), a, 'esculpir outro não deixa resto');
  let far = 0;
  for (let i = 0; i < a.length; i++) { assert.ok(Number.isFinite(a[i]!)); far = Math.max(far, Math.abs(a[i]! - asset.position[i]!)); }
  assert.ok(far < 0.15, `ponto andou ${far} m`);
  assert.ok(a.some((v, i) => Math.abs(v - b[i]!) > 0.003));
  const first = new Map<string, number>(); let open = 0;
  const [from, count] = asset.parts['face']!;
  for (const i of new Set(asset.index.subarray(from, from + count))) {
    const at = (p: Float32Array, j: number) => [0, 1, 2].map((k) => p[j * 3 + k]!), key = at(asset.position, i).map((v) => Math.round(v * 20000)).join(), old = first.get(key);
    if (old === undefined) first.set(key, i); else open = Math.max(open, Math.hypot(...at(a, i).map((v, k) => v - at(a, old)[k]!)));
  }
  assert.ok(open < 0.001, `costura abriu ${open} m`);
});

test('comemoração: o autor corre para o canto, os companheiros vão atrás, e ninguém salta de lugar', () => {
  const track = new Track(), men = { 0: [-50, 0], 5: [10, 5], 9: [44, 3], 12: [50, 0] } as Record<number, [number, number]>;
  track.add(frame(0, { men }), 1);
  const m = emptyMoment(); track.sample(0, m);
  const start = revelAt(m, 9, 0, 52.5, 34);
  assert.deepEqual([start.has(0), start.has(12)], [false, false], 'goleiro e adversário ficam');
  assert.deepEqual([start.get(9)!.x, start.get(9)!.y, start.get(5)!.x], [44, 3, 10], 'começa de onde o motor o deixou');
  let was = start;
  for (let t = 0.05; t < 4; t += 0.05) { const now = revelAt(m, 9, t, 52.5, 34); for (const [i, r] of now) { const w = was.get(i)!; assert.ok(Math.hypot(r.x - w.x, r.y - w.y) < 0.6, `${i} em ${t.toFixed(2)} s`); assert.ok(Math.abs(r.x) < 52.5 && Math.abs(r.y) < 34); } was = now; }
  const d = (i: number) => Math.hypot(was.get(i)!.x - was.get(9)!.x, was.get(i)!.y - was.get(9)!.y);
  assert.ok(was.get(9)!.y > 12); assert.ok(d(5) < 36);
});

test('estádio pelas medidas: a lotação do desenho acompanha a capacidade, e cada lado tem os seus anéis', () => {
  const pitch = { length: 105, width: 68 }, none = { outline: null, track: null, stands: null, corners: null, seats: null, sideGap: null, endGap: null };
  for (const capacity of [800, 2500, 8000, 16000, 41000, 78000]) { const { places } = layoutOf(pitch, { name: '', capacity, plan: null }); assert.ok(Math.abs(places - capacity) < Math.max(capacity * 0.03, 350) /* uma fileira */, `${capacity} pedidos, ${places} no desenho`); }
  const side = (tiers: number, roof: 'none' | 'full') => ({ tiers, roof }), venue = { name: '', capacity: 15000, plan: { ...none, outline: 'straight' as const, stands: { main: side(2, 'full'), opposite: side(1, 'none'), left: side(0, 'none'), right: side(1, 'none') } } };
  const land = layoutOf(pitch, venue), seats = seatsOf(land), { inner } = land.opening;
  assert.ok(!seats.some((s) => s.x < -inner.x), 'o lado aberto não tem ninguém');
  const tall = (some: typeof seats) => some.reduce((m, s) => Math.max(m, s.y), 0); assert.ok(tall(seats.filter((s) => s.z < -inner.z)) > tall(seats.filter((s) => s.z > inner.z)) + 5, 'dois anéis de um lado, um do outro');
  // Com pista, a primeira fileira fica mais longe do campo; estádio pela metade tem metade da gente.
  const far = layoutOf(pitch, { ...venue, plan: { ...none, track: true } }); assert.ok(far.opening.inner.x > pitch.length / 2 + 20 && far.lawn.x > pitch.length / 2 + 3 && far.lawn.z > pitch.width / 2 + 3);
  const half = seatsOf(land, 0.5).length / land.places; assert.ok(half > 0.42 && half < 0.58, `${half}`);
});

test('entorno do estádio: nada invade o campo nem a arquibancada, e o contorno afastado fecha a volta', () => {
  const land = layoutOf({ length: 105, width: 68 }, { name: '', capacity: 9000, plan: null }), ring = land.bowl.ring(20, 3), { inner } = land.opening;
  const off = (x: number, z: number) => { const [a, b] = [Math.abs(x) - inner.x + inner.r, Math.abs(z) - inner.z + inner.r]; return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - inner.r; };
  assert.deepEqual(ring.at(-1)![1], ring[0]![0]);
  for (const [a, b] of ring) { assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 6); assert.ok(Math.abs(off(a[0], a[1]) - 20) < 0.01, `${off(a[0], a[1])}`); }
  let some = 0;
  town(land, new Texture(), new Texture(), new Texture(), new Texture()).traverse((o) => { if (!(o instanceof InstancedMesh) || o.parent?.name === 'shade') return; const m = new Matrix4(), p = new Vector3(); for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); p.setFromMatrixPosition(m); some++; const away = off(p.x, p.z); assert.ok(away > 1, `${p.x} ${p.z}`); } });
  assert.ok(some > 500);
});

test('a ficha de um estádio real pode vir pela metade: o que falta sai do tamanho', () => {
  const pitch = { length: 105, width: 68 }, open = { outline: null, track: null, corners: null, stands: null };
  // Só o número de anéis de três lados é conhecido, como na página da Bombonera.
  const three = layoutOf(pitch, { name: 'a', capacity: 54000, plan: { ...open, outline: 'rounded', track: false, stands: { main: { tiers: null, roof: null }, opposite: { tiers: 3, roof: null }, left: { tiers: 3, roof: null }, right: { tiers: 3, roof: null } } } });
  assert.deepEqual([1, 3, 5, 7].map((i) => three.parts[i]!.tiers), [3, 3, 2, 3]);
  // Só um lado com cobertura conhecida; zero anel é lado sem arquibancada, não lado desconhecido.
  const one = layoutOf(pitch, { name: 'b', capacity: 12000, plan: { ...open, corners: 'open', stands: { main: { tiers: null, roof: 'none' }, left: { tiers: 0, roof: 'none' }, right: null } } });
  assert.equal(one.parts[5]!.roof, null); assert.equal(one.parts[3]!.tiers, 0); assert.ok(one.parts[7]!.tiers > 0 && one.parts[1]!.tiers > 0);
  // Pista sem mais nada: um anel, coberto só na tribuna principal.
  const run = layoutOf(pitch, { name: 'c', capacity: 42000, plan: { ...open, track: true } });
  assert.ok(run.track); assert.ok(run.parts.every((q) => q.tiers <= 1)); assert.ok(run.parts[5]!.roof && !run.parts[1]!.roof); assert.ok(run.places > 36000, `${run.places}`);
});

test('repetição pula a espera da bola parada, e nunca um lance, um aviso ou a disputa de pênaltis', () => {
  const e = (tick: number, type: string) => ({ tick, type });
  assert.equal(skipTo([], 1000, null), null, 'bola rolando');
  assert.equal(skipTo([], 1000, 2000), 1850, 'volta três segundos antes da cobrança');
  assert.equal(skipTo([], 1800, 2000), null, 'falta pouco');
  assert.equal(skipTo([e(900, 'foul')], 1000, 2000), null, 'o aviso ainda está na tela');
  assert.equal(skipTo([e(700, 'foul'), e(1500, 'yellow_card')], 1000, 2000), 1450, 'para antes do cartão');
  assert.equal(skipTo([e(100, 'shootout_started')], 1000, 2000), null);
});

test('ao vivo, bola parada mostra o último lance em câmera lenta, e qualquer novidade interrompe', () => {
  const e = (tick: number, type: string) => ({ tick, type, side: 'home' as const, detail: '' }), list = [e(1000, 'shot'), e(1050, 'goal_kick')];
  assert.equal(recapOf(list, 1300, null), null, 'bola rolando');
  assert.equal(recapOf(list, 1200, 1050), null, 'primeiro se vê o jogo parar');
  assert.equal(recapOf(list, 1225, 1050), 850); assert.equal(recapOf(list, 1425, 1050), 950, 'metade da velocidade');
  assert.equal(recapOf(list, 1650, 1050), null, 'volta ao vivo depois do lance');
  assert.equal(recapOf([...list, e(1300, 'yellow_card')], 1310, 1050), null);
  assert.equal(recapOf([e(1000, 'shot'), e(1010, 'penalty')], 1300, 1010), null);
  assert.equal(recapOf([e(1000, 'shot'), e(1010, 'goal')], 1300, 1010), null, 'o gol tem repetição própria');
  assert.equal(recapOf([e(100, 'shot'), e(1050, 'throw_in')], 1300, 1050), null, 'lance antigo demais');
});

test('posse: vale o último toque, não quem está perto, e o passe deixa a bola sem dono', () => {
  const track = new Track(), m = emptyMoment(), at = (i: number, vx: number, rival: number) => ({ ball: [i * 0.08, 0, 0.11] as [number, number, number], speed: [vx, 0, 0] as [number, number, number], men: { 9: [i * 0.08 - 0.7, 0] as [number, number], 15: [rival, 0.3] as [number, number] } });
  // O 9 empurra a bola de leve; o rival 15 chega mais perto dela sem tocar; depois sai um passe forte.
  track.add(join(frame(0, at(0, 2, 9)), frame(2, at(1, 3, 9)), frame(4, at(2, 3, 0.3)), frame(6, at(3, 3, 0.35)), frame(8, { ...at(4, 15, 9), ball: [0.6, 0, 0.11] }), frame(10, { ...at(5, 15, 9), ball: [1.2, 0, 0.11] })), 6);
  assert.deepEqual(track.touches.map((t) => [t.player, t.kind, t.strike !== null]), [[9, 'foot', false], [9, 'foot', true]]);
  assert.deepEqual(track.strikes.length, 1, 'conduzir não é chutar');
  const who = (tick: number) => { track.sample(tick, m); return holder(track, m); };
  assert.equal(who(0), -1); assert.equal(who(5), 9); assert.equal(who(10), -1);
});

test('toque: o corpo se aproxima e o pé chega na bola que o motor deixou a quase um metro', () => {
  const track = new Track(), m = emptyMoment(), men = (x: number) => ({ 9: [x, 0] as [number, number] }), a = readPlayer(file('player.bin')), body = new Motion(a), lean = new Lean();
  const frames = Array.from({ length: 41 }, (_, i) => frame(i * 2, { ball: [0.9 + i * 0.12, 0.1, 0.11], speed: [i < 20 ? 2.5 : 4, 0, 0], men: men(i * 0.12) }));
  track.add(join(...frames), 41);
  const t = track.touches[0]!; assert.equal(track.touches.length, 1); assert.ok(Math.abs(t.rx - 0.9) < 0.02);
  for (let tick = 0; tick <= t.at; tick++) {
    track.sample(tick, m); lean.step(m, 9, reaches(track, tick).get(9), 0.02);
    const p = m.players[9]!; body.step({ dt: 0.02, game: 0.02, vx: 3, vy: 0, bx: m.ball.x - p.x - lean.x, by: m.ball.y - p.y - lean.y, keeper: false, action: null, aim: null, foot: lean.foot, sx: lean.vx, sy: lean.vy });
  }
  assert.ok(lean.x > 0.25 && lean.x < 0.6, `corpo foi ${lean.x}`);
  const ahead = m.ball.x - m.players[9]!.x - lean.x, { L, R } = body.ankles(), gap = Math.min(...[L, R].map((k) => Math.hypot(ahead - k[2], k[1] - 0.11)));
  assert.ok(gap < 0.33, `tornozelo a ${gap} m do meio da bola: bico encostado`);
  for (let i = 0; i < body.quat.length; i += 4) assert.ok(Math.abs(Math.hypot(...body.quat.slice(i, i + 4)) - 1) < 1e-3);
  // Longe de qualquer toque, ninguém sai do lugar.
  assert.equal(reaches(track, t.at + 60).size, 0);
});

test('lateral: a bola sai das mãos, sem virar chute', () => {
  const track = new Track(), m = emptyMoment(), men = { 9: [0, 0.2] as [number, number] }, wait = (t: number) => { const f = frame(t, { men, ball: [0, 0, 0.11] }); f[216] = 1; f[217] = 1; return f; };
  track.add(join(wait(0), wait(2), frame(4, { men, ball: [0.2, -0.3, 1.9], speed: [6, -9, 2] }), frame(6, { men, ball: [0.4, -0.7, 2], speed: [6, -9, 1.6] })), 4);
  assert.deepEqual(track.strikes.map((s) => s.kind), ['hands']); assert.equal(reaches(track, 3).size, 0);
  track.sample(5, m); assert.equal(new Actions(track).read(m, 1)[9]!.action?.kind, 'throw');
  assert.deepEqual(cuesBetween([], track.strikes, 0, 6), []);
});

test('passada: o pé de apoio não escorrega no gramado, de frente, de lado nem de costas', () => {
  const a = readPlayer(file('player.bin')), dt = 1 / 60;
  for (const id of ['a', 'b', 'c', 'd']) for (const [v, bx, by] of [[1.2, 50, 0], [2, 50, 0], [3, 50, 0], [5, 50, 0], [7, 50, 0], [1.2, 0, 50], [2, 0, 50], [1.2, -50, 0]] as const) {
    const m = new Motion(a), slips: number[] = []; let px = 0, was: number[][] | null = null; m.manner = mannerOf(id);
    for (let i = 0; i < 400; i++) {
      px += v * dt; m.step({ dt, game: dt, vx: v, vy: 0, bx, by, px, py: 0, keeper: bx !== 50, action: null, aim: null });
      const { L, R } = m.ankles(), h = m.heading, now = [L, R].map((k) => [px + k[2] * Math.sin(h) + k[0] * Math.cos(h), -k[2] * Math.cos(h) + k[0] * Math.sin(h), k[1]]);
      if (was && i > 100) slips.push(Math.min(...now.map((k, n) => Math.hypot(k[0]! - was![n]![0]!, k[1]! - was![n]![1]!) / dt)));
      was = now;
    }
    slips.sort((p, q) => p - q);
    // Correndo, perto de metade dos quadros tem os dois pés no ar: vale o terço em que um deles está firme.
    const firm = slips[Math.floor(slips.length * 0.35)]!; assert.ok(firm < 0.05, `a ${v} m/s o pé mais firme anda a ${firm} m/s`);
  }
});

test('bola alta: domínio no peito e cabeçada têm gesto próprio, com ou sem força', () => {
  const at = (z: number) => { const t = new Track(), men = { 9: [0.4, 0] as [number, number] }, m = emptyMoment(); t.add(join(frame(0, { men, ball: [0, 0, z], speed: [4, 0, -1] }), frame(2, { men, ball: [0.1, 0, z], speed: [1, 0, -1] })), 2); t.sample(1, m); return new Actions(t).read(m, 1)[9]!.action?.kind; };
  assert.equal(at(1.2), 'chest'); assert.equal(at(1.9), 'head'); assert.equal(at(0.11), undefined);
});

test('ao vivo em rede ruim: o relógio ganha folga e a imagem deixa de parar', () => {
  // Pacotes a cada 0,1 s que às vezes atrasam 0,7 s: quanto tempo a imagem fica parada em cada minuto.
  const c = new Clock(), stuck: number[] = [0, 0]; let last = 100; c.tick = 75;
  for (let i = 0; i < 60 * 120; i++) {
    const t = i / 60, late = t % 5 < 0.7 ? Math.floor(t / 5) * 5 : t; last = Math.max(last, 100 + Math.floor(late * 10) * 5);
    const was = c.tick; c.follow(1 / 60, 1, last); if (c.tick === was) stuck[t < 60 ? 0 : 1]! += 1 / 60;
  }
  assert.ok(stuck[1]! < 0.5, `parada por ${stuck[1]} s no segundo minuto`); assert.ok(c.delay <= Clock.MOST);
});

test('estádio: lado sem número de anéis acompanha os outros, e canto aberto não encolhe a arquibancada', () => {
  const pitch = { length: 105, width: 68 }, side = (tiers: number | null) => ({ tiers, roof: 'full' as const });
  const plan = (corners: 'open' | 'closed', track: boolean, main: number | null) => ({ outline: null, track, corners, stands: { main: side(main), opposite: side(3), left: side(3), right: side(3) }, seats: null, sideGap: null, endGap: null });
  assert.equal(layoutOf(pitch, { name: 'A', capacity: 80000, plan: plan('closed', false, null) }).parts[5]!.tiers, 3);
  const open = layoutOf(pitch, { name: 'B', capacity: 45000, plan: plan('open', true, null) });
  assert.ok(Math.abs(open.places / 45000 - 1) < 0.08, String(open.places));
});

test('quem protege a bola abre o braço para o lado do rival e abaixa o corpo', () => {
  const file = readFileSync(new URL('../public/match3d/player.bin', import.meta.url)), player = readPlayer(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
  const pose = (guard: { x: number; y: number; w: number } | null) => { const m = new Motion(player); for (let i = 0; i < 40; i++) m.step({ dt: 1 / 60, game: 1 / 60, vx: 0, vy: 0, bx: 0, by: -1, keeper: false, action: null, aim: null, px: 0, py: 0, guard }); return m; };
  const free = pose(null), left = pose({ x: 1, y: 0, w: 1 }), right = pose({ x: -1, y: 0, w: 1 }), arm = (m: Motion, n: string) => { const i = player.bones.findIndex((b) => b.name === n) * 4; return [...m.quat.slice(i, i + 4)]; };
  const moved = (m: Motion, n: string) => 1 - Math.abs(arm(m, n).reduce((t, x, k) => t + x * arm(free, n)[k]!, 0));
  assert.ok(left.hips[1]! < free.hips[1]! - 0.02);
  assert.ok(moved(left, 'armL') + moved(left, 'armR') > 0.02 && moved(right, 'armL') + moved(right, 'armR') > 0.02);
  assert.ok((moved(left, 'armL') > moved(left, 'armR')) !== (moved(right, 'armL') > moved(right, 'armR')), 'cada lado usa um braço');
});

test('giro parado: os pés pisam de novo em vez de escorregar, um de cada vez', () => {
  const file = readFileSync(new URL('../public/match3d/player.bin', import.meta.url)), m = new Motion(readPlayer(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)));
  const spot = (n: 'L' | 'R') => { const a = m.ankles()[n], h = m.heading; return { x: a[2] * Math.sin(h) + a[0] * Math.cos(h), y: -a[2] * Math.cos(h) + a[0] * Math.sin(h), z: a[1] }; };
  let was = { L: spot('L'), R: spot('R') }, slid = 0, lifted = 0, both = 0;
  for (let i = 0; i < 240; i++) {
    const back = i > 60; m.step({ dt: 1 / 60, game: 1 / 60, vx: 0, vy: 0, bx: 0, by: back ? 10 : -10, keeper: false, action: null, aim: null, px: 0, py: 0 });
    const now = { L: spot('L'), R: spot('R') }; if (i > 50) { const up = { L: now.L.z > 0.14, R: now.R.z > 0.14 }; for (const n of ['L', 'R'] as const) { if (up[n]) lifted += 1; else slid += Math.hypot(now[n].x - was[n].x, now[n].y - was[n].y); } if (up.L && up.R) both += 1; }
    was = now;
  }
  assert.ok(lifted > 8, `os pés saíram do chão em ${lifted} quadros`); assert.equal(both, 0); assert.ok(slid < 0.45, `escorregou ${slid.toFixed(2)} m`);
});

const dummy = () => { const file = readFileSync(new URL('../public/match3d/player.bin', import.meta.url)); return new Motion(readPlayer(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength))); };
test('domínio na coxa: o joelho sobe até a bola e a outra perna fica no chão', () => {
  const m = dummy(), step = (w: number) => m.step({ dt: 1 / 60, game: 1 / 60, vx: 0, vy: 0, bx: 0.1, by: -0.35, keeper: false, action: null, aim: null, px: 0, py: 0, foot: { x: 0.1, y: -0.35, z: 0.9, w, key: 1, thigh: true } });
  for (let i = 0; i < 40; i++) step(Math.min(1, i / 10));
  const knees = ['shinL', 'shinR'].map((n) => m.joint(n)[1]).sort((a, b) => a - b), feet = Object.values(m.ankles()).map((a) => a[1]).sort((a, b) => a - b);
  assert.ok(knees[1]! > 0.68, `joelho a ${knees[1]!.toFixed(2)} m`); assert.ok(feet[0]! < 0.13 && feet[1]! > 0.2);
});
test('defesa: no instante em que a bola chega, as luvas estão nela', () => {
  for (const [side, z] of [[1, 0.3], [-1, 0.3], [1, 1.2], [-1, 2]] as const) {
    const m = dummy(), px = -50, ball = { x: -49.4, y: side * 1.4, z, miss: false };
    for (let i = -40; i <= 0; i++) m.step({ dt: 1 / 60, game: 1 / 60, vx: 0, vy: 0, bx: ball.x - px, by: ball.y, keeper: true, action: { kind: 'dive', at: i / 60, side, ball }, aim: null, px, py: 0 });
    const lean = Math.sin(m.roll), h = m.heading, left = lean * 0.85 + m.shift[0], gap = Math.min(...['handL', 'handR'].map((n) => { const [a, b, c] = m.joint(n), l = a * Math.cos(m.roll) - b * lean + left, up = a * lean + b * Math.cos(m.roll) + Math.abs(lean) * 0.16 + m.lift, f = c + m.shift[1]; return Math.hypot(px + l * Math.cos(h) + f * Math.sin(h) - ball.x, l * Math.sin(h) - f * Math.cos(h) - ball.y, up - z); }));
    assert.ok(gap < 0.25, `bola a ${z} m do chão: luva a ${gap.toFixed(2)} m`);
  }
});

test('quadro novo: quem tocou e quem é o dono vêm do motor, e não de quem está mais perto', () => {
  const size = 16 + PLAYERS * 9 + 10, count = 6, bytes = new Uint8Array(size * count);
  for (let i = 0; i < count; i++) {
    const v = new DataView(bytes.buffer, i * size, size), end = size - 10; v.setUint32(0, i * 2, true); v.setInt16(10, 300 + (i > 2 ? 200 : 0), true);
    // O 4 está colado na bola, mas quem tocou foi o 7.
    for (let p = 0; p < PLAYERS; p++) { v.setUint8(16 + p * 9, p); v.setInt16(17 + p * 9, p === 4 ? 10 : p === 7 ? 80 : 3000, true); }
    v.setUint8(end + 4, 255); v.setUint8(end + 5, 255); v.setUint8(end + 6, 255); v.setUint8(end + 7, i > 2 ? 7 : 255); v.setUint8(end + 8, i > 2 ? 7 : 255); v.setUint8(end + 9, i > 2 ? 5 : 0);
  }
  const track = new Track(), m = emptyMoment(); track.add(bytes, count);
  assert.equal(track.sample(8, m), true); assert.equal(m.owner, 7); assert.equal(holder(track, m), 7);
  track.sample(2, m); assert.equal(m.owner, -1); assert.equal(holder(track, m), -1);
});

test('escanteio: o assistente daquele lado sai de cima de quem cobra', () => {
  const m = emptyMoment(), L = 52.5, W = 34, at = (phase: number) => { const o = new Officials(); m.phase = phase; m.restart = RESTART.corner; Object.assign(m.ball, { x: L, y: -W, z: 0 }); o.step(m, [], 0, L, W); return o.men[1]; };
  assert.equal(at(PHASE.play).x, L); assert.ok(at(PHASE.restart).x > L + 3);
});

test('bola parada: o anel fica com quem vai cobrar, e não com quem fez a falta ao lado', () => {
  const size = 16 + PLAYERS * 9 + 10, count = 2, bytes = new Uint8Array(size * count);
  for (let i = 0; i < count; i++) {
    const v = new DataView(bytes.buffer, i * size, size), end = size - 10; v.setUint32(0, i * 2, true);
    // O 4 fez a falta e está ao lado da bola; o 18 vai cobrar: longe no primeiro quadro, junto dela no segundo.
    for (let p = 0; p < PLAYERS; p++) { v.setUint8(16 + p * 9, p); v.setInt16(17 + p * 9, p === 4 ? 30 : p === 18 ? (i ? 90 : 900) : 3000, true); }
    v.setUint8(end + 2, PHASE.restart); v.setUint8(end + 3, RESTART.direct); v.setUint8(end + 4, 255); v.setUint8(end + 5, 255); v.setUint8(end + 6, 255); v.setUint8(end + 7, 18); v.setUint8(end + 8, 255);
  }
  const track = new Track(), m = emptyMoment(); track.add(bytes, count);
  assert.ok(track.sample(0, m)); assert.equal(holder(track, m), -1);
  assert.ok(track.sample(2, m)); assert.equal(holder(track, m), 18);
});

test('estádio: a arquibancada acompanha o muro verdadeiro, lado a lado, e a cabine fica dentro dele', () => {
  const pitch = { length: 105, width: 68 }, all = { tiers: 3, roof: 'none' as const }, plan = { outline: 'rounded' as const, track: false, corners: 'closed' as const, stands: { main: all, opposite: all, left: all, right: all } };
  const wall = [[95, 50], [-95, 50], [-95, -80], [95, -80]] as const, venue = { name: 'Muro', capacity: 54000, plan }, land = layoutOf(pitch, { ...venue, wall }), old = layoutOf(pitch, venue);
  const edge = (o: typeof land, k: number) => { const p = o.bowl.parts[k]!; return o.bowl.at(p.from + p.long / 2, o.parts[k]!.end); };
  assert.ok(Math.abs(edge(land, 1)[1] - 78.5) < 1.5, `câmera ${edge(land, 1)[1]}`); assert.ok(edge(land, 5)[1] > -55 && edge(land, 5)[1] < -46, `bancos ${edge(land, 5)[1]}`);
  assert.ok(Math.abs(edge(land, 7)[0] - 93.5) < 1.5); assert.ok(land.desk.z < 80); assert.equal(land.places, old.places);
  // Muro que não serve (curto demais) não muda nada.
  assert.deepEqual(edge(layoutOf(pitch, { ...venue, wall: [[0, 0]] }), 1), edge(old, 1));
});

test('finta: o corpo ameaça para um lado, sai para o outro e volta ao normal', () => {
  const lean = (dir: number, end: number) => {
    const m = new Motion(readPlayer(file('player.bin')));
    for (let at = -1; at <= end + 1e-6; at += 0.02) m.step({ dt: 0.02, game: 0.02, vx: 4, vy: 0, bx: 0.5, by: 0, keeper: false, action: null, aim: null, feint: Math.abs(at) < 0.45 ? { dir, at } : null });
    return m.tilt;
  };
  // Inclinação negativa é para a esquerda.
  assert.ok(lean(1, -0.16) > 0.12, 'antes do toque, para o lado contrário'); assert.ok(lean(1, 0.14) < -0.1, 'depois, para o lado do corte');
  assert.ok(Math.abs(lean(1, -0.16) + lean(-1, -0.16)) < 0.02, 'os dois lados iguais'); assert.ok(Math.abs(lean(1, 0.6)) < 0.03);
});

test('jeito próprio: o mesmo jogador corre igual em toda partida, e dois jogadores correm diferente', () => {
  const ids = Array.from({ length: 200 }, (_, i) => `jogador-${i}`), all = ids.map((id) => mannerOf(id));
  assert.deepEqual(all, ids.map((id) => mannerOf(id)));
  for (const key of ['own', 'wide', 'elbow', 'trunk', 'twist', 'bounce'] as const) { const v = all.map((m) => m[key]).sort((a, b) => a - b); assert.ok(v[150]! - v[50]! > 0.15, `${key}: ${v[50]} a ${v[150]}`); assert.ok(v[0]! >= -1 && v[199]! <= 1); }
  assert.ok(mannerOf('x', 168).quick > mannerOf('x', 195).quick, 'baixo dá passadas mais rápidas');
});
test('fôlego: pique cansa, andar recupera, e nunca sai de 0 a 1', () => {
  let f = 0; for (let i = 0; i < 6; i++) f = breathe(f, 7.5, 1); assert.ok(f > 0.5, `${f}`);
  const tired = f; for (let i = 0; i < 20; i++) f = breathe(f, 1, 1); assert.ok(f < tired && f > 0, `${f}`);
  for (let i = 0; i < 500; i++) f = breathe(f, 0, 1); assert.equal(f, 0); for (let i = 0; i < 500; i++) f = breathe(f, 9, 1); assert.equal(f, 1);
});

test('carrinho e queda: o motor diz quem está no chão, e o corpo fica no gramado até se levantar', () => {
  const size = 227, n = 60, bytes = new Uint8Array(size * n), v = new DataView(bytes.buffer);
  for (let f = 0; f < n; f++) {
    const o = f * size; v.setUint32(o, f * 2, true); v.setInt16(o + 4, 100, true);
    for (let p = 0; p < 22; p++) { v.setUint8(o + 16 + p * 9, p % 11); v.setInt16(o + 17 + p * 9, p === 14 ? 0 : p === 3 ? 120 : 3000, true); }
    v.setUint8(o + 218, 255); v.setUint8(o + 219, 255); v.setUint8(o + 220, 63); v.setUint8(o + 221, 3); v.setUint8(o + 222, 3);
    const down = (f >= 20 && f < 34 ? 1 << 14 : 0) | (f >= 22 && f < 47 ? 1 << 3 : 0); v.setUint8(o + 224, down & 255); v.setUint8(o + 225, (down >> 8) & 255);
  }
  const track = new Track(); track.add(bytes, n); assert.ok(track.told);
  const d = track.downs(60); assert.deepEqual(d.map((x) => [x.player, x.from, x.to, x.slide]), [[14, 40, 68, true], [3, 44, null, false]]);
  assert.equal(track.downs(20).length, 0); assert.equal(track.downs(80).find((x) => x.player === 3)!.to, 94);
  const b = readFileSync(new URL('../public/match3d/player.bin', import.meta.url)), m = new Motion(readPlayer(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))); let low = 9;
  for (let t = -0.4; t < 1.8; t += 0.02) {
    m.step({ dt: 0.02, game: 0.02, vx: 1, vy: 0, bx: 1, by: 0, keeper: false, action: { kind: 'slide', at: t, long: 0.56, left: true }, aim: { x: 1, y: 0 } });
    const hip = m.joint('hips')[1]; low = Math.min(low, hip); if (t > -0.1) assert.ok(Math.abs(m.lowest()) < 0.05, `${t.toFixed(2)}: ${m.lowest()}`);
  }
  assert.ok(low < 0.35, `quadril a ${low}`);
});

test('goleiro atento: com a bola perto ele se abaixa de luvas à frente, com os pés no gramado; longe, relaxa', () => {
  const b = readFileSync(new URL('../public/match3d/player.bin', import.meta.url)), a = readPlayer(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const at = (bx: number) => { const m = new Motion(a); for (let i = 0; i < 100; i++) m.step({ dt: 0.02, game: 0.02, vx: 0, vy: 0, bx, by: 0, keeper: true, action: null, aim: null }); return m; };
  const near = at(12), far = at(60);
  assert.ok(near.joint('hips')[1] < far.joint('hips')[1] - 0.04, 'quadril mais baixo'); assert.ok(near.joint('handL')[2] > far.joint('handL')[2] + 0.2, 'luvas à frente');
  assert.ok(Math.abs(near.lowest()) < 0.03, `pés a ${near.lowest()}`);
});

test('barreira: quem está ombro a ombro à distância da regra junta as mãos e salta com a cobrança; o resto, não', () => {
  const m = emptyMoment(); m.ball.x = 20; m.ball.y = 0;
  m.players.forEach((p, i) => { p.on = true; p.x = -30 + i; p.y = i % 2 ? 25 : -25; });
  Object.assign(m.players[5]!, { x: 19.6, y: 0 }); // quem cobra
  [14, 15, 16].forEach((i, k) => Object.assign(m.players[i]!, { x: 29.5, y: (k - 1) * 0.7 }));
  Object.assign(m.players[17]!, { x: 20, y: 9.5 }); // à mesma distância, sozinho
  assert.deepEqual(wallOf(m), [14, 15, 16]);
  const b = readFileSync(new URL('../public/match3d/player.bin', import.meta.url)), a = readPlayer(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const at = (id: string, wall: number) => { const x = new Motion(a); x.manner = mannerOf(id); for (let i = 0; i < 60; i++) x.step({ dt: 0.02, game: 0.02, vx: 0, vy: 0, bx: 9.5, by: 0, keeper: false, action: null, aim: null, wall }); return x; };
  const peaks = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => {
    const wait = at(id, -9), hands = wait.joint('handL'), other = wait.joint('handR');
    assert.ok(Math.hypot(hands[0] - other[0], hands[1] - other[1], hands[2] - other[2]) < 0.25, 'mãos juntas');
    assert.ok(Math.abs(wait.lowest()) < 0.04, `pés a ${wait.lowest()} esperando`);
    return [0.2, 0.3, 0.4, 0.5, 0.6].map((t) => ({ t, high: at(id, t).lowest() })).reduce((x, y) => (y.high > x.high ? y : x));
  });
  for (const p of peaks) assert.ok(p.high > 0.08, `salto de ${p.high}`);
  assert.ok(Math.max(...peaks.map((p) => p.high)) - Math.min(...peaks.map((p) => p.high)) > 0.03, 'ninguém salta igual');
});

test('carrinho recebido de pé: quem corre pula a perna do rival e volta ao gramado; quem está devagar tropeça', () => {
  // O 14 dá o carrinho no 3, que tinha a bola; `pace` é a velocidade de quem leva, em cm por segundo.
  const acts = (pace: number, far = 0) => {
    const size = 227, n = 60, bytes = new Uint8Array(size * n), v = new DataView(bytes.buffer);
    for (let f = 0; f < n; f++) {
      const o = f * size, x = Math.round((f - 26) * pace * 0.04); v.setUint32(o, f * 2, true); v.setInt16(o + 4, x + 30, true);
      for (let p = 0; p < 22; p++) { v.setUint8(o + 16 + p * 9, p % 11); v.setInt16(o + 17 + p * 9, p === 3 ? x : p === 14 ? 0 : 3000, true); v.setInt16(o + 19 + p * 9, p === 14 ? 50 + far : 0, true); }
      v.setInt16(o + 16 + 3 * 9 + 5, pace, true);
      v.setUint8(o + 218, 255); v.setUint8(o + 219, 255); v.setUint8(o + 220, 63); v.setUint8(o + 221, 3); v.setUint8(o + 222, 3); v.setUint8(o + 223, f < 5 ? 0 : 5);
      if (f >= 20 && f < 34) v.setUint8(o + 225, (1 << 14) >> 8);
    }
    const track = new Track(); track.add(bytes, n); const a = new Actions(track), m = emptyMoment(), seen: boolean[] = [];
    for (let t = 30; t < 90; t++) { track.sample(t, m); const d = a.read(m, 1); d.forEach((x, i) => { if (x.dodge) { assert.equal(i, 3); seen.push(x.dodge.trip); } }); }
    return seen;
  };
  const run = acts(500), slow = acts(100);
  assert.ok(run.length > 20 && run.every((x) => !x), 'pula'); assert.ok(slow.length > 20 && slow.every((x) => x), 'tropeça');
  assert.equal(acts(500, 250).length, 0, 'longe do carrinho ninguém pula');
  const b = readFileSync(new URL('../public/match3d/player.bin', import.meta.url)), a = readPlayer(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  for (const id of ['a', 'b', 'c', 'd']) for (const trip of [false, true]) {
    const m = new Motion(a); m.manner = mannerOf(id); let px = 0, top = -9, deep = 9;
    for (let i = 0; i < 100; i++) { const v = trip ? 1 : 5; px += v * 0.02; m.step({ dt: 0.02, game: 0.02, vx: v, vy: 0, bx: 1, by: 0, px, py: 0, keeper: false, action: null, aim: null, ...(i > 30 && { dodge: { at: (i - 50) * 0.02, trip } }) }); if (i > 30) { top = Math.max(top, m.lowest()); deep = Math.min(deep, m.lowest()); } }
    assert.ok(deep > -0.06, `${id} ${trip}: entrou ${deep} no chão`);
    if (!trip) assert.ok(top > 0.15 && top < 0.6, `${id}: pulou ${top}`); else assert.ok(top < 0.12, `${id}: tropeçou a ${top}`);
  }
});

test('torcida: levanta com o time no ataque, e mais do que a do rival', async () => {
  const { heatOf } = await import('../src/match3d/crowd.ts');
  assert.deepEqual(heatOf(0, 105, -1), [0, 0]);
  const [home, away] = heatOf(48, 105, -1); assert.ok(home > away && away > 0);
  const [other, theirs] = heatOf(-48, 105, -1); assert.ok(theirs > other);
  assert.deepEqual(heatOf(48, 105, 1), [other, theirs], 'no segundo tempo, com os lados trocados');
});

test('carrinho: quem está de pé sai de cima das pernas de quem está no chão, e só dele', () => {
  const m = emptyMoment(), down = { player: 14, from: 100, to: null, slide: true, rx: 1, ry: 0 };
  const track = { downs: () => [down] } as unknown as Track;
  m.tick = 110; m.phase = 0; for (const p of m.players) { p.on = true; p.x = 40; p.y = 30; }
  Object.assign(m.players[14]!, { x: 0, y: 0 }); Object.assign(m.players[3]!, { x: 0.5, y: 0.1 }); Object.assign(m.players[4]!, { x: 0.5, y: -0.1 }); Object.assign(m.players[5]!, { x: 0.5, y: 0.9 });
  const out = asides(track, m, new Map());
  assert.ok(out.get(3)!.y > 0.3 && Math.abs(out.get(3)!.x) < 1e-9, 'sai para o lado em que já estava');
  assert.ok(out.get(4)!.y < -0.3); assert.deepEqual([...out.keys()].sort(), [3, 4]);
  m.phase = 1; assert.equal(asides(track, m, new Map()).size, 0, 'bola parada não mexe em ninguém');
});

test('estádio oval com cobertura só nos lados: ela segue pela curva até o meio de cada canto', () => {
  const side = (roof: 'full' | 'none') => ({ tiers: 2, roof }), at = (outline: 'oval' | 'rounded') => layoutOf({ length: 105, width: 68 }, { name: '', capacity: 54000, plan: { outline, track: null, corners: 'closed', stands: { main: side('full'), opposite: side('full'), left: side('none'), right: side('none') } } }).parts;
  const oval = at('oval');
  assert.deepEqual([0, 2, 4, 6].map((i) => { const b = oval[i]!.brim!; return b.b - b.a; }), [0.5, 0.5, 0.5, 0.5]);
  assert.deepEqual([1, 5].map((i) => oval[i]!.roof !== null), [true, true]); assert.equal(oval[3]!.roof, null);
  assert.ok(at('rounded').every((p) => !p.brim), 'canto fechado curto não muda');
});

test('fora de jogo, a camisa do clube nunca perde o desenho, e a do goleiro se distingue dela', () => {
  for (let i = 0; i < 400; i++) {
    const c = { name: `Clube ${i}` }, own = identityOf(c).wear, k = kitOf(c);
    assert.deepEqual([k.home.shirt, k.home.trim, PATTERNS[k.home.pattern]], [own.main, own.second, own.pattern], c.name);
    assert.ok(apart(k.keeper.shirt, own.main) > 150, `${c.name}: ${k.keeper.shirt} e ${own.main}`);
  }
});

test('clube com cores conhecidas veste o desenho tradicional ou camisa lisa, nunca um sorteio', () => {
  const worn = (name: string, main: string, second: string) => { const { shirt, pattern } = kitOf({ name, colours: { main, second } }).home; return [shirt, PATTERNS[pattern]]; };
  assert.deepEqual(worn('Flamengo', '#C8102E', '#111111'), ['#C8102E', 'hoops']);
  assert.deepEqual(worn('Vasco da Gama', '#111111', '#FFFFFF'), ['#111111', 'sash']);
  assert.deepEqual(worn('Corinthians', '#111111', '#FFFFFF'), ['#FFFFFF', 'plain']);
  assert.deepEqual(worn('Bahia', '#0B4EA2', '#E30613'), ['#FFFFFF', 'plain']);
  assert.deepEqual(worn('AC Milan', '#D0021B', '#111111'), ['#D0021B', 'stripes']);
  assert.deepEqual(worn('Boca Juniors', '#000080', '#D4AF37'), ['#000080', 'band']);
  assert.deepEqual(worn('Barcelona', '#05003B', '#7A1022'), ['#05003B', 'stripes']);
  // O homônimo de Guayaquil não herda as listras do espanhol.
  assert.deepEqual(worn('Barcelona', '#FFF200', '#D0021B'), ['#FFF200', 'plain']);
  assert.deepEqual(worn('Athletico Paranaense', '#C8102E', '#111111'), ['#111111', 'sash']);
  assert.deepEqual(worn('CRB', '#D2122E', '#FFFFFF'), ['#FFFFFF', 'band']);
  assert.deepEqual(worn('Palmeiras', '#006437', '#FFFFFF'), ['#006437', 'plain']);
  for (let i = 0; i < 100; i++) assert.equal(worn(`Clube ${i}`, '#0b3d91', '#ffffff')[1], 'plain');
});

test('bola parada: o cobrador recua, corre meio segundo antes da cobrança e chega na bola a tempo', () => {
  const m = emptyMoment(); let end: number | null = null, from: number | null = 0;
  const track = { settled: () => from, resumes: () => end } as unknown as Track, away = (tick: number) => { m.tick = tick; const r = runup(track, m)!; return Math.hypot(r.x, r.y); };
  for (const p of m.players) p.on = true;
  Object.assign(m, { phase: 1, restart: 5, owner: 9 }); Object.assign(m.ball, { x: 20, y: 5 }); m.players[0]!.x = -48;
  assert.equal(away(20), 0, 'primeiro ajeita a bola'); assert.ok(away(400) > 1.9);
  assert.ok(runup(track, m)!.x < 0, 'recua para longe do gol que ataca');
  end = 1000; assert.ok(away(972) > 1.9); assert.ok(away(985) < away(975)); assert.equal(away(996), 0);
  let last = away(960); for (let t = 961; t <= 1000; t++) { const d = away(t); assert.ok((last - d) * TICKS < 8, `corrida possível em ${t}`); last = d; }
  // Escanteio: vem de fora do campo, sem passar pela bandeira.
  Object.assign(m, { restart: 3 }); Object.assign(m.ball, { x: 52.2, y: 33.7 }); end = null; m.tick = 400; const c = runup(track, m)!; assert.ok(c.x < -1 && c.y > 1);
  from = null; assert.equal(away(400), 0, 'ainda a caminho da bola');
  m.restart = 1; assert.equal(runup(track, m), null, 'lateral é com as mãos'); m.phase = 0; assert.equal(runup(track, m), null);
});

test('falta sem carrinho: quem comete segura o rival com o braço e solta depois', () => {
  const track = new Track(), men = { 3: [0, 0], 14: [0.9, 0] } as Record<number, [number, number]>;
  track.add(join(...Array.from({ length: 101 }, (_, i) => frame(i * 2, { men }))), 101);
  const acts = new Actions(track), m = emptyMoment(); acts.events = [{ tick: 100, type: 'foul', side: 'home', detail: 'player=3 x=0 y=0 victim=3' }];
  const grip = (tick: number) => { track.sample(tick, m); return acts.read(m, 1)[3]!.guard ?? null; };
  const at = grip(98)!;
  assert.ok(at.w > 0.9 && at.x > 0.8, 'braço na direção de quem sofre');
  assert.deepEqual([grip(60), grip(140)], [null, null]);
});

test('condução: entre dois toques a bola é desenhada mais perto; nos toques e no passe ela não se mexe', () => {
  const touch = (at: number, player: number, strike: object | null = null) => ({ at, tick: at, player, kind: 'foot', strike });
  const seen = (tick: number, next: ReturnType<typeof touch>) => {
    const list = [touch(100, 9), next], m = emptyMoment(), p = m.players[9]!;
    m.phase = 0; m.tick = tick; p.on = true; p.x = 10; p.y = 0; m.ball.x = 11.2; m.ball.y = 0;
    tuck({ lastTouch: () => list.findLast((t) => t.at <= tick) ?? null, touchesNear: () => list } as unknown as Track, m);
    return m.ball.x;
  };
  assert.ok(Math.abs(seen(125, touch(150, 9)) - 10.75) < 1e-9, 'no meio, o que passa de 45 cm encolhe 60%');
  assert.equal(seen(100, touch(150, 9)), 11.2);
  assert.equal(seen(125, touch(150, 12)), 11.2, 'outro toca a seguir: é do servidor');
  assert.equal(seen(400, touch(700, 9)), 11.2);
});

test('dirigentes: sempre o mesmo para o mesmo código, com idade de 40 a 70 anos', async () => {
  const { executiveOf } = await import('../src/match3d/look.ts');
  const a = executiveOf('Presidente|Clube Alfa');
  assert.deepEqual(a, executiveOf('Presidente|Clube Alfa'));
  assert.ok(a.age >= 0.8 && a.age <= 1);
});
