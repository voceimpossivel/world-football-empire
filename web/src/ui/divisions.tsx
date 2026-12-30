import { useState } from 'react';
import { useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import './academy.css';

type Country = { id: string; name: string };

/** País que abre a lista, pela língua da tela. */
export const HOME = { 'pt-BR': 'BRA', en: 'ENG', es: 'ESP' };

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
