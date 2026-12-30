import { readFileSync } from 'node:fs';
/** As conferências do catálogo, que vêm da lista oficial de 2027: conferem o mapa de estados do jogo. */
export function currentCatalog(): { leste: string[]; oeste: string[]; all: string[] } {
  const f = JSON.parse(readFileSync(new URL('../src/app/universe/clubs/countries/USA.json', import.meta.url), 'utf8')) as { competitions: { competition: string; season: number; entries: Record<string, string[]> }[] };
  const { leste, oeste } = f.competitions.find((c) => c.competition === 'Major League Soccer' && c.season === 2027)!.entries as { leste: string[]; oeste: string[] };
  return { leste, oeste, all: [...leste, ...oeste] };
}
