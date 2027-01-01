#!/usr/bin/env node
// SÓ PARA TESTES do mundo e das competições: responde o protocolo do motor com um placar derivado da semente.
// Não é futebol e nunca é usado fora de test/.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { RULES } from './rules.ts';
const text = readFileSync(0, 'utf8');
const m = /^MATCH (\S+) \S+ \S+ (\d+)(.*)/m.exec(text);
// O pé do atleta (16º campo de PLAYER) fica fora do sorteio: este motor não joga bola, e o placar de um mundo de teste não deve mudar porque a ficha ganhou um dado.
const h = createHash('sha256').update(text.replace(/^(PLAYER(?: \S+){15}) -?1$/gm, '$1')).digest();
const ticks = Number(m[2]) * 100, score = [h[0] % 4, h[1] % 3];
// MATCH … superfície torcida var prorrogação pênaltis ida_mandante ida_visitante: empate na soma vai à disputa, sem gols na prorrogação.
const [, , , , extra, kicks, first = 0, second = 0] = m[3].trim().split(' ').map(Number);
const level = score[0] + first === score[1] + second, penalties = level && kicks === 1 ? { penalties: h[3] % 2 ? [5, 4] : [3, 4] } : {};
// O autor sai fora do formato do motor de verdade, de propósito: ninguém pode contá-lo. WFE_FAKE_SCORERS imita o formato, com um gol contra a cada tanto.
const detail = (b) => (process.env.WFE_FAKE_SCORERS ? `player=${b % 10 + 1} x=0 y=0${b > 235 ? ' own=1' : ''}` : String(b % 10 + 1));
const goals = score.flatMap((n, team) => Array.from({ length: n }, (_, i) => ({ tick: 1 + (h[4 + team * 8 + i] * ticks) / 256 | 0, type: 'goal', team, seq: 0, detail: detail(h[20 + team * 6 + i]) })));
// WFE_FAKE_CARDS: no formato do motor. Um amarelo por lado, quase sempre nos mesmos, e às vezes vermelho direto ou por segundo amarelo.
const card = (team, tick, type, detail) => ({ tick, type, team, seq: 0, detail });
const cards = !process.env.WFE_FAKE_CARDS ? [] : [0, 1].flatMap((team) => {
  const a = 1 + h[26 + team] % 2, b = 5 + h[28 + team] % 3, kind = h[30 + team] % 6;
  return [card(team, 2, 'yellow_card', `player=${a}`), ...(kind === 0 ? [card(team, 3, 'red_card', `player=${b} reason=serious_foul`)]
    : kind === 1 ? [card(team, 3, 'yellow_card', `player=${b}`), card(team, 4, 'yellow_card', `player=${b}`), card(team, 4, 'red_card', `player=${b} reason=second_yellow`)]
    : kind === 2 ? [card(team, 3, 'red_card', `player=${a} reason=denied_goal`)] : [])];
});
// Lesão em campo, como o motor conta: cerca de duas em cada cinco partidas.
const injuries = [0, 1].flatMap((team) => (h[12 + team] < 51 ? [{ tick: ticks >> 1, type: 'injury', team, seq: 0, detail: `player=${1 + h[14 + team] % 10} kind=strain` }] : []));
for (const e of [{ tick: 0, type: 'match_started', team: -1, seq: 0, detail: '' }, ...[...goals, ...cards, ...injuries].sort((a, b) => a.tick - b.tick), { tick: ticks, type: 'full_time', team: -1, seq: 0, detail: '' }]) console.log(JSON.stringify(e));
const hash = h.toString('hex').slice(0, 16);
console.log(JSON.stringify({ result: true, engineVersion: '0.0.0', engineBuild: 'fake-linux', rulesVersion: RULES, stateFormat: 5, ticks, hash, trackPeriod: 500, track: hash, score, ...penalties }));
