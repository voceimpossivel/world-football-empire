import { createContext, use, type ReactNode } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Loaded } from '../ui/kit.tsx';
import { useQuery } from './data.ts';

export type MyClub = Routes['getMyClubs']['response']['clubs'][number];
interface Me { profile: Routes['getMe']['response']; clubs: MyClub[]; reload: () => Promise<void>; reloadClubs: () => Promise<void> }
const MeContext = createContext<Me | null>(null);
export function useMe(): Me { const c = use(MeContext); if (!c) throw new Error('fora do MeProvider'); return c; }

/** O dia do mundo muda sozinho: telas que dependem dele releem neste intervalo. */
export const WORLD_REFRESH = 60_000;

export function MeProvider({ children }: { children: ReactNode }) {
  const me = useQuery('getMe', {}), mine = useQuery('getMyClubs', {}, WORLD_REFRESH);
  return <Loaded query={me}>{(profile) => <Loaded query={mine}>{({ clubs }) => <MeContext value={{ profile, clubs, reload: me.reload, reloadClubs: mine.reload }}>{children}</MeContext>}</Loaded>}</Loaded>;
}
