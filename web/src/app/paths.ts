export type Page = { page: 'home' } | { page: 'club'; clubId: string } | { page: 'account' } | { page: 'preferences' } | { page: 'notFound' };

export const href = {
  home: () => '/', account: () => '/account', preferences: () => '/preferences',
  club: (id: string) => `/club/${id}`,
};

export function matchPath(path: string): Page {
  const p = path.length > 1 ? path.replace(/\/+$/, '') : path;
  if (p === '/') return { page: 'home' };
  if (p === '/account') return { page: 'account' };
  if (p === '/preferences') return { page: 'preferences' };
  const club = /^\/club\/([1-9]\d{0,17})$/.exec(p);
  return club ? { page: 'club', clubId: club[1]! } : { page: 'notFound' };
}
