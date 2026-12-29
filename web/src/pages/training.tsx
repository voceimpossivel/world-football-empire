import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { Link, useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { href } from '../app/paths.ts';
import { Bar, Button, Failure, Loaded, Notice, Panel, Range, Select, TableWrap } from '../ui/kit.tsx';

type Training = Routes['getTraining']['response'];
type Plan = Training['next'];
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
        <Failure error={error} />
        {data.canEdit && <div className="actions"><Button type="submit" kind="primary" busy={busy} disabled={!dirty}>{t('app.save')}</Button></div>}
      </form>
    </Panel>
  );
}

export function TrainingSection({ teamId }: { teamId: string }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const query = useQuery('getTraining', { params: { teamId } }, WORLD_REFRESH);
  return (
    <Loaded query={query}>{(d) => (
      <div className="stack">
        <Panel title={t('training.current', { day: i18n.day(d.current.weekStart) })} aside={<p className="hint">{t(`training.source.${d.current.source}`)}</p>}>
          <dl className="facts"><div><dt>{t('training.focus')}</dt><dd>{t(`training.focus.${d.current.focus}`)}</dd></div><div><dt>{t('training.intensity')}</dt><dd>{d.current.intensity}</dd></div></dl>
        </Panel>
        <NextWeek key={d.next.weekStart} teamId={teamId} data={d} reload={query.reload} />
        <Panel title={t('training.condition')}>
          <p className="hint">{t('training.conditionHint')}</p>
          <TableWrap><table>
            <thead><tr><th scope="col">{t('squad.name')}</th><th scope="col">{t('squad.condition')}</th></tr></thead>
            <tbody>{[...d.players].sort((a, b) => (a.condition ?? 2) - (b.condition ?? 2) || a.name.localeCompare(b.name, i18n.locale)).map((p) => (
              <tr key={p.playerId}><th scope="row"><Link to={href.player(p.playerId)}>{p.name}</Link></th><td className="with-bar">{p.condition === null ? t('training.noCondition') : <><span className="num">{i18n.percent(p.condition)}</span><Bar value={p.condition * 100} /></>}</td></tr>
            ))}</tbody>
          </table></TableWrap>
        </Panel>
      </div>
    )}</Loaded>
  );
}
