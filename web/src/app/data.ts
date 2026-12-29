import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, type Call } from '../api/client.ts';
import type { Routes } from '../api/v1.gen.ts';
import { useSession } from './context.tsx';

export interface Query<T> { data: T | undefined; error: ApiError | null; loading: boolean; at: number; reload: () => Promise<void> }

const asApiError = (e: unknown): ApiError => (e instanceof ApiError ? e : new ApiError('bad_response'));

/** O que identifica uma leitura: os parâmetros do endereço e os da consulta. */
export type Reading<K extends keyof Routes> = Omit<Parameters<typeof reading<K>>[0], 'signal'>;
declare function reading<K extends keyof Routes>(a: Parameters<Call>[1] & { params?: Routes[K]['params']; query?: Routes[K]['query'] }): void;

/** Lê uma rota. Se a atualização falhar, mantém o dado anterior com o horário em que valia. */
export function useQuery<K extends keyof Routes>(name: K, args: Reading<K>, every?: number): Query<Routes[K]['response']> {
  const { call } = useSession();
  const key = JSON.stringify([name, args]);
  const [state, set] = useState<{ key: string; data?: Routes[K]['response']; error: ApiError | null; at: number }>({ key, error: null, at: 0 });
  const abort = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    abort.current?.abort();
    const ctl = (abort.current = new AbortController());
    const [n, p] = JSON.parse(key) as [K, Reading<K>];
    try {
      const data = await (call as (n: K, a: unknown) => Promise<Routes[K]['response']>)(n, { ...p, signal: ctl.signal });
      if (!ctl.signal.aborted) set({ key, data, error: null, at: Date.now() });
    } catch (e) {
      if (!ctl.signal.aborted) set((s) => ({ ...(s.key === key ? s : { key, at: 0 }), error: asApiError(e) }));
    }
  }, [call, key]);
  useEffect(() => {
    void load();
    const visible = () => { if (!document.hidden) void load(); };
    const timer = every ? setInterval(visible, every) : undefined;
    if (every) document.addEventListener('visibilitychange', visible);
    return () => { abort.current?.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, [load, every]);
  const mine = state.key === key;
  return { data: mine ? state.data : undefined, error: mine ? state.error : null, loading: !mine || (state.data === undefined && !state.error), at: state.at, reload: load };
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
