#!/usr/bin/env node
// SÓ PARA TESTES do mundo e das competições: responde o protocolo do motor com um placar derivado da semente.
// Não é futebol e nunca é usado fora de test/.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const text = readFileSync(0, 'utf8');
const m = /^MATCH (\S+) \S+ \S+ (\d+)/m.exec(text);
const h = createHash('sha256').update(text).digest();
const ticks = Number(m[2]) * 100, score = [h[0] % 4, h[1] % 3];
// O autor sai fora do formato do motor de verdade, de propósito: ninguém pode contá-lo. WFE_FAKE_SCORERS imita o formato, com um gol contra a cada tanto.
const detail = (b) => (process.env.WFE_FAKE_SCORERS ? `player=${b % 10 + 1} x=0 y=0${b > 235 ? ' own=1' : ''}` : String(b % 10 + 1));
const goals = score.flatMap((n, team) => Array.from({ length: n }, (_, i) => ({ tick: 1 + (h[4 + team * 8 + i] * ticks) / 256 | 0, type: 'goal', team, seq: 0, detail: detail(h[20 + team * 6 + i]) })));
for (const e of [{ tick: 0, type: 'match_started', team: -1, seq: 0, detail: '' }, ...goals.sort((a, b) => a.tick - b.tick), { tick: ticks, type: 'full_time', team: -1, seq: 0, detail: '' }]) console.log(JSON.stringify(e));
const hash = h.toString('hex').slice(0, 16);
console.log(JSON.stringify({ result: true, engineVersion: '0.0.0', engineBuild: 'fake-linux', rulesVersion: 3, stateFormat: 4, ticks, hash, trackPeriod: 500, track: hash, score }));
