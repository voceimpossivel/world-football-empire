// Por que o atleta fez isso? Refaz a partida oficial e conta cada decisão com a bola. Uso interno, na máquina do servidor.
// Uso: WFE_DATABASE_URL=... WFE_MATCH_RUNNER=... node src/app/decisions.ts <partida> [mm:ss [mm:ss]]
//   (sem tempo)      resumo da partida e as decisões mais estranhas
//   mm:ss            as decisões dos 10 segundos em volta; com dois tempos, as do trecho
import { connect, type Db } from '../platform/db.ts';
import type { Alternative, Decision } from '../modules/engine/contract.ts';
import { ReplayPlayer, type PlayedDecisions } from '../modules/matches/contract.ts';

const KIND = { pass: 'passe', loft: 'passe pelo alto', shot: 'finalização', carry: 'condução', clear: 'chutão', control: 'domínio' } as const;
const RESTART = ['saída de bola', 'lateral', 'tiro de meta', 'escanteio', 'tiro livre indireto', 'falta', 'pênalti', 'goleiro com a bola nas mãos'];
const OUTCOME: Record<Decision['outcome'], string> = {
  teammate: 'a bola chegou a um companheiro', self: 'seguiu com a bola', rival: 'o rival ficou com a bola', goal: 'gol', conceded: 'gol sofrido',
  restart_for: 'bola parada a favor', restart_against: 'bola parada para o rival', end: 'o tempo acabou', '': 'sem consequência no trecho visto',
};
const pct = (n: number): string => `${Math.round(n * 100)}%`;
const goals = (n: number): string => { const s = Math.abs(n).toFixed(3); return `${s === '0.000' ? '' : n > 0 ? '+' : '−'}${s.replace('.', ',')}`; };
export const clock = (tick: number): string => `${String(Math.floor(tick / 3000)).padStart(2, '0')}:${String(Math.floor(tick / 50) % 60).padStart(2, '0')}`;

export type Flag = 'misjudged' | 'low_chance' | 'needless_clearance' | 'passed_up_shot';
export interface Read { decision: Decision; chosen: Alternative | null; best: Alternative | null; regret: number; worked: boolean | null; flags: Flag[] }

/** Limites provisórios: servem para achar o que olhar, não provam erro. Valores em gols e em chance de dar certo. */
export const LIMITS = { regret: 0.01, chance: 0.3, shot: 0.25 };

/** O que dá para afirmar de uma decisão. `worked` é null quando não há resposta: chutão, fim do tempo ou trecho cortado. */
export function read(d: Decision): Read {
  const chosen = d.options.find((o) => o.chosen) ?? null, best = d.options.find((o) => o.best) ?? null;
  const regret = chosen && best ? best.value - chosen.value : 0, flags: Flag[] = [];
  if (regret > LIMITS.regret) flags.push('misjudged');
  if (chosen && ['pass', 'loft', 'carry'].includes(chosen.kind) && chosen.ok < LIMITS.chance) flags.push('low_chance');
  if (chosen?.kind === 'clear' && d.pressure < 0.05 && d.difficulty < 0.1) flags.push('needless_clearance');
  if (chosen && chosen.kind !== 'shot' && d.options.some((o) => o.kind === 'shot' && o.ok > LIMITS.shot)) flags.push('passed_up_shot');
  const good = { shot: ['goal'], carry: ['self'], pass: ['teammate', 'goal'], loft: ['teammate', 'goal'], clear: [] as string[] };
  const worked = !chosen || chosen.kind === 'clear' || d.outcome === '' || d.outcome === 'end' ? null : good[chosen.kind].includes(d.outcome);
  return { decision: d, chosen, best, regret, worked, flags };
}

const FLAG: Record<Flag, string> = {
  misjudged: 'escolheu bem abaixo da melhor opção, por erro de avaliação', low_chance: 'tentou algo que ele mesmo achava improvável',
  needless_clearance: 'afastou sem pressão', passed_up_shot: 'abriu mão de uma finalização clara',
};

/** A decisão em português, com as contas que o motor fez. Nenhum motivo é inventado aqui. */
export function explain(d: Decision, names: PlayedDecisions['names']): string {
  const who = (team: 0 | 1, i: number): string => names[team][i] ?? `atleta ${i}`;
  const label = (o: Alternative): string => `${KIND[o.kind]}${o.mate >= 0 ? ` para ${who(d.team, o.mate)}` : ''} em (${o.x.toFixed(0)}, ${o.y.toFixed(0)})`;
  const r = read(d);
  const lines = [
    `${clock(d.tick)} ${who(d.team, d.player)} (${d.team === 0 ? 'mandante' : 'visitante'})${d.restart >= 0 ? `, ${RESTART[d.restart]}` : ''}`,
    `  viu: bola em (${d.ball[0].toFixed(0)}, ${d.ball[1].toFixed(0)}), pressão ${pct(d.pressure)}, dificuldade do toque ${pct(d.difficulty)}`,
    `  objetivo: aumentar a diferença entre as chances de marcar e de sofrer; avaliou ${d.considered} jogadas`,
  ];
  for (const o of d.options) {
    const sum = o.kind === 'clear' ? 'sem estimativa de chance' : `${pct(o.ok)} de dar certo, vale ${goals(o.win)} se der e ${goals(o.lose)} se não`;
    lines.push(`  ${o.chosen ? '→' : ' '} ${label(o)}: ${sum}; nota ${goals(o.value)}, erro de avaliação ${goals(o.noise)}${o.best && !o.chosen ? ' (a melhor pelos critérios)' : ''}`);
  }
  if (d.offside.length) lines.push(`  restrição: não passou para ${d.offside.map((i) => who(d.team, i)).join(', ')} por parecer impedimento`);
  if (!r.chosen) lines.push('  nenhuma jogada era possível: mandou para a frente');
  else if (d.done !== r.chosen.kind && d.done) lines.push(`  executou: ${KIND[d.done]}`);
  const by = d.outcomePlayer < 0 || d.outcome === 'self' ? '' : ` (${who(d.outcome === 'rival' ? (d.team === 0 ? 1 : 0) : d.team, d.outcomePlayer)})`;
  lines.push(`  resultado: ${OUTCOME[d.outcome]}${by}${d.outcomeTick >= 0 ? `, ${((d.outcomeTick - d.tick) / 50).toFixed(1).replace('.', ',')} s depois` : ''}`);
  for (const f of r.flags) lines.push(`  ATENÇÃO: ${FLAG[f]}`);
  return lines.join('\n');
}

export interface KindSummary { kind: Alternative['kind']; count: number; judged: number; believed: number; happened: number }
export interface MatchSummary { decisions: number; kinds: KindSummary[]; flags: Record<Flag, number>; regret: number; strangest: Read[] }

/** Compara o que os atletas esperavam com o que aconteceu. Bola parada entra na contagem, mas não na comparação. */
export function summarize(all: Decision[]): MatchSummary {
  const reads = all.map(read), flags: MatchSummary['flags'] = { misjudged: 0, low_chance: 0, needless_clearance: 0, passed_up_shot: 0 };
  for (const r of reads) for (const f of r.flags) flags[f]++;
  const kinds = (['pass', 'loft', 'carry', 'shot', 'clear'] as const).map((kind) => {
    const mine = reads.filter((r) => r.chosen?.kind === kind), judged = mine.filter((r) => r.worked !== null && r.decision.restart < 0);
    const mean = (f: (r: Read) => number): number => (judged.length ? judged.reduce((n, r) => n + f(r), 0) / judged.length : 0);
    return { kind, count: mine.length, judged: judged.length, believed: mean((r) => r.chosen!.ok), happened: mean((r) => (r.worked ? 1 : 0)) };
  });
  return {
    decisions: all.length, kinds, flags, regret: reads.reduce((n, r) => n + r.regret, 0),
    strangest: reads.filter((r) => r.flags.length).sort((a, b) => b.flags.length - a.flags.length || b.regret - a.regret || a.decision.tick - b.decision.tick).slice(0, 5),
  };
}

export function parseClock(s: string): number {
  const m = /^(\d{1,3}):([0-5]\d)$/.exec(s);
  if (!m) throw new Error(`tempo inválido: ${s}; use mm:ss`);
  return (Number(m[1]) * 60 + Number(m[2])) * 50;
}

async function main(db: Db, [matchId, a, b]: string[]): Promise<void> {
  const p = new ReplayPlayer(db);
  if (a) {
    const from = b ? parseClock(a) : Math.max(0, parseClock(a) - 250), to = b ? parseClock(b) : parseClock(a) + 250;
    const r = await p.decisions(matchId!, from, to);
    console.log(r.decisions.map((d) => explain(d, r.names)).join('\n\n') || 'ninguém decidiu nada com a bola nesse trecho');
    return;
  }
  const r = await p.decisions(matchId!), s = summarize(r.decisions);
  console.log(`partida ${matchId}, resultado ${r.hash}: ${s.decisions} decisões com a bola`);
  for (const k of s.kinds) console.log(`  ${KIND[k.kind].padEnd(16)} ${String(k.count).padStart(5)}${k.judged ? `  esperavam ${pct(k.believed)}, aconteceu ${pct(k.happened)}` : ''}`);
  for (const [f, n] of Object.entries(s.flags)) if (n) console.log(`  ${n} × ${FLAG[f as Flag]}`);
  if (s.strangest.length) console.log(`\nas mais estranhas:\n\n${s.strangest.map((x) => explain(x.decision, r.names)).join('\n\n')}`);
}

if (import.meta.main) {
  const url = process.env['WFE_DATABASE_URL'], args = process.argv.slice(2);
  if (!url || !args.length || args.length > 3) { console.error('uso: node src/app/decisions.ts <partida> [mm:ss [mm:ss]]'); process.exit(2); }
  const db = connect(url);
  try { await main(db, args); } catch (e) { console.error((e as Error).message); process.exitCode = 1; } finally { await db.end(); }
}
