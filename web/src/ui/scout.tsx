import type { Routes } from '../api/v1.gen.ts';
import { useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { useMe } from '../app/me.tsx';
import { Link } from '../app/context.tsx';
import { href } from '../app/paths.ts';
import { Button, Notice, Panel, useErrorText } from './kit.tsx';

type Watch = NonNullable<Routes['getPlayer']['response']['watch']>;

/** Observação de um atleta de base de outro clube: pede o relatório, mostra a faixa e quando chega. */
type Kept = { universeId: string; playerId: string; name: string };
const KEPT = 'wfe.scouting', SEEN = 'wfe.scoutSeen';
const read = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') ?? d; } catch { return d; } };
/** Lista deste aparelho de quem está em observação (o servidor não lista as observações ainda). */
function keep(entry: Kept) { const all = read<Kept[]>(KEPT, []).filter((x) => x.playerId !== entry.playerId); localStorage.setItem(KEPT, JSON.stringify([...all, entry])); }
/** Marca o último relatório como visto, para o aviso do Início não repetir. */
export function markReportSeen(playerId: string, on: string) { const seen = read<Record<string, string>>(SEEN, {}); localStorage.setItem(SEEN, JSON.stringify({ ...seen, [playerId]: on })); }

export function Scout({ playerId, name, universeId, watch, reload }: { playerId: string; name: string; universeId: string; watch: Watch; reload: () => Promise<void> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const errorText = useErrorText();
  if (watch.lastReportOn) markReportSeen(playerId, watch.lastReportOn);
  const mine = useMe().clubs.find((c) => c.universeId === universeId);
  const act = useAction();
  const watching = watch.watchingUntil !== null;
  const blocked = watch.blocked;
  const ask = async () => {
    if (!mine) return;
    const ok = await act.run((call) => call('watchPotential', { params: { clubId: mine.id, playerId }, body: { costCents: watch.costCents } }));
    if (ok) { keep({ universeId, playerId, name }); await reload(); }
  };
  return (
    <Panel title={t('scout.title')}>
      <p className="hint">{t('scout.hint')}</p>
      {watching ? (
        <p><strong>{t('scout.watching', { day: i18n.day(watch.watchingUntil!) })}</strong></p>
      ) : (
        <>
          <p className="hint">{t('scout.cost', { value: i18n.money(watch.costCents), days: watch.periodDays })}</p>
          {blocked && <p className="hint">{t(`scout.blocked.${blocked}`)}</p>}
          <Button kind="primary" disabled={!mine || blocked !== null || act.busy} onClick={() => void ask()}>{t('scout.ask')}</Button>
        </>
      )}
      {act.error !== null && act.error !== undefined && <Notice kind="error">{errorText(act.error)}</Notice>}
      {watch.low !== null && watch.high !== null && (
        <p className="num">{t('scout.range', { low: watch.low, high: watch.high, initialLow: watch.initialLow ?? watch.low, initialHigh: watch.initialHigh ?? watch.high })}</p>
      )}
      {watch.narrowsBy !== null && watch.narrowsBy > 0 && <p className="hint">{t('scout.narrows', { n: watch.narrowsBy })}</p>}
      {watch.lastReportOn && <p className="hint">{t('scout.lastReport', { day: i18n.day(watch.lastReportOn) })}</p>}
      {watch.attributes && (
        <dl className="scout-attrs" aria-label={t('scout.attributes')}>
          {watch.attributes.map((x) => <div key={x.attribute}><dt>{t(`attribute.${x.attribute}`)}</dt><dd className="num">{x.low} a {x.high}</dd></div>)}
        </dl>
      )}
    </Panel>
  );
}

/** Aviso no Início: um atleta observado por você teve relatório novo, que ainda não foi visto na ficha. */
export function ScoutNotices() {
  const list = read<Kept[]>(KEPT, []);
  return <>{list.map((k) => <ScoutNotice key={k.playerId} k={k} />)}</>;
}

function ScoutNotice({ k }: { k: Kept }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const q = useQuery('getPlayer', { params: { playerId: k.playerId } }, WORLD_REFRESH);
  const on = q.data?.watch?.lastReportOn ?? null;
  const seen = read<Record<string, string>>(SEEN, {})[k.playerId] ?? null;
  if (!on || on === seen) return null;
  return (
    <Notice kind="info">
      <p>{t('scout.news', { name: k.name, day: i18n.day(on) })} <Link to={href.player(k.playerId)}>{t('scout.see')}</Link></p>
    </Notice>
  );
}
