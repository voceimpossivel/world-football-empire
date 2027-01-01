import { useEffect, useState } from 'react';
import { useUi, Link } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { parseDetail, tableOf } from '../app/game.ts';
import type { Routes } from '../api/v1.gen.ts';
import { WORLD_REFRESH, useMe } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Panel, TableWrap } from '../ui/kit.tsx';

type Match = Routes['getMatch']['response'];
type Side = 'home' | 'away';
const SIDES = ['home', 'away'] as const;
const key = (matchId: string) => `wfe.before.${matchId}`;
type Before = Partial<Record<Side, { position?: number; played: number }>>;
const stored = (matchId: string): Before => { try { return JSON.parse(sessionStorage.getItem(key(matchId)) ?? '{}') as Before; } catch { return {}; } };

/** Com a bola ainda rolando a tabela é a de antes: guarda as colocações para o resumo dizer o que mudou. Não desenha nada. */
export function BeforeTable({ match }: { match: Match & { editionId: string } }) {
  const data = useQuery('getStandings', { params: { editionId: match.editionId } }).data;
  useEffect(() => {
    if (!data || sessionStorage.getItem(key(match.id))) return;
    const at = (s: Side) => { const r = tableOf(data, match[s].teamId)?.find((x) => x.team.teamId === match[s].teamId); return r && { position: r.position ?? undefined, played: r.played }; };
    sessionStorage.setItem(key(match.id), JSON.stringify({ home: at('home'), away: at('away') }));
  }, [data, match]);
  return null;
}

/** Onde os times de quem olha ficaram na tabela, e de onde vieram quando a partida foi acompanhada aqui. */
function Table({ match, sides }: { match: Match & { editionId: string }; sides: readonly Side[] }) {
  const { i18n: { t } } = useUi();
  const [before] = useState(() => stored(match.id));
  // O resultado entra na tabela um instante depois do apito: enquanto não entra, pergunta de novo em vez de mostrar a tabela velha.
  const [every, setEvery] = useState(3000);
  const data = useQuery('getStandings', { params: { editionId: match.editionId } }, every).data;
  const rows = sides.flatMap((s) => { const r = tableOf(data, match[s].teamId)?.find((x) => x.team.teamId === match[s].teamId); return r?.position ? [{ s, now: r.position, points: r.points, played: r.played }] : []; });
  const waiting = !data || sides.some((s) => { const was = before[s]; const r = tableOf(data, match[s].teamId)?.find((x) => x.team.teamId === match[s].teamId); return was !== undefined && r !== undefined && r.played <= was.played; });
  useEffect(() => { if (!waiting) setEvery(WORLD_REFRESH); }, [waiting]);
  if (!rows.length && !waiting) return null;
  return (
    <>
      {waiting ? <p className="hint" role="status">{t('full.updating')}</p> : rows.map(({ s, now, points }) => (
        <p key={s} className="moved"><strong>{match[s].name}</strong>: {before[s]?.position && before[s]!.position !== now ? t('full.moved', { from: before[s]!.position!, to: now }) : t('full.place', { n: now })}, {t(points === 1 ? 'full.point' : 'full.points', { n: points })}</p>
      ))}
      <p><Link to={href.edition(match.editionId)}>{t('dash.fullTable')}</Link></p>
    </>
  );
}

type Squad = Routes['getSquad']['response'];
type Out = { id: string; name: string; why: string };

/** Quem jogou ou estava no banco e não joga a próxima: machucado, ou com suspensão por cumprir num campeonato. */
function outOf(squad: Squad | null | undefined, ids: ReadonlySet<string>, say: (p: Squad['players'][number]) => string[]): Out[] {
  return (squad?.players ?? []).filter((p) => ids.has(p.id)).flatMap((p) => { const why = say(p); return why.length ? [{ id: p.id, name: p.name, why: why.join(', ') }] : []; });
}

/** A linha da tabela, logo abaixo do placar: é a primeira coisa que se quer saber depois do apito. */
export function TableMove({ match }: { match: Match }) {
  const { clubs } = useMe();
  if (!match.editionId) return null;
  const sides = SIDES.filter((s) => clubs.some((c) => c.id === match[s].clubId));
  // Quem só assiste não tem colocação para acompanhar.
  return sides.length ? <Table match={{ ...match, editionId: match.editionId }} sides={sides} /> : null;
}

/** Fim de jogo: a nota de cada um, o melhor em campo, a tabela e o caminho para seguir. Os autores dos gols já estão no placar. */
export function FullTime({ match }: { match: Match }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const { clubs } = useMe();
  const mine = SIDES.filter((s) => clubs.some((c) => c.id === match[s].clubId));
  const rated = (s: Side) => match[s].lineup.filter((p) => p.rating !== null).sort((a, b) => b.rating! - a.rating!);
  const best = SIDES.flatMap((s) => rated(s).map((p) => ({ s, p }))).sort((a, b) => b.p.rating! - a.p.rating!)[0];
  const side = mine.length === 1 ? mine[0]! : null;
  const squad = useQuery('getSquad', { params: { teamId: match[side ?? 'home'].teamId } }, WORLD_REFRESH).data;
  // Só quem comanda os dois lados pede os dois elencos: o do clube de um amigo é recusado pelo servidor.
  const visit = useQuery('getSquad', { params: { teamId: match[mine.length > 1 ? 'away' : side ?? 'home'].teamId } }, WORLD_REFRESH).data;
  const say = (p: Squad['players'][number]) => [
    ...(p.injury ? [t('full.injured', { from: i18n.day(p.injury.expectedFrom) })] : []),
    ...p.cards.filter((c) => c.suspended.length).map((c) => t('full.banned', { competition: c.competition.name })),
  ];
  // O laudo e a suspensão só chegam ao elenco quando o mundo passa o dia; no apito, a súmula já diz quem se machucou ou foi expulso.
  const out = mine.flatMap((s) => {
    const listed = outOf(mine.length > 1 && s === 'away' ? visit : squad, new Set(match[s].lineup.map((p) => p.playerId)), say);
    for (const e of match.events) {
      if (e.side !== s || (e.type !== 'injury' && e.type !== 'red_card')) continue;
      const i = parseDetail(e.detail)('player'), p = i === null ? undefined : match[s].lineup[i];
      if (p && !listed.some((o) => o.id === p.playerId)) listed.push({ id: p.playerId, name: p.name, why: t(e.type === 'injury' ? 'full.hurt' : 'full.sentOff') });
    }
    return listed;
  });
  const score = (n: number) => n.toLocaleString(i18n.locale, { minimumFractionDigits: 1 });
  return (
    <Panel title={t('full.title')}>
      {best && <p className="best">{t('full.best', { name: best.p.name, club: match[best.s].name, n: score(best.p.rating!) })}</p>}
      {out.length > 0 && <><h3>{t('full.out')}</h3><ul className="out">{out.map((p) => <li key={p.id}><Link to={href.player(p.id)}>{p.name}</Link>: {p.why}</li>)}</ul></>}
      <Link to={href.home()} className="btn primary next">{t('full.next')}</Link>
      {best && (
        <div className="ratings">{(mine.length === 1 && mine[0] === 'away' ? (['away', 'home'] as const) : SIDES).map((s) => (
          <TableWrap key={s}><table>
            <thead><tr><th scope="col">{match[s].name}</th><th scope="col" className="num">{t('full.rating')}</th></tr></thead>
            <tbody>{rated(s).map((p, i, all) => {
              const mark = all.length > 1 && all[0]!.rating !== all.at(-1)!.rating ? (i === 0 ? 'top' : i === all.length - 1 ? 'low' : null) : null, gone = out.find((o) => o.id === p.playerId);
              return <tr key={p.playerId} data-mark={mark ?? undefined}><th scope="row"><Link to={href.player(p.playerId)}>{p.name}</Link>{mark && <span className="tag">{t(`full.${mark}`)}</span>}{gone && <span className="tag bad">{t('full.gone')}</span>}</th><td className="num strong">{score(p.rating!)}</td></tr>;
            })}</tbody>
          </table></TableWrap>
        ))}</div>
      )}
    </Panel>
  );
}
