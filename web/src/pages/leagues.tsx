import { useState } from 'react';
import type { Routes } from '../api/v1.gen.ts';
import { useUi } from '../app/context.tsx';
import { continentOf, countryName } from '../app/country.ts';
import { Button, Check, Field } from '../ui/kit.tsx';

type Choice = Pick<Routes['getWorldRequests']['response'], 'defaultClubs' | 'options'>;
const CONTINENTS = ['europe', 'africa', 'asia', 'america', 'other'] as const;
type Option = Choice['options'][number] & { label: string };
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// Cabo Verde não tem queda nacional (os clubes vêm das ilhas), e o México e o Canadá não têm acesso nem rebaixamento.
// Nos outros sem, a queda existe na vida real e só falta no jogo: "ainda sem".
const movementOf = (o: Option) => o.code === 'QAT' ? 'ops.move.no' : o.code === 'CPV' ? 'ops.move.islands' : o.code === 'MEX' || o.code === 'CAN' ? 'ops.move.none' : o.adds.includes('second') ? 'ops.move.yes' : 'ops.move.no';

/** As ligas que se somam ao mundo padrão: torneios à vista e os países recolhidos por continente, com busca. */
export function LeaguePicker({ w, picked, onPick }: { w: Choice; picked: ReadonlySet<string>; onPick: (s: ReadonlySet<string>) => void }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const [search, setSearch] = useState(''), query = plain(search.trim());
  const named = (o: Choice['options'][number]): Option => ({ ...o, label: o.adds.includes('continental') ? i18n.code('ops.continental', o.code) : countryName(o.code, i18n.locale) });
  const options = w.options.map(named).sort((a, b) => a.label.localeCompare(b.label, i18n.locale));
  const set = (codes: string[], on: boolean) => { const s = new Set(picked); for (const c of codes) if (on) s.add(c); else s.delete(c); onPick(s); };
  const list = (shown: Option[], hint: (o: Option) => string[]) => <div className="choice-list">{shown.map((o) => (
    <Check key={o.code} label={o.label} checked={picked.has(o.code)} onChange={(on) => set([o.code], on)} hint={[...hint(o), ...(o.clubs ? [t('ops.moreClubs', { n: o.clubs })] : [])].join(' · ')} />
  ))}</div>;
  // O que o país soma, sempre no mesmo formato; o acesso e a queda vêm logo depois.
  const whatOf = (o: Option): string => {
    const top = o.adds.includes('first') || o.adds.includes('league'), second = o.adds.includes('second');
    const divisions = top && second ? t('ops.what.two') : top ? i18n.code('ops.adds', 'first') : second ? i18n.code('ops.adds', 'second') : null;
    return [divisions, o.adds.includes('cup') ? i18n.code('ops.adds', 'cup') : null].filter(Boolean).join(', ');
  };
  const countries = options.filter((o) => !o.adds.includes('continental'));
  // Atalhos: o padrão já traz as ligas grandes; aqui se escolhe só o que se soma a elas.
  const regionOf = (g: string) => countries.filter((o) => continentOf(o.code) === g).map((o) => o.code);
  const regions = CONTINENTS.filter((g) => regionOf(g).length);
  // Cada continente liga ou desliga o seu grupo; os outros marcados ficam como estão.
  const toggleRegion = (g: string) => {
    const codes = regionOf(g), on = codes.every((c) => picked.has(c));
    set(codes, !on);
  };
  return <>
    <div className="pills" role="group" aria-label={t('ops.preset.label')}>
      <Button kind="quiet" aria-pressed={picked.size === 0} onClick={() => onPick(new Set())}>{t('ops.preset.none')}</Button>
      <Button kind="quiet" aria-pressed={picked.size === options.length} onClick={() => onPick(new Set(options.map((o) => o.code)))}>{t('ops.preset.all')}</Button>
      {regions.map((g) => {
        const codes = regionOf(g), n = codes.filter((c) => picked.has(c)).length;
        return <Button key={g} kind="quiet" aria-pressed={n === codes.length} onClick={() => toggleRegion(g)}>{`${i18n.code('ops.continent', g)} ${n} ${t('ops.of')} ${codes.length}`}</Button>;
      })}
    </div>
    <fieldset className="choices">
      <legend>{t('ops.group.continental')}</legend>
      {list(options.filter((o) => o.adds.includes('continental')), () => [])}
    </fieldset>
    <fieldset className="choices">
      <legend>{t('ops.group.countries')}</legend>
      <Field label={t('ops.search')} type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
      {CONTINENTS.map((g) => {
        const all = countries.filter((o) => continentOf(o.code) === g), shown = all.filter((o) => plain(o.label).includes(query));
        if (!shown.length) return null;
        // Os países um a um não entram no "marcar todos": cada um pesa no tempo do dia.
        const together = shown.filter((o) => !o.adds.includes('first')).map((o) => o.code), on = together.every((c) => picked.has(c)), name = i18n.code('ops.continent', g);
        const marked = all.filter((o) => picked.has(o.code)).length;
        return (
          <details key={g} className="continent" open={query ? true : undefined}>
            <summary>{name}{marked ? <span> · {t('ops.picked', { n: marked })}</span> : null}</summary>
            {together.length ? <Button kind="quiet" aria-label={`${t(on ? 'ops.pickNone' : 'ops.pickAll')}: ${name}`} onClick={() => set(together, !on)}>{t(on ? 'ops.pickNone' : 'ops.pickAll')}</Button> : null}
            {list(shown, (o) => [whatOf(o), t(movementOf(o))])}
          </details>
        );
      })}
    </fieldset>
    <div aria-hidden="true" className="picked-room" />
  </>;
}

/** Quantos clubes a escolha dá. Juntas, as ligas podem somar menos: há clube em mais de uma. */
export function LeagueTotal({ w, picked }: { w: Choice; picked: ReadonlySet<string> }) {
  const { i18n } = useUi();
  const more = w.options.filter((o) => picked.has(o.code)).reduce((n, o) => n + o.clubs, 0);
  return <div className="picked-bar" role="status">{i18n.t('ops.barLine', { clubs: i18n.number(w.defaultClubs + more), leagues: picked.size })}</div>;
}
