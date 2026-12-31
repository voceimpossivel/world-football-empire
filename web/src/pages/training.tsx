import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Jersey } from '../ui/athlete.tsx';
import { useClubLook } from '../ui/club.tsx';
import { Fresh } from '../ui/fresh.tsx';
import { Button, Failure, Loaded, Notice, Panel, Range, Select } from '../ui/kit.tsx';
import '../ui/academy.css';

type Training = Routes['getTraining']['response'];
type Plan = Training['next'];
const TIRED = 8;
/** Acima disto ninguém pede cuidado: a lista inteira fica recolhida. */
const RESTED = .95;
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
        <Select label={t('training.focus')} hint={t(`training.focusHint.${focus}`)} value={focus} disabled={!data.canEdit} options={FOCUS.map((f) => [f, t(`training.focus.${f}`)] as const)} onChange={(f) => touch({ ...touched, focus: f })} />
        <Range label={t('training.intensity')} hint={t('training.intensityHint')} value={intensity} disabled={!data.canEdit} onChange={(n) => touch({ ...touched, intensity: n })} />
        {data.canEdit && <div className="presets">{PRESETS.map(([key, n]) => <button key={key} type="button" className="btn" aria-pressed={intensity === n} onClick={() => touch({ ...touched, intensity: n })}>{t(`training.preset.${key}`, { n })}</button>)}</div>}
        <p className="change" data-band={band(intensity)}>{t(`training.band.${band(intensity)}`)}</p>
        <Failure error={error} />
        {data.canEdit && <div className="actions"><Button type="submit" kind="primary" busy={busy} disabled={!dirty}>{t('app.save')}</Button></div>}
      </form>
    </Panel>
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
