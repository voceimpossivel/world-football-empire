import type { Routes } from '../api/v1.gen.ts';
import { useUi } from '../app/context.tsx';

export type Zone = NonNullable<Routes['getStandings']['response']['zones']>[number];
/** A cor de cada destino, do que mais vale ao que menos vale: na colocação com vários destinos, pinta o primeiro. */
const TONES: readonly (readonly [string, (z: Zone) => boolean])[] = [
  ['title', (z) => z.leads === 'champion'], ['cup', (z) => z.key === 'libertadores_grupos' || z.key === 'champions_league'], ['early', (z) => z.key === 'libertadores_previa' || z.key === 'champions_league_previa'],
  ['up', (z) => z.key === 'promoted'], ['next', (z) => z.leads === 'stage' || z.key === 'acesso_playoff'], ['second', (z) => z.key === 'sudamericana' || z.key === 'europa_league'],
  ['third', (z) => z.key === 'conference_league'], ['risk', (z) => z.key === 'permanencia'], ['down', (z) => z.key === 'relegated'],
];
const rank = (z: Zone) => TONES.findIndex(([, is]) => is(z));

/** Nome de cada zona que a tela conhece. O servidor pode mandar outras, que ficam de fora até ganhar texto. */
export function useZones(zones: readonly Zone[] | null | undefined) {
  const { i18n } = useUi();
  // Dois destinos de fase na mesma tabela (direto às oitavas, ou pela repescagem) pedem cores diferentes.
  const ahead = [...new Set((zones ?? []).filter((z) => z.leads === 'stage').toSorted((a, b) => a.from - b.from).map((z) => z.key))];
  const known = (zones ?? []).flatMap((z) => {
    const group = z.leads === 'stage' ? 'stage' : 'zone', key = z.leads === 'champion' ? 'champion' : z.key ?? '';
    // Playoff numa tabela que dá acesso direto é a disputa das outras vagas de acesso.
    const name = z.leads === 'stage' && key === 'playoff' && zones!.some((x) => x.key === 'promoted') ? i18n.t('zones.playoffUp') : i18n.code(group, key);
    return rank(z) < 0 || name === key ? [] : [{ ...z, name, tone: z.leads === 'stage' && ahead.indexOf(z.key) > 0 ? 'after' : TONES[rank(z)]![0] }];
  }).sort((a, b) => rank(a) - rank(b) || a.from - b.from);
  // "Só os dois melhores terceiros" não se decide olhando um grupo: a legenda explica, a linha não promete.
  return { known, at: (position: number | null) => known.filter((z) => position !== null && z.from <= position && position <= z.to && z.best === null && z.worst === null) };
}

export function Legend({ zones }: { zones: ReturnType<typeof useZones>['known'] }) {
  const { i18n: { t } } = useUi();
  if (!zones.length) return null;
  return (
    <div className="legend">
      <ul aria-label={t('zones.title')}>{zones.map((z) => (
        <li key={`${z.leads}${z.key}${z.from}`} data-tone={z.tone}><strong>{z.from === z.to ? t('dash.place', { n: z.from }) : t('zones.range', { from: z.from, to: z.to })}</strong> {z.name}{z.best !== null && `, ${t('zones.best', { n: z.best })}`}{z.worst !== null && `, ${t('zones.worst', { n: z.worst })}`}{!z.certain && ' †'}</li>
      ))}</ul>
      {zones.some((z) => !z.certain) && <p className="hint">† {t('zones.uncertain')}</p>}
    </div>
  );
}
