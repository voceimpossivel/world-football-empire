import type { Routes } from '../api/v1.gen.ts';
import type { Attribute } from '../app/game.ts';
import { useUi } from '../app/context.tsx';
import { useAction, useQuery } from '../app/data.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { useMe } from '../app/me.tsx';
import { Link } from '../app/context.tsx';
import { href } from '../app/paths.ts';
import { Button, Notice, Panel, useErrorText } from './kit.tsx';

type Watch = NonNullable<Routes['getPlayer']['response']['watch']>;

/** Observação de um atleta de base de outro clube: pede o relatório, mostra a faixa e quando chega. */
const SEEN = 'wfe.scoutSeen';
const read = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') ?? d; } catch { return d; } };
/** Marca o último relatório como visto, para o aviso do Início não repetir. */
export function markReportSeen(playerId: string, on: string) { const seen = read<Record<string, string>>(SEEN, {}); localStorage.setItem(SEEN, JSON.stringify({ ...seen, [playerId]: on })); }

export function Scout({ playerId, name, universeId, keeper, watch, reload }: { playerId: string; name: string; universeId: string; keeper: boolean; watch: Watch; reload: () => Promise<void> }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const errorText = useErrorText();
  if (watch.lastReportOn) markReportSeen(playerId, watch.lastReportOn);
  const mine = useMe().clubs.find((c) => c.universeId === universeId);
  const act = useAction();
  const watching = watch.watching;
  const stop = async () => {
    if (!mine) return;
    const ok = await act.run((call) => call('stopPotentialWatch', { params: { clubId: mine.id, playerId } }));
    if (ok) await reload();
  };
  const blocked = watch.blocked;
  const ask = async () => {
    if (!mine) return;
    const ok = await act.run((call) => call('watchPotential', { params: { clubId: mine.id, playerId }, body: { costCents: watch.costCents } }));
    if (ok) await reload();
  };
  return (
    <Panel title={t('scout.title')}>
      <p className="hint">{t('scout.hint')}</p>
      {watching ? (
        <>
          <p className="scout-state"><strong>{t('scout.watching', { value: i18n.money(watch.costCents), day: watch.nextReportOn ? i18n.day(watch.nextReportOn) : '—' })}</strong></p>
          <Button kind="plain" disabled={!mine || act.busy} onClick={() => void stop()}>{t('scout.stop')}</Button>
        </>
      ) : (
        <>
          {watch.lastReportOn
            ? <p className="hint">{t('scout.renew', { value: i18n.money(watch.costCents) })}</p>
            : <p className="hint">{t('scout.cost', { value: i18n.money(watch.costCents) })}</p>}
          {blocked && <p className="hint">{t(`scout.blocked.${blocked}`)}</p>}
          <Button kind={watch.lastReportOn ? 'plain' : 'primary'} disabled={!mine || blocked !== null || act.busy} onClick={() => void ask()}>{t(watch.lastReportOn ? 'scout.again' : 'scout.ask')}</Button>
        </>
      )}
      {act.error !== null && act.error !== undefined && <Notice kind="error">{errorText(act.error)}</Notice>}
      {watch.low !== null && watch.high !== null && (
        <p className="num">{t('scout.range', { low: watch.low, high: watch.high, initialLow: watch.initialLow ?? watch.low, initialHigh: watch.initialHigh ?? watch.high })}</p>
      )}
      {watch.narrowsBy !== null && watch.narrowsBy > 0 && <p className="hint">{t('scout.narrows', { n: watch.narrowsBy, s: watch.narrowsBy === 1 ? '' : 's' })}</p>}
      {watch.lastReportOn && <p className="hint">{t('scout.lastReport', { day: i18n.day(watch.lastReportOn) })}</p>}
      {watch.attributes && <Attributes list={watch.attributes} keeper={keeper} />}
    </Panel>
  );
}

type GroupKey = 'scout.group.physical' | 'scout.group.technical' | 'scout.group.mental' | 'scout.group.keeper';
const GROUPS: [GroupKey, Attribute[], boolean][] = [
  ['scout.group.physical', ['pace', 'acceleration', 'stamina', 'strength'], true],
  ['scout.group.technical', ['passing', 'dribbling', 'finishing', 'tackling'], false],
  ['scout.group.mental', ['positioning', 'composure'], false],
  ['scout.group.keeper', ['goalkeeping'], true],
];

/** Atributos em faixa, por grupo, com uma barra que mostra de onde a faixa vai. Goleiro vê o grupo de goleiro; atleta de linha não. */
function Attributes({ list, keeper }: { list: NonNullable<Watch['attributes']>; keeper: boolean }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const by = new Map(list.map((x) => [x.attribute, x]));
  return (
    <div className="scout-attrs">
      {GROUPS.map(([title, attrs]) => {
        const rows = attrs.filter((a) => (a === 'goalkeeping') === keeper).map((a) => by.get(a)).filter((x): x is NonNullable<typeof x> => Boolean(x));
        if (!rows.length) return null;
        return (
          <section key={title} className="scout-group">
            <h4>{t(title)}</h4>
            {rows.map((x) => (
              <div key={x.attribute} className="scout-row">
                <span>{t(`attribute.${x.attribute}`)}</span>
                <span className="num">{x.low} a {x.high}</span>
                <span className="scout-track" aria-hidden="true"><span style={{ left: `${x.low}%`, width: `${Math.max(1, x.high - x.low)}%` }} /></span>
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}

/** Aviso no Início: atletas em observação deste clube (lista do servidor, vale em qualquer aparelho) com relatório novo. */
export function ScoutNotices() {
  const clubs = useMe().clubs;
  return <>{clubs.map((c) => <ClubScouts key={c.id} clubId={c.id} />)}</>;
}

function ClubScouts({ clubId }: { clubId: string }) {
  const q = useQuery('potentialWatches', { params: { clubId } }, WORLD_REFRESH);
  return <>{(q.data?.watches ?? []).map((w) => <ScoutNotice key={w.playerId} w={w} />)}</>;
}

type Item = { playerId: string; name: string; reportsDone: number; lastReportOn: string | null };

function ScoutNotice({ w }: { w: Item }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const seen = read<Record<string, string>>(SEEN, {})[w.playerId] ?? null;
  if (!w.lastReportOn || w.lastReportOn === seen) return null;
  return (
    <Notice kind="info">
      <p>{t('scout.news', { name: w.name, day: i18n.day(w.lastReportOn) })} <Link to={href.player(w.playerId)}>{t('scout.see')}</Link></p>
    </Notice>
  );
}
