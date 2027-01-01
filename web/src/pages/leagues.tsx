import type { Routes } from '../api/v1.gen.ts';
import { useUi } from '../app/context.tsx';
import { countryName } from '../app/country.ts';
import { Button, Check } from '../ui/kit.tsx';

type Choice = Pick<Routes['getWorldRequests']['response'], 'defaultClubs' | 'options'>;
const GROUPS = ['continental', 'league', 'more', 'single'] as const;

/** As ligas que se somam ao mundo padrão, com o tamanho que ele vai ter. */
export function LeaguePicker({ w, picked, onPick }: { w: Choice; picked: ReadonlySet<string>; onPick: (s: ReadonlySet<string>) => void }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const label = (code: string, adds: Choice['options'][number]['adds']) => (adds[0] === 'continental' ? i18n.code('ops.continental', code) : countryName(code, i18n.locale));
  const groups = GROUPS.map((g) => ({ g, options: w.options.filter((o) => (o.adds.some((a) => a === 'continental') ? 'continental' : o.adds.some((a) => a === 'first') ? 'single' : o.adds.some((a) => a === 'league') ? 'league' : 'more') === g).map((o) => ({ ...o, label: label(o.code, o.adds) })).sort((a, b) => a.label.localeCompare(b.label, i18n.locale)) }));
  const set = (codes: string[], on: boolean) => { const s = new Set(picked); for (const c of codes) if (on) s.add(c); else s.delete(c); onPick(s); };
  return <>{groups.map(({ g, options }) => {
    const codes = options.map((o) => o.code), all = codes.every((c) => picked.has(c));
    return (
      <fieldset key={g} className="choices">
        <legend>{i18n.code('ops.group', g)}</legend>
        {g === 'single' ? null : <Button kind="quiet" aria-label={`${t(all ? 'ops.pickNone' : 'ops.pickAll')}: ${i18n.code('ops.group', g)}`} onClick={() => set(codes, !all)}>{t(all ? 'ops.pickNone' : 'ops.pickAll')}</Button>}
        <div className="choice-list">{options.map((o) => (
          <Check key={o.code} label={o.label} checked={picked.has(o.code)} onChange={(on) => set([o.code], on)}
            hint={[...(g === 'continental' ? [] : [o.adds.map((a) => i18n.code('ops.adds', a)).join(', ')]), ...(o.clubs ? [t('ops.moreClubs', { n: o.clubs })] : [])].join(' · ')} />
        ))}</div>
      </fieldset>
    );
  })}</>;
}

/** Quantos clubes a escolha dá. Juntas, as ligas podem somar menos: há clube em mais de uma. */
export function LeagueTotal({ w, picked }: { w: Choice; picked: ReadonlySet<string> }) {
  const { i18n } = useUi();
  const more = w.options.filter((o) => picked.has(o.code)).reduce((n, o) => n + o.clubs, 0);
  return <><p role="status">{i18n.t(more ? 'ops.upTo' : 'ops.exactly', { n: i18n.number(w.defaultClubs + more) })}</p><p className="hint">{i18n.t('ops.heavier')}</p></>;
}
