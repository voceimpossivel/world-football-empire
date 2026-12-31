import { useState } from 'react';
import { useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { Select } from './kit.tsx';
import './academy.css';

type Country = { id: string; name: string };
type Listed = Country & { code: string; continent: string | null; clubs: number };

/** País que abre a lista, pela língua da tela. */
export const HOME = { 'pt-BR': 'BRA', en: 'ENG', es: 'ESP' };

/** País com que a tela começa: o da língua, se tiver clubes, ou o primeiro que tiver. */
export const homeCountry = (countries: readonly Listed[], locale: keyof typeof HOME): string =>
  (countries.find((c) => c.code === HOME[locale] && c.clubs) ?? countries.find((c) => c.clubs))?.id ?? '';

/** Os países que têm clubes, juntos por continente, com o continente da língua primeiro. */
export function CountrySelect({ countries, value, onChange, all }: { countries: readonly Listed[]; value: string; onChange: (id: string) => void; /** Oferece também todos os países juntos. */ all?: boolean }) {
  const { i18n: { t, locale } } = useUi();
  const home = countries.find((c) => c.code === HOME[locale])?.continent;
  const groups = new Map<string, Country[]>();
  for (const c of countries) if (c.clubs) groups.set(c.continent ?? '', [...groups.get(c.continent ?? '') ?? [], c]);
  const sorted = [...groups].sort(([a], [b]) => Number(b === home) - Number(a === home) || a.localeCompare(b, locale));
  return (
    <Select label={t('universes.country')} value={value} onChange={onChange} options={all ? [['', t('universes.allCountries')]] : []}
      groups={sorted.map(([continent, list]) => [continent, list.map((c) => [c.id, c.name] as const)] as const)} />
  );
}

/**
 * As divisões do país, para escolher o clube por Série A, B, C ou D. tier: a marcada, nulo para todas, indefinido enquanto carrega.
 * Começa na primeira divisão; um país sem divisões no mundo mostra todos.
 */
export function useDivisions(universeId: string, country: Country | undefined) {
  const [picked, pick] = useState<number | null>(1);
  const query = useQuery('getUniverseCompetitions', { params: { universeId } });
  const names = new Map<number, string>();
  for (const c of query.data?.competitions ?? []) {
    // "Série A do Brasil" dentro do Brasil é só "Série A".
    if (country && c.country?.id === country.id && c.category === 'men_first' && c.tier !== null && c.format !== 'cup' && !c.decider) names.set(c.tier, c.name.replace(new RegExp(` d[aeo]s? ${country.name}$`), ''));
  }
  const list = [...names].sort(([a], [b]) => a - b);
  const loading = !query.data && !query.error && country !== undefined;
  const tier = loading ? undefined : picked !== null && names.has(picked) ? picked : picked === null ? null : list[0]?.[0] ?? null;
  return { list, tier, pick };
}

export function DivisionPicker({ divisions: { list, tier, pick }, all }: { divisions: ReturnType<typeof useDivisions>; /** Oferece também todos os clubes, com os que não têm divisão. */ all?: boolean }) {
  const { i18n: { t } } = useUi();
  if (list.length < 2) return null;
  return (
    <div className="segments divisions" role="group" aria-label={t('universes.division')}>
      {list.map(([n, name]) => <button key={n} type="button" aria-pressed={tier === n} onClick={() => pick(n)}>{name}</button>)}
      {all && <button type="button" aria-pressed={tier === null} onClick={() => pick(null)}>{t('universes.allCountries')}</button>}
    </div>
  );
}
