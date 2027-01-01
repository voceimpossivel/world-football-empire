import type { ApiError, LiveMessage } from '../api/client.ts';
import { OPENS, TICKS_PER_SECOND, parseDetail } from './game.ts';

type State = Extract<LiveMessage, { event: 'state' }>['data'];
export interface Live {
  /** waiting: ainda sem servidor; live: recebendo; lost: caiu, tentando voltar; ended: acabou ou não pode ser vista; replaced: a mesma pessoa abriu em outros lugares. */
  phase: 'waiting' | 'live' | 'lost' | 'ended' | 'replaced';
  /** Arredondado para cima a cada 10 s de jogo, contados do começo do tempo: basta para o relógio. */ tick: number; /** O tick da mensagem, sem arredondar: só é mantido em dia em volta dos ticks onde o campo alagado para o jogo. */ raw?: number; /** Quantas vezes mais depressa que o relógio. */ speed: number; /** quantas vezes a velocidade marcada */ times: number; events: State['events']; control: State['control'] | null; orders: State['orders'] | null; /** Posse e fôlego; nulo até o servidor mandar. */ stats: NonNullable<State['stats']> | null; error: ApiError | null;
  /** Intervalo entre duas pessoas: segundos que o servidor segura o relógio. */ hold?: number;
  /** Só entre duas pessoas: pausas que sobram a cada lado e quem parou o jogo. */ timeOuts?: NonNullable<State['timeOuts']>;
  /** Antes do apito: quem já carregou o campo. */ kickoff?: NonNullable<State['kickoff']>;
}
export const START: Live = { phase: 'waiting', tick: 0, speed: 1, times: 1, events: [], control: null, orders: null, stats: null, error: null };

const BEAT = 10 * TICKS_PER_SECOND;
/** Onde o jogo pode parar por alagamento: logo no começo (o começo atrasou) ou em um minuto cheio contado do apito que abriu o tempo. */
export const KICKOFF_STOP = 10;
const mayStop = (tick: number | undefined, start: number): boolean => tick !== undefined && (tick === KICKOFF_STOP || (tick - start) % BEAT === 0);
/** Aplica uma mensagem. Devolve o mesmo objeto quando nada visível mudou, para não redesenhar dez vezes por segundo; as posições vão por fora, em match3d/feed.ts. */
export function advance(live: Live, m: LiveMessage): Live {
  if (m.event === 'end') return { ...live, phase: m.data.status === 'replaced' ? 'replaced' : 'ended', error: null };
  const { control } = m.data, events = m.event === 'state' && m.data.reset ? m.data.events : m.data.events.length ? [...live.events, ...m.data.events] : live.events;
  const start = events.findLast((e) => OPENS.includes(e.type))?.tick ?? 0, tick = start + Math.ceil((m.data.tick - start) / BEAT) * BEAT;
  if (m.event === 'state') return { phase: 'live', tick, raw: m.data.tick, speed: m.data.speed, times: m.data.times, control, orders: m.data.orders, stats: m.data.stats ?? null, error: null, events, ...(m.data.timeOuts ? { timeOuts: m.data.timeOuts } : {}), ...(m.data.kickoff ? { kickoff: m.data.kickoff } : {}) };
  const same = live.control?.home === control.home && live.control.away === control.away, speed = m.data.speed ?? live.speed, times = m.data.times ?? live.times;
  if (same && !m.data.orders && !m.data.stats && !m.data.events.length && !m.data.timeOuts && m.data.kickoff === undefined && speed === live.speed && times === live.times && live.tick === tick && live.phase === 'live' && (live.raw === m.data.tick || !(mayStop(m.data.tick, start) || mayStop(live.raw, start)))) return live;
  const hold = m.data.hold ?? live.hold, timeOuts = m.data.timeOuts ?? live.timeOuts, kickoff = m.data.kickoff === undefined ? live.kickoff : m.data.kickoff;
  return { phase: 'live', tick, raw: m.data.tick, speed, times, control: same ? live.control : control, orders: m.data.orders ?? live.orders, stats: m.data.stats ?? live.stats, error: null, events, ...(timeOuts ? { timeOuts } : {}), ...(kickoff ? { kickoff } : {}), ...(hold ? { hold } : {}) };
}
/** Placar pelos gols transmitidos. O lado do gol é o de quem marcou ponto. */
export const scoreOf = (events: State['events']): { home: number; away: number } => ({
  home: events.filter((e) => e.type === 'goal' && e.side === 'home').length, away: events.filter((e) => e.type === 'goal' && e.side === 'away').length,
});

/** Quem está em campo e quem ainda pode entrar, pelos lances. Quem saiu ou foi expulso não volta. */
export function onPitch(events: State['events'], side: 'home' | 'away', roster: readonly number[]): { playing: number[]; waiting: number[] } {
  const playing = new Set(roster.filter((n) => n < 11)), waiting = new Set(roster.filter((n) => n > 10));
  for (const e of events) {
    if (e.side !== side) continue;
    const d = parseDetail(e.detail), out = d('out'), into = d('in'), sent = d('player');
    if (e.type === 'substitution' && out !== null && into !== null) { playing.delete(out); waiting.delete(into); playing.add(into); }
    if ((e.type === 'red_card' || e.type === 'withdrawn') && sent !== null) playing.delete(sent);
  }
  return { playing: [...playing], waiting: [...waiting] };
}

/** Por quanto jogo um aviso ainda faz sentido para quem acabou de chegar. */
const FRESH = 10 * 60 * TICKS_PER_SECOND;
export const ASKS = ['injury', 'withdrawn', 'red_card'] as const;
export const callKey = (e: State['events'][number]): string => `${e.type}.${e.side}.${e.tick}`;
/** O que pede o treinador agora: primeiro um atleta machucado ou expulso do time dele, depois o intervalo. */
export function coachCall(events: State['events'], tick: number, mine: readonly ('home' | 'away')[], done: ReadonlySet<string>): State['events'][number] | null {
  const fresh = events.filter((e) => tick - e.tick <= FRESH && !done.has(callKey(e)));
  return fresh.findLast((e) => e.side !== null && mine.includes(e.side) && (ASKS as readonly string[]).includes(e.type)) ?? fresh.findLast((e) => OPENS.includes(e.type)) ?? null;
}

/** Fôlego, de 0 a 100, abaixo do qual o treinador é avisado. No motor, um jogador de linha chega a isso perto dos 85 minutos. */
export const SPENT = 45;
/** Quem o treinador comanda e está em campo, do mais cansado ao mais inteiro. `events` diz quem já saiu. */
export function legs(stats: Live['stats'], events: State['events'], mine: readonly ('home' | 'away')[], roster: (side: 'home' | 'away') => readonly number[]): { side: 'home' | 'away'; player: number; energy: number }[] {
  return mine.flatMap((side) => {
    const on = new Set(onPitch(events, side, roster(side)).playing);
    return (stats?.energy[side] ?? []).map(([player, energy]) => ({ side, player: player!, energy: energy! })).filter((p) => on.has(p.player));
  }).sort((a, b) => a.energy - b.energy);
}
