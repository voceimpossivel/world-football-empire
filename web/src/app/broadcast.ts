import type { ApiError, LiveMessage } from '../api/client.ts';
import { matchMinute, parseDetail } from './game.ts';

type State = Extract<LiveMessage, { event: 'state' }>['data'];
export interface Live {
  /** waiting: ainda sem servidor; live: recebendo; lost: caiu, tentando voltar; ended: acabou ou não pode ser vista. */
  phase: 'waiting' | 'live' | 'lost' | 'ended';
  minute: number; events: State['events']; control: State['control'] | null; error: ApiError | null;
}
export const START: Live = { phase: 'waiting', minute: 1, events: [], control: null, error: null };

/** Aplica uma mensagem. Devolve o mesmo objeto quando nada visível mudou, para não redesenhar dez vezes por segundo. */
export function advance(live: Live, m: LiveMessage): Live {
  if (m.event === 'end') return { ...live, phase: 'ended', error: null };
  const minute = matchMinute(m.data.tick), { control } = m.data;
  if (m.event === 'state') return { phase: 'live', minute, control, error: null, events: m.data.reset ? m.data.events : [...live.events, ...m.data.events] };
  const same = live.control?.home === control.home && live.control.away === control.away;
  if (same && !m.data.events.length && live.minute === minute && live.phase === 'live') return live;
  return { phase: 'live', minute, control: same ? live.control : control, error: null, events: m.data.events.length ? [...live.events, ...m.data.events] : live.events };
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
    if (e.type === 'red_card' && sent !== null) playing.delete(sent);
  }
  return { playing: [...playing], waiting: [...waiting] };
}
