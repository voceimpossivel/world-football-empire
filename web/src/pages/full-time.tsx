import { useEffect } from 'react';
import { useUi, Link } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { tableOf } from '../app/game.ts';
import type { Routes } from '../api/v1.gen.ts';
import { WORLD_REFRESH, useMe } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Panel, TableWrap } from '../ui/kit.tsx';

type Match = Routes['getMatch']['response'];
type Side = 'home' | 'away';
const SIDES = ['home', 'away'] as const;
const key = (matchId: string) => `wfe.before.${matchId}`;
const stored = (matchId: string): Partial<Record<Side, number>> => { try { return JSON.parse(sessionStorage.getItem(key(matchId)) ?? '{}') as Partial<Record<Side, number>>; } catch { return {}; } };

/** Com a bola ainda rolando a tabela é a de antes: guarda as colocações para o resumo dizer o que mudou. Não desenha nada. */
export function BeforeTable({ match }: { match: Match & { editionId: string } }) {
  const data = useQuery('getStandings', { params: { editionId: match.editionId } }).data;
  useEffect(() => {
    if (!data || sessionStorage.getItem(key(match.id))) return;
    const at = (s: Side) => tableOf(data, match[s].teamId)?.find((r) => r.team.teamId === match[s].teamId)?.position ?? undefined;
    sessionStorage.setItem(key(match.id), JSON.stringify({ home: at('home'), away: at('away') }));
  }, [data, match]);
  return null;
}

/** Onde os times de quem olha ficaram na tabela, e de onde vieram quando a partida foi acompanhada aqui. */
function Table({ match, sides }: { match: Match & { editionId: string }; sides: readonly Side[] }) {
  const { i18n: { t } } = useUi();
  const data = useQuery('getStandings', { params: { editionId: match.editionId } }, WORLD_REFRESH).data;
  const before = stored(match.id);
  const rows = sides.flatMap((s) => { const r = tableOf(data, match[s].teamId)?.find((x) => x.team.teamId === match[s].teamId); return r?.position ? [{ s, now: r.position, points: r.points }] : []; });
  if (!rows.length) return null;
  return (
    <>
      {rows.map(({ s, now, points }) => (
        <p key={s} className="moved"><strong>{match[s].name}</strong>: {before[s] && before[s] !== now ? t('full.moved', { from: before[s]!, to: now }) : t('full.place', { n: now })}, {t('full.points', { n: points })}</p>
      ))}
      <p><Link to={href.edition(match.editionId)}>{t('dash.fullTable')}</Link></p>
    </>
  );
}

/** Fim de jogo: a nota de cada um, o melhor em campo, a tabela e o caminho para seguir. Os autores dos gols já estão no placar. */
export function FullTime({ match }: { match: Match }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const { clubs } = useMe();
  const mine = SIDES.filter((s) => clubs.some((c) => c.id === match[s].clubId));
  const rated = (s: Side) => match[s].lineup.filter((p) => p.rating !== null).sort((a, b) => b.rating! - a.rating!);
  const best = SIDES.flatMap((s) => rated(s).map((p) => ({ s, p }))).sort((a, b) => b.p.rating! - a.p.rating!)[0];
  const score = (n: number) => n.toLocaleString(i18n.locale, { minimumFractionDigits: 1 });
  return (
    <Panel title={t('full.title')}>
      {best && <p className="best">{t('full.best', { name: best.p.name, club: match[best.s].name, n: score(best.p.rating!) })}</p>}
      {match.editionId && <Table match={{ ...match, editionId: match.editionId }} sides={mine} />}
      <Link to={href.home()} className="btn primary next">{t('full.next')}</Link>
      {best && (
        <div className="ratings">{(mine.length === 1 && mine[0] === 'away' ? (['away', 'home'] as const) : SIDES).map((s) => (
          <TableWrap key={s}><table>
            <thead><tr><th scope="col">{match[s].name}</th><th scope="col" className="num">{t('full.rating')}</th></tr></thead>
            <tbody>{rated(s).map((p) => <tr key={p.playerId}><th scope="row"><Link to={href.player(p.playerId)}>{p.name}</Link></th><td className="num strong">{score(p.rating!)}</td></tr>)}</tbody>
          </table></TableWrap>
        ))}</div>
      )}
    </Panel>
  );
}
