import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client.ts';
import { LiveFeed } from '../match3d/feed.ts';
import { START, advance, type Live } from './broadcast.ts';
import { useSession } from './context.tsx';

/** Erros que passam sozinhos: vale tentar de novo. Os outros encerram. Uma resposta que não é nossa vem do caminho até o servidor, não dele. */
const PASSING = new Set(['offline', 'bad_response', 'match_server_unavailable', 'rate_limited', 'internal', 'conflict']);
const wait = (ms: number, signal: AbortSignal) => new Promise<void>((ok) => { const t = setTimeout(ok, ms); signal.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true }); });

/** Chamados a cada mensagem da transmissão. */
export type Beats = Set<() => void>;

/** Acompanha a partida enquanto a tela estiver aberta. Reconecta de onde parou, menos se outra tela da mesma pessoa tomou o lugar: aí só com `resume`. */
export function useLive(matchId: string, onEnd: () => void): { live: Live; resume: () => void; beats: Beats; /** Posições, para o campo em 3D. */ feed: LiveFeed } {
  const [beats] = useState<Beats>(() => new Set()), [feed] = useState(() => new LiveFeed());
  const { watch } = useSession();
  const [live, set] = useState(START);
  const [turn, setTurn] = useState(0);
  const ended = useRef(onEnd);
  ended.current = onEnd;
  useEffect(() => {
    const stop = new AbortController(), { signal } = stop;
    void (async () => {
      let since: string | null = null, over = false, replaced = false, failures = 0;
      set(START);
      while (!signal.aborted && !over) {
        let pause = 1000;
        try {
          await watch({ matchId, since, signal, onMessage: (m, id) => { if (signal.aborted) return; if (id) since = id; if (m.event === 'end') { over = true; replaced = m.data.status === 'replaced'; } failures = 0; feed.push(m); for (const beat of beats) beat(); set((l) => advance(l, m)); } });
          if (!over) set((l) => ({ ...l, phase: 'lost' }));
        } catch (e) {
          if (signal.aborted) return;
          const error = e instanceof ApiError ? e : new ApiError('bad_response');
          over = !PASSING.has(error.code);
          // Dobra a espera a cada falha seguida, até 5 s: quem espera o apito não pode perder o começo.
          pause = Math.max((error.retryAfter ?? 0) * 1000, Math.min(5000, 1000 * 2 ** failures++));
          set((l) => ({ ...l, phase: over ? 'ended' : l.control ? 'lost' : 'waiting', error }));
        }
        if (!over) await wait(pause, signal);
      }
      if (!signal.aborted && !replaced) ended.current();
    })();
    return () => stop.abort();
  }, [matchId, watch, turn, beats, feed]);
  return { live, beats, feed, resume: useCallback(() => setTurn((n) => n + 1), []) };
}
