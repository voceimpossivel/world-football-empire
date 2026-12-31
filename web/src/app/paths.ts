import { inviteIn } from './invite.ts';

export const SECTIONS = ['overview', 'squad', 'lineup', 'daily', 'training', 'academy', 'fixtures', 'competitions', 'transfers', 'contracts', 'finance', 'stadium', 'news', 'history', 'summary'] as const;
export type Section = (typeof SECTIONS)[number];
/** Telas que mostram uma equipe por vez. */
export type TeamSection = 'squad' | 'lineup' | 'daily' | 'training';
/** O que a página de um campeonato mostra. */
export type EditionView = 'table' | 'games' | 'leaders';
export type Page = { page: 'home' } | { page: 'universes'; universeId: string | null } | { page: 'worlds' } | { page: 'newWorld'; mode: 'solo' | 'shared' } | { page: 'join'; code: string } | { page: 'championships' } | { page: 'nations' } | { page: 'nation'; teamId: string } | { page: 'account' } | { page: 'preferences' } | { page: 'notFound' } | { page: 'operations' } | { page: 'operationsWorlds' } | { page: 'operationsAudit' } | { page: 'operationsMatch'; matchId: string }
  | { page: 'club'; clubId: string; section: Section; teamId: string | null }
  | { page: 'player'; playerId: string } | { page: 'edition'; editionId: string; view: EditionView } | { page: 'match'; matchId: string };

export const href = {
  home: () => '/', universes: () => '/universes', universe: (id: string) => `/universes/${id}`, worlds: () => '/worlds', newWorld: (mode: 'solo' | 'shared') => `/worlds/new/${mode}`, join: (code: string) => `/join/${encodeURIComponent(code)}`, championships: () => '/championships', nations: () => '/nations', nation: (teamId: string) => `/nation/${teamId}`, account: () => '/account', preferences: () => '/preferences',
  /** A página do clube ou, numa seleção, a dela. */
  side: (x: { teamId: string; clubId: string | null }): string => (x.clubId === null ? `/nation/${x.teamId}` : `/club/${x.clubId}`),
  club: (id: string, section: Section = 'overview') => (section === 'overview' ? `/club/${id}` : `/club/${id}/${section}`),
  team: (clubId: string, section: TeamSection, teamId: string) => `/club/${clubId}/${section}/${teamId}`,
  player: (id: string) => `/player/${id}`, edition: (id: string, view: EditionView = 'table') => (view === 'table' ? `/edition/${id}` : `/edition/${id}/${view}`), match: (id: string) => `/match/${id}`,
  operations: () => '/operations', operationsWorlds: () => '/operations/worlds', operationsAudit: () => '/operations/audit', operationsMatch: (id: string) => `/operations/match/${id}`,
};

const ID = '([1-9]\\d{0,17})';
const CLUB = new RegExp(`^/club/${ID}(?:/(academy|fixtures|competitions|transfers|contracts|finance|stadium|news|history|summary)|/(squad|lineup|daily|training)(?:/${ID})?)?$`);
const UNIVERSE = new RegExp(`^/universes/${ID}$`), NATION = new RegExp(`^/nation/${ID}$`);
const THING = new RegExp(`^/(player|edition|match)/${ID}$`), EDITION = new RegExp(`^/edition/${ID}/(games|leaders)$`);
const OPERATIONS_MATCH = new RegExp(`^/operations/match/${ID}$`);

export function matchPath(path: string): Page {
  const p = path.length > 1 ? path.replace(/\/+$/, '') : path;
  if (p === '/') return { page: 'home' };
  if (p === '/universes') return { page: 'universes', universeId: null };
  const universe = UNIVERSE.exec(p);
  if (universe) return { page: 'universes', universeId: universe[1]! };
  if (p === '/worlds') return { page: 'worlds' };
  if (p === '/worlds/new/solo' || p === '/worlds/new/shared') return { page: 'newWorld', mode: p.endsWith('solo') ? 'solo' : 'shared' };
  const code = inviteIn(p);
  if (code) return { page: 'join', code };
  if (p === '/championships') return { page: 'championships' };
  if (p === '/nations') return { page: 'nations' };
  const nation = NATION.exec(p);
  if (nation) return { page: 'nation', teamId: nation[1]! };
  if (p === '/account') return { page: 'account' };
  if (p === '/preferences') return { page: 'preferences' };
  if (p === '/operations') return { page: 'operations' };
  if (p === '/operations/worlds') return { page: 'operationsWorlds' };
  if (p === '/operations/audit') return { page: 'operationsAudit' };
  const watched = OPERATIONS_MATCH.exec(p);
  if (watched) return { page: 'operationsMatch', matchId: watched[1]! };
  const club = CLUB.exec(p);
  if (club) return { page: 'club', clubId: club[1]!, section: (club[2] ?? club[3] ?? 'overview') as Section, teamId: club[4] ?? null };
  const edition = EDITION.exec(p);
  if (edition) return { page: 'edition', editionId: edition[1]!, view: edition[2] as EditionView };
  const [, kind, id] = THING.exec(p) ?? [];
  if (!id) return { page: 'notFound' };
  return kind === 'player' ? { page: 'player', playerId: id } : kind === 'edition' ? { page: 'edition', editionId: id, view: 'table' } : { page: 'match', matchId: id };
}
