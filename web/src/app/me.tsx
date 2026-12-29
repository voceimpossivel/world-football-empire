import { createContext, use, type ReactNode } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import type { Key } from '../i18n/index.ts';
import { Loaded } from '../ui/kit.tsx';
import { useQuery, type Query } from './data.ts';

export interface ClubRole { clubId: string; roles: string[] }
interface Me { profile: Routes['getMe']['response']; clubs: ClubRole[]; reload: () => Promise<void> }
const MeContext = createContext<Me | null>(null);
export function useMe(): Me { const c = use(MeContext); if (!c) throw new Error('fora do MeProvider'); return c; }

export function groupRoles(roles: { clubId: string; role: string }[]): ClubRole[] {
  const by = new Map<string, string[]>();
  for (const r of roles) by.set(r.clubId, [...(by.get(r.clubId) ?? []), r.role]);
  return [...by].map(([clubId, list]) => ({ clubId, roles: list }));
}

const ROLES = ['owner', 'coach', 'sporting_director', 'finance_director', 'youth_coordinator'];
/** Cargo novo no servidor aparece com o próprio código até ganhar tradução. */
export const roleText = (t: (k: Key) => string, role: string): string => (ROLES.includes(role) ? t(`role.${role}` as Key) : role);

/** Os cargos ainda só saem em /v1/me/export; quando houver uma rota de clubes, só este arquivo muda. */
export function MeProvider({ children }: { children: ReactNode }) {
  const account: Query<Routes['exportMe']['response']> = useQuery('exportMe', {});
  return <Loaded query={account}>{(d) => <MeContext value={{ profile: d.profile, clubs: groupRoles(d.roles), reload: account.reload }}>{children}</MeContext>}</Loaded>;
}
