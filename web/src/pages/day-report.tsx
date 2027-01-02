import type { ReactNode } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useAction, useQuery, refreshAll } from '../app/data.ts';
import { mainLeague } from '../app/game.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Button, Failure, Panel } from '../ui/kit.tsx';
import '../ui/daily.css';
import { useCompetitions, type DashClub } from './dashboard.tsx';

type Data = Routes['getDayReport']['response'];
type Man = Data['players'][number];
/** Quantos nomes cabem numa frase antes de "e mais n". */
const NAMED = 3;

/** O que mudou no elenco desde ontem: uma frase para o que vale para o grupo e, por atleta, só o que pede atenção. */
export function DayNews({ club }: { club: DashClub }) {
  const teamId = mainLeague(useCompetitions(club.id))?.teamId;
  return teamId ? <div id={`desde-ontem-${club.id}`}><Report club={club} teamId={teamId} /></div> : null;
}

/** Uma linha logo abaixo da faixa ao vivo quando há decisão pendente; leva ao bloco do relatório. Sem decisão, não aparece. */
export function DecisionStrip({ club }: { club: DashClub }) {
  const { i18n } = useUi();
  const teamId = mainLeague(useCompetitions(club.id))?.teamId;
  const d = useQuery('getDayReport', { params: { teamId: teamId ?? '' } }, WORLD_REFRESH).data;
  if (!teamId || !d || (!d.compared && !d.match)) return null;
  const n = decisionsOf(club, teamId, d, i18n).length;
  if (!n) return null;
  const text = n === 1 ? i18n.t('day.stripOne', { club: club.name }) : i18n.t('day.strip', { club: club.name, n });
  return <p className="decision-strip"><a href={`#desde-ontem-${club.id}`}>{text} <span aria-hidden="true">›</span></a></p>;
}

const middle = (l: number[]): number => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)]!;

/** As frases do grupo: cansaço, recuperação e ânimo. */
function useGroup(players: Man[]): string[] {
  const { i18n } = useUi();
  const { t } = i18n;
  const lines: string[] = [];
  const moved = (down: boolean) => players.flatMap((p) => (p.condition && p.condition.now < p.condition.before === down ? [p.condition] : []));
  const tired = moved(true), rested = moved(false);
  // O motivo dito é o da maioria: quem cansou e jogou ontem, ou quem cansou só treinando.
  const played = players.filter((p) => p.condition && p.condition.now < p.condition.before && p.match?.minutes).length;
  if (tired.length) lines.push(`${t('day.group.tired', { n: tired.length, before: i18n.percent(middle(tired.map((c) => c.before))), now: i18n.percent(middle(tired.map((c) => c.now))) })} ${t(2 * played >= tired.length ? 'day.group.recovers' : 'day.group.training')}`);
  if (rested.length) lines.push(t('day.group.rested', { n: rested.length, points: Math.round(100 * middle(rested.map((c) => c.now - c.before))) }));
  for (const down of [true, false]) {
    const who = players.filter((p) => p.morale && p.morale.now < p.morale.before === down);
    if (!who.length) continue;
    const count = new Map<string, number>();
    for (const p of who) { const why = p.morale!.why.find((r) => (down ? r.change < 0 : r.change > 0)); if (why) count.set(why.code, (count.get(why.code) ?? 0) + 1); }
    const main = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
    const why = main ? t(`daily.mood.${main as 'team'}`).toLocaleLowerCase(i18n.locale) : '';
    const line = t(main ? (down ? 'day.group.sadWhy' : 'day.group.happyWhy') : down ? 'day.group.sad' : 'day.group.happy', { n: who.length, why });
    lines.push(down && main === 'team' ? `${line} ${t('day.group.passes')}` : line);
  }
  return lines;
}

/** Pendências que pedem decisão hoje, as mesmas que o relatório mostra no alto. O contador da faixa do Início usa esta conta. */
export function decisionsOf(club: DashClub, teamId: string, d: Data, i18n: ReturnType<typeof useUi>['i18n']): ReactNode[] {
  const { t } = i18n;
  const names = (all: string[]) => i18n.names(all.length > NAMED ? [...all.slice(0, NAMED), t('dash.more', { n: all.length - NAMED })] : all);
  const squad = href.team(club.id, 'lineup', teamId), daily = href.team(club.id, 'daily', teamId);

  const alerts: ReactNode[] = [];
  const alert = (key: string, way: 'down' | 'up', text: ReactNode, to: string, act: string) =>
    alerts.push(<li key={key} data-way={way}><span>{text}</span> <Link to={to}>{act}</Link></li>);
  for (const p of d.players) {
    if (p.hurt) alert(`h${p.playerId}`, 'down', <><Link to={href.player(p.playerId)}>{p.name}</Link>: {t('injury.out', { type: t(`injury.type.${p.hurt.type}`), from: i18n.day(p.hurt.expectedFrom), to: i18n.day(p.hurt.expectedTo) })}</>, squad, t('day.act.lineup'));
    if (p.injury === 'back') alert(`b${p.playerId}`, 'up', <><Link to={href.player(p.playerId)}>{p.name}</Link>: {t('day.back')}</>, squad, t('day.act.lineup'));
  }
  if (d.next && d.low.length) alert('low', 'down', t('day.low', { n: d.low.length, day: i18n.day(d.next.day), opponent: d.next.opponent, names: names(d.low.map((p) => `${p.name} ${i18n.percent(p.condition)}`)) }), squad, t('day.act.rest'));
  if (d.next && d.suspended.length) alert('suspended', 'down', t('day.suspended', { opponent: d.next.opponent, names: names(d.suspended.map((p) => p.name)) }), squad, t('day.act.lineup'));
  const unhappy = d.players.filter((p) => p.morale?.why.some((r) => r.code === 'minutes' && r.change < -.02));
  if (unhappy.length) alert('minutes', 'down', t('day.minutes', { names: names(unhappy.map((p) => p.name)) }), daily, t('day.act.talk'));
  const change = (up: boolean) => d.players.flatMap((p) => {
    const g = p.gained.filter((x) => x.delta > 0 === up);
    return g.length ? [`${p.name} (${g.map((x) => `${t(`attribute.${x.attribute as 'pace'}`).toLocaleLowerCase(i18n.locale)} ${x.delta > 0 ? '+' : ''}${x.delta}`).join(', ')})`] : [];
  });
  const better = change(true), worse = change(false), training = href.team(club.id, 'training', teamId);
  if (better.length) alert('better', 'up', t('day.better', { names: names(better) }), training, t('day.act.training'));
  if (worse.length) alert('worse', 'down', t('day.worse', { names: names(worse) }), training, t('day.act.training'));
  return alerts;
}

function Report({ club, teamId }: { club: DashClub; teamId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const d = useQuery('getDayReport', { params: { teamId } }, WORLD_REFRESH).data;
  const group = useGroup(d?.players ?? []);
  if (!d || (!d.compared && !d.match)) return null;
  const names = (all: string[]) => i18n.names(all.length > NAMED ? [...all.slice(0, NAMED), t('dash.more', { n: all.length - NAMED })] : all);
  const alerts = decisionsOf(club, teamId, d, i18n);
  const scorers = d.players.flatMap((p) => (p.match?.goals ? [p.match.goals > 1 ? `${p.name} (${p.match.goals})` : p.name] : []));

  return (
    <Panel title={t('day.title')}>
      {alerts.length > 0 ? <ul className="day-news">{alerts}</ul> : <p className="hint quiet">{t('day.quiet')}</p>}
      <Meeting teamId={teamId} />
      <Assistant teamId={teamId} on={d.assistant.on} />
      {d.match && <p><strong>{t(d.match.goalsFor > d.match.goalsAgainst ? 'day.won' : d.match.goalsFor < d.match.goalsAgainst ? 'day.lost' : 'day.drew', { opponent: d.match.opponent, score: `${d.match.goalsFor}–${d.match.goalsAgainst}` })}</strong>{scorers.length > 0 && ` ${t('day.scorers', { names: i18n.names(scorers) })}`}</p>}
      {group.map((line) => <p key={line}>{line}</p>)}
      {/* Quem voltou do descanso aparece com o que a condição fez desde a última leitura. */}
      {d.rested.length > 0 && <p>{t('day.rested', { names: names(d.rested.map((r) => { const c = d.players.find((p) => p.playerId === r.playerId)?.condition; return c && c.now > c.before ? t('day.recovered', { name: r.name, before: i18n.percent(c.before), now: i18n.percent(c.now) }) : r.name; })) })}</p>}
      {(['rest', 'light', 'back'] as const).map((k) => d.assistant[k].length > 0 && <p key={k}>{t(`day.assistant.${k}`, { names: names(d.assistant[k].map((p) => p.name)) })}</p>)}
    </Panel>
  );
}

/** A resposta à queda de ânimo do grupo: só aparece com a equipe em baixa, ou no dia em que a reunião aconteceu. */
/** Entrega a rotina ao auxiliar, ou a toma de volta. */
export function Assistant({ teamId, on }: { teamId: string; on: boolean }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const life = useQuery('getSquadLife', { params: { teamId } }, WORLD_REFRESH);
  const report = useQuery('getDayReport', { params: { teamId } }, WORLD_REFRESH);
  const { busy, error, run } = useAction();
  if (!life.data?.canTrain) return null;
  const flip = () => void run(async (call) => {
    try { await call('putAssistant', { params: { teamId }, body: { on: !on } }); } finally { await Promise.all([life.reload(), report.reload()]); refreshAll(); }
  });
  return (
    <div className="actions">
      <Failure error={error} />
      <span>{t('day.assistant.title')}: <strong>{t(on ? 'day.assistant.on' : 'day.assistant.off')}</strong></span>
      <Button disabled={busy} onClick={flip}>{t(on ? 'day.assistant.disable' : 'day.assistant.enable')}</Button>
    </div>
  );
}

function Meeting({ teamId }: { teamId: string }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const query = useQuery('getSquadLife', { params: { teamId } }, WORLD_REFRESH), life = query.data;
  const { busy, error, run } = useAction();
  if (!life) return null;
  const { low, last, nextOn } = life.meeting, today = last?.on === life.currentDay;
  if (!today && !(low && life.canLead)) return null;
  const hold = (tone: 'support' | 'demand') => void run(async (call) => {
    try { const r = await call('holdSquadMeeting', { params: { teamId }, body: { tone } }); say(t(`meeting.${r.reaction}`)); } finally { await query.reload(); }
  });
  return (
    <div className="meeting" data-reaction={today ? last!.reaction : undefined}>
      <Failure error={error} />
      {today && <p><strong>{t(`meeting.${last!.reaction}`)}</strong></p>}
      {!today && nextOn && <p className="hint">{t('meeting.again', { day: i18n.day(nextOn) })}</p>}
      {!nextOn && <>
        <p>{t('meeting.ask')}</p>
        <div className="actions"><Button kind="primary" disabled={busy} onClick={() => hold('support')}>{t('meeting.support')}</Button><Button disabled={busy} onClick={() => hold('demand')}>{t('meeting.demand')}</Button></div>
        <p className="hint">{t('meeting.risk')}</p>
        <p className="hint">{t('meeting.chance', { support: i18n.percent(life.meeting.chance.support), demand: i18n.percent(life.meeting.chance.demand) })}</p>
      </>}
    </div>
  );
}
