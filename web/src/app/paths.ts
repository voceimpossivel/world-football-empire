export const SECTIONS = ['overview', 'squad', 'lineup', 'daily', 'training', 'academy', 'fixtures', 'competitions', 'transfers', 'contracts', 'finance', 'stadium', 'news', 'history'] as const;
export type Section = (typeof SECTIONS)[number];
/** Telas que mostram uma equipe por vez. */
export type TeamSection = 'squad' | 'lineup' | 'daily' | 'training';
export type Page = { page: 'home' } | { page: 'universes' } | { page: 'account' } | { page: 'preferences' } | { page: 'notFound' } | { page: 'operations' } | { page: 'operationsAudit' } | { page: 'operationsMatch'; matchId: string }
  | { page: 'club'; clubId: string; section: Section; teamId: string | null }
  | { page: 'player'; playerId: string } | { page: 'edition'; editionId: string } | { page: 'match'; matchId: string };

export const href = {
  home: () => '/', universes: () => '/universes', account: () => '/account', preferences: () => '/preferences',
  club: (id: string, section: Section = 'overview') => (section === 'overview' ? `/club/${id}` : `/club/${id}/${section}`),
  team: (clubId: string, section: TeamSection, teamId: string) => `/club/${clubId}/${section}/${teamId}`,
  player: (id: string) => `/player/${id}`, edition: (id: string) => `/edition/${id}`, match: (id: string) => `/match/${id}`,
  operations: () => '/operations', operationsAudit: () => '/operations/audit', operationsMatch: (id: string) => `/operations/match/${id}`,
};

const ID = '([1-9]\\d{0,17})';
const CLUB = new RegExp(`^/club/${ID}(?:/(academy|fixtures|competitions|transfers|contracts|finance|stadium|news|history)|/(squad|lineup|daily|training)(?:/${ID})?)?$`);
const THING = new RegExp(`^/(player|edition|match)/${ID}$`);
const OPERATIONS_MATCH = new RegExp(`^/operations/match/${ID}$`);

export function matchPath(path: string): Page {
  const p = path.length > 1 ? path.replace(/\/+$/, '') : path;
  if (p === '/') return { page: 'home' };
  if (p === '/universes') return { page: 'universes' };
  if (p === '/account') return { page: 'account' };
  if (p === '/preferences') return { page: 'preferences' };
  if (p === '/operations') return { page: 'operations' };
  if (p === '/operations/audit') return { page: 'operationsAudit' };
  const watched = OPERATIONS_MATCH.exec(p);
  if (watched) return { page: 'operationsMatch', matchId: watched[1]! };
  const club = CLUB.exec(p);
  if (club) return { page: 'club', clubId: club[1]!, section: (club[2] ?? club[3] ?? 'overview') as Section, teamId: club[4] ?? null };
  const [, kind, id] = THING.exec(p) ?? [];
  if (!id) return { page: 'notFound' };
  return kind === 'player' ? { page: 'player', playerId: id } : kind === 'edition' ? { page: 'edition', editionId: id } : { page: 'match', matchId: id };
}
