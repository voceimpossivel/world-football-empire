import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, type Call, type Reading } from '../api/client.ts';
import type { Routes } from '../api/v1.gen.ts';
import { useSession } from './context.tsx';

export interface Query<T> { data: T | undefined; error: ApiError | null; loading: boolean; at: number; reload: () => Promise<void> }

const asApiError = (e: unknown): ApiError => (e instanceof ApiError ? e : new ApiError('bad_response'));

/** Todas as telas com releitura automática releem agora: o mundo andou. */
export const refreshAll = (): void => { dispatchEvent(new Event('wfe:refresh')); };

/** Lê uma rota. Se a atualização falhar, mantém o dado anterior com o horário em que valia. Com a aba escondida só relê se `hidden`. */
export function useQuery<K extends keyof Routes>(name: K, args: Reading<K>, every?: number, hidden = false): Query<Routes[K]['response']> {
  const { call } = useSession();
  const key = JSON.stringify([name, args]);
  const [state, set] = useState<{ key: string; data?: Routes[K]['response']; error: ApiError | null; at: number }>({ key, error: null, at: 0 });
  const abort = useRef<AbortController | null>(null), pending = useRef(false);
  const load = useCallback(async () => {
    abort.current?.abort();
    const ctl = (abort.current = new AbortController());
    pending.current = true;
    const [n, p] = JSON.parse(key) as [K, Reading<K>];
    try {
      const data = await (call as (n: K, a: unknown) => Promise<Routes[K]['response']>)(n, { ...p, signal: ctl.signal });
      if (!ctl.signal.aborted) set({ key, data, error: null, at: Date.now() });
    } catch (e) {
      if (!ctl.signal.aborted) set((s) => ({ ...(s.key === key ? s : { key, at: 0 }), error: asApiError(e) }));
    } finally { if (abort.current === ctl) pending.current = false; }
  }, [call, key]);
  useEffect(() => {
    void load();
    // Uma leitura lenta termina antes da próxima: cancelar a cada volta deixaria a tela sem resposta nenhuma.
    const again = () => { if (!pending.current) void load(); };
    const visible = () => { if (!document.hidden) again(); };
    // Depois de uma ordem, a leitura que já estava a caminho traz o estado antigo: é trocada por outra.
    const changed = () => { if (!document.hidden) void load(); };
    const timer = every ? setInterval(() => { if (hidden) again(); else visible(); }, every) : undefined;
    if (every) { document.addEventListener('visibilitychange', visible); addEventListener('wfe:refresh', changed); }
    return () => { removeEventListener('wfe:refresh', changed); abort.current?.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, [load, every, hidden]);
  const mine = state.key === key;
  return { data: mine ? state.data : undefined, error: mine ? state.error : null, loading: !mine || (state.data === undefined && !state.error), at: state.at, reload: load };
}

/** A hora de agora, para telas com horário marcado mudarem sozinhas. */
export function useNow(every = 5000): number {
  const [now, set] = useState(Date.now);
  useEffect(() => { const timer = setInterval(() => set(Date.now()), every); return () => clearInterval(timer); }, [every]);
  return now;
}

/** Executa uma alteração, uma de cada vez. Devolve true se deu certo. */
export function useAction(): { busy: boolean; error: unknown; clear: () => void; run: (fn: (call: Call) => Promise<unknown>) => Promise<boolean> } {
  const { call } = useSession();
  const [state, set] = useState<{ busy: boolean; error: unknown }>({ busy: false, error: null });
  const running = useRef(false);
  const run = useCallback(async (fn: (call: Call) => Promise<unknown>) => {
    if (running.current) return false;
    running.current = true;
    set({ busy: true, error: null });
    try { await fn(call); set({ busy: false, error: null }); return true; }
    catch (e) { set({ busy: false, error: e }); return false; }
    finally { running.current = false; }
  }, [call]);
  return { ...state, run, clear: useCallback(() => set((s) => ({ ...s, error: null })), []) };
}

/** Lista em páginas: lê a primeira e acrescenta as seguintes a pedido. Trocar os argumentos, ou recarregar, recomeça. */
export function usePages<K extends PagedRoute>(name: K, args: Reading<K>, every?: number): { first: Query<Routes[K]['response']>; pages: Routes[K]['response'][]; next: (() => Promise<boolean>) | null; busy: boolean; error: unknown } {
  const first = useQuery(name, args, every);
  const key = JSON.stringify([name, args]);
  const [more, set] = useState<{ from: unknown; key: string; pages: Routes[K]['response'][] }>({ from: undefined, key, pages: [] });
  const { busy, error, run } = useAction();
  // Uma leitura nova da primeira página pode ter mudado as seguintes: o cursor antigo não vale mais.
  const pages = !first.data ? [] : [first.data, ...(more.key === key && more.from === first.data.nextCursor ? more.pages : [])];
  const cursor = pages.at(-1)?.nextCursor ?? null;
  const next = cursor === null ? null : () => run(async (call) => {
    const page = await (call as (n: K, a: unknown) => Promise<Routes[K]['response']>)(name, { ...args, query: { ...(args as { query?: object }).query, cursor } });
    set({ from: first.data!.nextCursor, key, pages: [...pages.slice(1), page] });
  });
  return { first, pages, next, busy, error };
}
type PagedRoute = { [K in keyof Routes]: Routes[K]['response'] extends { nextCursor: string | null } ? K : never }[keyof Routes];
