import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { LADDER, YOUTH, gap, mean, levelOf, nextStep, prospects, type Prospect, type Step, type Team } from '../app/academy.ts';
import { Link, useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { POSITIONS } from '../app/game.ts';
import { WORLD_REFRESH, type MyClub } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Jersey } from '../ui/athlete.tsx';
import { Position, useClubLook } from '../ui/club.tsx';
import { Empty, Loaded, Panel, Select } from '../ui/kit.tsx';
import { Reach } from '../ui/reach.tsx';
import { MoveButton, targets } from './move.tsx';
import '../ui/academy.css';

type Club = Routes['getClub']['response'];
type Order = 'ready' | 'level' | 'young' | 'ends';
const ORDERS: readonly Order[] = ['ready', 'level', 'young', 'ends'];
const compare: Record<Order, (a: Prospect, b: Prospect) => number> = {
  ready: (a, b) => gap(a) - gap(b) || 0,
  level: (a, b) => (b.level ?? -1) - (a.level ?? -1),
  young: (a, b) => b.p.birthDate.localeCompare(a.p.birthDate),
  ends: (a, b) => (a.p.contract?.endsOn ?? '').localeCompare(b.p.contract?.endsOn ?? ''),
};

/** Os três degraus, do sub-17 ao profissional, com os dois mais fortes de cada um. Tocar em um degrau mostra só ele. */
function Ladder({ clubId, teams, shown, show }: { clubId: string; teams: readonly Team[]; shown: string; show: (c: string) => void }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const club = useClubLook();
  return (
    <ol className="ladder">{LADDER.map((c: Step) => {
      const team = teams.find((x) => x.category === c);
      if (!team) return null;
      const rank = [...team.players].sort((a, b) => (levelOf(b) ?? -1) - (levelOf(a) ?? -1)).slice(0, 2), level = mean(team.players.map(levelOf).filter((n) => n !== null));
      const inside = (
        <>
          <span className="ladder-kit" aria-hidden="true">{rank.map((p) => <Jersey key={p.id} id={p.id} name={p.name} club={club} keeper={p.position === 'GK'} />)}</span>
          <strong>{i18n.code('academy.step', c)}</strong>
          <span>{t('academy.count', { n: team.players.length })}</span>
          {level !== null && <span>{t('academy.meanLevel', { n: Math.round(level) })}</span>}
        </>
      );
      return <li key={c} data-step={c}>{YOUTH.includes(c) ? <button type="button" aria-pressed={shown === c} onClick={() => show(shown === c ? '' : c)}>{inside}</button> : <Link to={href.team(clubId, 'squad', team.id)}>{inside}</Link>}</li>;
    })}</ol>
  );
}

function Card({ club, x, mine, reload }: { club: Club; x: Prospect; mine: MyClub | undefined; reload: () => Promise<unknown> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const look = useClubLook(), { p } = x, to = targets(mine, club.teams, x.category);
  return (
    <li className="prospect">
      <div className="prospect-who">
        <Jersey id={p.id} name={p.name} club={look} keeper={p.position === 'GK'} />
        <div><h3><Link to={href.player(p.id)}>{p.name}</Link></h3><p><Position code={p.position} /> {t('academy.who', { age: p.age, team: i18n.code('academy.step', x.category) })}</p></div>
      </div>
      <Reach level={x.level} bar={x.bar} />
      {x.rivals > 0 && x.level !== null && <p className="prospect-say">{x.passed === 0 ? t('academy.passedNone', { position: i18n.code('position', p.position).toLocaleLowerCase(i18n.locale) }) : t('academy.passed', { n: x.passed, of: x.rivals, position: i18n.code('position', p.position).toLocaleLowerCase(i18n.locale) })}</p>}
      {p.injury && <p className="hint out">{t('injury.out', { type: i18n.code('injury.type', p.injury.type), from: i18n.day(p.injury.expectedFrom), to: i18n.day(p.injury.expectedTo) })}</p>}
      <div className="prospect-end">
        <p className="hint">{p.contract ? t('academy.contract', { day: i18n.day(p.contract.endsOn) }) : t('squad.noContract')}</p>
        {nextStep(x.category) && <MoveButton clubId={club.id} who={{ id: p.id, name: p.name, teamId: x.teamId, category: x.category }} to={to} onDone={reload} />}
      </div>
    </li>
  );
}

const PAGE = 12;
function List({ club, all, mine, shown, show, reload }: { club: Club; all: readonly Prospect[]; mine: MyClub | undefined; shown: string; show: (c: string) => void; reload: () => Promise<unknown> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const [order, setOrder] = useState<Order>('ready'), [position, setPosition] = useState(''), [many, setMany] = useState(PAGE);
  const list = all.filter((x) => (!shown || x.category === shown) && (!position || x.p.position === position)).sort((a, b) => compare[order](a, b) || a.p.name.localeCompare(b.p.name, i18n.locale));
  return (
    <Panel title={t('academy.talents')} aside={<p className="hint" role="status">{t('squad.count', { n: list.length, total: all.length })}</p>}>
      <div className="filters">
        <Select label={t('academy.order')} value={order} options={ORDERS.map((o) => [o, t(`academy.order.${o}`)] as const)} onChange={setOrder} />
        <Select label={t('squad.position')} value={position} options={[['', t('squad.allPositions')], ...POSITIONS.map((p) => [p, i18n.code('position', p)] as const)]} onChange={setPosition} />
        <Select label={t('club.team')} value={shown} options={[['', t('academy.bothTeams')], ...club.teams.filter((x) => YOUTH.includes(x.category)).map((x) => [x.category, i18n.code('academy.step', x.category)] as const)]} onChange={show} />
      </div>
      {!list.length ? <Empty title={t('academy.nobody')}><p>{t('academy.nobodyHint')}</p></Empty> : <ul className="prospects">{list.slice(0, many).map((x) => <Card key={x.p.id} club={club} x={x} mine={mine} reload={reload} />)}</ul>}
      {list.length > many && <div className="actions"><button type="button" className="btn plain" onClick={() => setMany(many + PAGE)}>{t('app.more')}</button></div>}
    </Panel>
  );
}

const OUTCOMES = ['promoted', 'not_renewed', 'released'] as const;
/** O que a virada do ano fará com a base se ninguém decidir antes. É conta do servidor. */
function YearEnd({ clubId }: { clubId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getSeasonPreview', { params: { clubId } }, WORLD_REFRESH);
  return (
    <Panel title={t('academy.yearEnd')}>
      <Loaded query={query}>{(d) => {
        const base = d.players.filter((p) => YOUTH.includes(p.category) && p.outcome !== 'renewed');
        return (
          <>
            <p className="hint">{t('academy.yearEndHint', { day: i18n.day(d.turnsOn) })}</p>
            {!base.length ? <p role="status">{t('academy.yearEndNone')}</p> : <div className="fates">{OUTCOMES.map((o) => {
              const who = base.filter((p) => p.outcome === o);
              return who.length > 0 && (
                <details key={o}><summary><strong>{who.length}</strong> {t(`academy.fate.${o}`)}</summary>
                  <ul>{who.map((p) => <li key={p.player.id}><Link to={href.player(p.player.id)}>{p.player.name}</Link><span className="hint">{i18n.code('position.short', p.player.position)}, {t('transfers.years', { n: p.player.age })}. {i18n.code('preview.reason', p.reason)}{p.toCategory && p.toCategory !== p.category && `: ${i18n.code('academy.step', p.toCategory)}`}</span></li>)}</ul>
                </details>
              );
            })}</div>}
          </>
        );
      }}</Loaded>
    </Panel>
  );
}

function useSquads(teams: Club['teams']) {
  const id = (c: Step) => teams.find((x) => x.category === c)?.id;
  // Sem equipe na categoria, repete a leitura de outra: as regras do React pedem o mesmo número de leituras.
  const any = teams[0]!.id, ids = LADDER.map((c) => id(c) ?? any);
  const a = useQuery('getSquad', { params: { teamId: ids[0]! } }, WORLD_REFRESH), b = useQuery('getSquad', { params: { teamId: ids[1]! } }, WORLD_REFRESH), c = useQuery('getSquad', { params: { teamId: ids[2]! } }, WORLD_REFRESH);
  const all = [a, b, c], found = LADDER.flatMap((category, i): Team[] => { const d = all[i]!.data; return id(category) && d ? [{ id: ids[i]!, category, players: d.players }] : []; });
  return { ...a, data: all.every((q) => q.data) ? found : undefined, error: all.find((q) => q.error)?.error ?? null, reload: async () => { await Promise.all(all.map((q) => q.reload())); } };
}

function Academy({ club, mine }: { club: Club; mine: MyClub | undefined }) {
  const { i18n: { t } } = useUi();
  const query = useSquads(club.teams), [shown, show] = useState('');
  return (
    <Loaded query={query}>{(teams) => (
      <div className="stack">
        <Ladder clubId={club.id} teams={teams} shown={shown} show={show} />
        <p className="hint">{t('academy.invented')}</p>
        <List key={shown} club={club} all={prospects(teams)} mine={mine} shown={shown} show={show} reload={query.reload} />
        {mine?.permissions.includes('contracts.view') && <YearEnd clubId={club.id} />}
      </div>
    )}</Loaded>
  );
}
export function AcademySection({ club, mine }: { club: Club; mine: MyClub | undefined }) {
  const { i18n: { t } } = useUi();
  if (!club.teams.some((x) => YOUTH.includes(x.category))) return <Empty title={t('academy.none')}><p>{t('academy.noneHint')}</p></Empty>;
  return <Academy club={club} mine={mine} />;
}
