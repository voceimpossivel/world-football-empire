import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { risky } from '../app/daily.ts';
import { useAction, useQuery } from '../app/data.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Jersey } from '../ui/athlete.tsx';
import { useClubLook } from '../ui/club.tsx';
import { Fresh } from '../ui/fresh.tsx';
import { Button, Failure, Loaded, Notice, Panel, Range } from '../ui/kit.tsx';
import '../ui/academy.css';
import { RestRisky } from './daily.tsx';

type Training = Routes['getTraining']['response'];
type Plan = Training['next'];
const TIRED = 8;
/** Acima disto ninguém pede cuidado: a lista inteira fica recolhida. */
const RESTED = .85;
const PRESETS = [['light', 30], ['normal', 50], ['hard', 75]] as const;
const band = (intensity: number) => intensity < 40 ? 'light' : intensity > 60 ? 'hard' : 'normal';
const FOCUS = ['balanced', 'physical', 'technical', 'tactical', 'goalkeeping'] as const;

function NextWeek({ teamId, data, reload }: { teamId: string; data: Training; reload: () => Promise<void> }) {
  const { i18n, say } = useUi();
  const { t } = i18n;
  const next: Plan = data.next;
  // O que a pessoa não tocou segue o servidor: outro membro do clube pode mudar o plano enquanto a tela está aberta.
  const [touched, touch] = useState<Partial<Pick<Plan, 'focus' | 'intensity'>>>({});
  const { focus, intensity } = { ...next, ...touched };
  const { busy, error, run } = useAction();
  const dirty = focus !== next.focus || intensity !== next.intensity;
  const save = async () => {
    if (await run(async (call) => { await call('putTraining', { params: { teamId }, body: { weekStart: next.weekStart, focus, intensity } }); await reload(); touch({}); })) say(t('training.saved'));
  };
  return (
    <Panel title={t('training.next', { day: i18n.day(next.weekStart) })} aside={<p className="hint">{t(`training.source.${next.source}`)}</p>}>
      {!data.canEdit && <Notice kind="info"><p>{t('training.readOnly')}</p></Notice>}
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <fieldset className="plans" disabled={!data.canEdit}>
          <legend>{t('training.focus')}</legend>
          {FOCUS.map((f) => (
            <label key={f}><input type="radio" name="focus" value={f} checked={focus === f} onChange={() => touch({ ...touched, focus: f })} /><span><strong>{t(`training.focus.${f}`)}</strong><span>{t(`training.focusHint.${f}`)}</span></span></label>
          ))}
        </fieldset>
        <Range label={t('training.intensity')} hint={t('training.intensityHint')} value={intensity} disabled={!data.canEdit} onChange={(n) => touch({ ...touched, intensity: n })} />
        {data.canEdit && <div className="presets">{PRESETS.map(([key, n]) => <button key={key} type="button" className="btn" aria-pressed={intensity === n} onClick={() => touch({ ...touched, intensity: n })}>{t(`training.preset.${key}`, { n })}</button>)}</div>}
        <p className="change" data-band={band(intensity)}>{t(`training.band.${band(intensity)}`)}</p>
        <Failure error={error} />
        {data.canEdit && <div className="actions"><Button type="submit" kind="primary" busy={busy} disabled={!dirty}>{t('app.save')}</Button></div>}
      </form>
    </Panel>
  );
}

/** Quem o departamento médico não deixaria treinar forte amanhã, com o descanso a um toque. */
function Overloaded({ teamId }: { teamId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getSquadLife', { params: { teamId } }, WORLD_REFRESH);
  return (
    <Loaded query={query}>{(life) => {
      const list = life.players.filter((p) => risky(p) && !p.injured);
      const resting = list.every((p) => p.training.tomorrow.load === 'rest');
      return (
        <Panel title={t('training.overloaded')}>
          {!list.length ? <p>{t('training.overloadedNone')}</p> : <>
            {resting && <p>{t('training.allResting', { n: list.length })}</p>}
            <ul className="overloaded">{list.map((p) => (
              <li key={p.playerId}><Link to={href.player(p.playerId)}>{p.name}</Link>
                <span className="hint">{[...p.risk!.reasons.map((r) => t(`daily.riskWhy.${r}`)), ...(!resting && p.training.tomorrow.load === 'rest' ? [t('training.resting')] : [])].join(' · ')}</span></li>
            ))}</ul>
            <RestRisky life={life} reload={query.reload} />
          </>}
        </Panel>
      );
    }}</Loaded>
  );
}

const SHOWN = 6, CHIPS = 3;
/** Abaixo disto o número arredondado diria +0,0. */
const SEEN = .05;

/** O que o treino mudou em cada um: pontos inteiros quase não saem num mês, então vale o que andou de fato. */
function Results({ teamId }: { teamId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getTrainingResults', { params: { teamId } }, WORLD_REFRESH);
  const [span, setSpan] = useState<'week' | 'month'>('week'), [all, setAll] = useState(false);
  const points = new Intl.NumberFormat(i18n.locale, { maximumFractionDigits: 1, signDisplay: 'exceptZero' });
  return (
    <Loaded query={query}>{(d) => {
      const { since, summary, players } = d[span];
      const moved = players.map((p) => ({ ...p, seen: p.changes.filter((c) => c.delta !== 0 || Math.abs(c.progress) >= SEEN).sort((a, b) => Math.abs(b.progress) - Math.abs(a.progress)) })).filter((p) => p.seen.length);
      return (
        <Panel title={t('training.results')}>
          <div className="presets">{(['week', 'month'] as const).map((k) => <button key={k} type="button" className="btn" aria-pressed={span === k} onClick={() => setSpan(k)}>{t(`training.results.${k}`)}</button>)}</div>
          {since === null ? <p>{t('training.results.none')}</p> : <>
            <p><strong>{summary.improved + summary.declined ? t('training.results.summary', { up: summary.improved, down: summary.declined, n: summary.players }) : t('training.results.whole')}</strong></p>
            {summary.focus !== 'balanced' && summary.focusImproved + summary.focusDeclined > 0 && <p className="hint">{t('training.results.focus', { focus: t(`training.focus.${summary.focus}`), up: summary.focusImproved, down: summary.focusDeclined })}</p>}
            <p className="hint">{t('training.results.since', { day: i18n.day(since) })}</p>
            {!moved.length ? <p>{t('training.results.still')}</p> : <ul className="trained">{moved.slice(0, all ? undefined : SHOWN).map((p) => (
              <li key={p.playerId}>
                <Link to={href.player(p.playerId)}>{p.name}</Link>
                <span className="hint">{p.minutes ? t('training.results.minutes', { n: p.minutes }) : t('training.results.bench')}</span>
                <ul>{p.seen.slice(0, CHIPS).map((c) => <li key={c.attribute} data-way={c.progress < 0 || c.delta < 0 ? 'down' : 'up'}>{t(`attribute.${c.attribute}`)} <strong>{points.format(c.delta || c.progress)}</strong></li>)}</ul>
              </li>
            ))}</ul>}
            {!all && moved.length > SHOWN && <div className="actions"><Button onClick={() => setAll(true)}>{t('training.all', { n: moved.length })}</Button></div>}
          </>}
        </Panel>
      );
    }}</Loaded>
  );
}

export function TrainingSection({ teamId }: { teamId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getTraining', { params: { teamId } }, WORLD_REFRESH), club = useClubLook();
  // O elenco inteiro passa de trinta: o que pede atenção vem primeiro, e o resto a um toque.
  const [all, setAll] = useState(false), [open, setOpen] = useState(false);
  return (
    <Loaded query={query}>{(d) => {
      const rested = !open && d.players.every((p) => p.condition !== null && p.condition >= RESTED);
      return (
      <div className="stack">
        <Overloaded teamId={teamId} />
        <Results teamId={teamId} />
        <div className="columns">
        <Panel title={t('training.current', { day: i18n.day(d.current.weekStart) })} aside={<p className="hint">{t(`training.source.${d.current.source}`)}</p>}>
          <dl className="facts"><div><dt>{t('training.focus')}</dt><dd>{t(`training.focus.${d.current.focus}`)}</dd></div><div><dt>{t('training.intensity')}</dt><dd>{d.current.intensity}</dd></div></dl>
          <p className="hint">{t('training.currentHint')} <Link to={href.club(d.clubId, 'daily')}>{t('training.toDaily')}</Link></p>
        </Panel>
        <NextWeek key={d.next.weekStart} teamId={teamId} data={d} reload={query.reload} />
        </div>
        <Panel title={t('training.condition')}>
          {rested ? <><p>{t('training.rested', { n: d.players.length })}</p><div className="actions"><Button onClick={() => { setOpen(true); setAll(true); }}>{t('training.all', { n: d.players.length })}</Button></div></> : <>
          <p className="hint">{t('training.conditionHint')}</p>
          <ul className="fit">{[...d.players].sort((a, b) => (a.condition ?? 2) - (b.condition ?? 2) || a.name.localeCompare(b.name, i18n.locale)).slice(0, all ? undefined : TIRED).map((p) => (
            <li key={p.playerId}><Jersey id={p.playerId} name={p.name} club={club} keeper={false} /><span><Link to={href.player(p.playerId)}>{p.name}</Link>{p.condition !== null && <Fresh value={p.condition} />}</span>{p.condition === null ? <span className="hint">{t('training.noCondition')}</span> : <strong>{i18n.percent(p.condition)}</strong>}</li>
          ))}</ul>
          {!all && d.players.length > TIRED && <div className="actions"><Button onClick={() => setAll(true)}>{t('training.all', { n: d.players.length })}</Button></div>}
          </>}
        </Panel>
      </div>
      );
    }}</Loaded>
  );
}
