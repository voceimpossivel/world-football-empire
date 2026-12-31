import data from './real-careers.json' with { type: 'json' };
import { factsOf } from './real-quality.ts';
import won from './real-titles.json' with { type: 'json' };

/** Clube, país, empréstimo, de, até, jogos, gols e, no fim, 1 se o clube está no catálogo com esse nome; nulo é "não se sabe", nunca zero. */
type ClubRow = [string, string | null, 0 | 1, number | null, number | null, number | null, number | null, 1?];
/** País, categoria (A, B, olympic, U23, U20...), de, até, jogos, gols. */
type NationRow = [string, string, number | null, number | null, number | null, number | null];
export const CAREERS = data as unknown as { readOn: string; players: { name: string; birth: string; /** Item da Wikidata; falta em quem só veio do artigo. */ item?: string; clubs: ClubRow[]; national: NationRow[]; /** Revisão do artigo lida e a licença dele, quando gravadas. */ revision?: number; license?: string; /** Artigo da Wikipédia (em inglês, ou no idioma de `lang`) de onde vieram os clubes; sem ele, vieram da Wikidata. */ article?: string; lang?: 'pt' }[] };

/**
 * Campeões de cada competição (Wikipédia) e quem estava no clube ou na seleção naquele ano. Só o que não deixa dúvida:
 * o ano de chegada, o de saída e o de empréstimo ficam de fora, então a lista é "pelo menos estes".
 */
export const TITLES = won as unknown as {
  readOn: string; competitions: { name: string; source: string; champions: [number, string][] }[];
  squads: { name: string; team: string; year: number; source: string }[]; players: { name: string; birth: string; titles: [string, string, number[]][] }[];
};

export interface Career {
  /** Dia da leitura: a fonte costuma estar atrasada, então os números são o mínimo sabido até ali. */ readOn: string;
  /** Artigo da Wikipédia (CC BY-SA) ou ficha na Wikidata (CC0), para o crédito; nulo quando só a temporada e os prêmios são conhecidos. */ source: string | null;
  clubs: { name: string; country: string | null; loan: boolean; from: number | null; to: number | null; matches: number | null; goals: number | null; /** Está no catálogo de clubes com este nome e país: pode ser procurado no mundo. */ listed: boolean }[];
  national: { country: string; level: string; from: number | null; to: number | null; matches: number | null; goals: number | null }[];
  lastSeason: { leagues: { league: string; season: string; goals: number; penalties: number }[]; assists: number | null; cleanSheets: number | null } | null;
  /** Prêmios individuais, quase todos desde 2022. O nome fica em português; os anos vão à parte. */ honours: { name: string; years: number[] }[];
  /** Títulos com o clube ou a seleção, pelo menos estes; temporada europeia conta pelo ano em que acaba. */ titles: { name: string; team: string; years: number[] }[];
}

const known = new Map(CAREERS.players.map((p) => [`${p.name}|${p.birth}`, p]));
const champion = new Map(TITLES.players.map((p) => [`${p.name}|${p.birth}`, p.titles]));
const LEAGUE: Record<string, string> = { BRA: 'Série A do Brasil', BR2: 'Série B do Brasil', ENG: 'Inglaterra', ESP: 'Espanha', ITA: 'Itália', GER: 'Alemanha', FRA: 'França' };

/** "Bola de Prata em 2022, 2024 e 2026" vira nome e anos; temporada como 2023/24 conta pelo ano em que acaba. */
export function honour(what: string): Career['honours'][number] {
  const text = what.replace(/, com .*| \(.*\)$/g, ''), m = /^(.*?) (?:em|de) ((?:\d{4}.*))$/.exec(text), said = m?.[2] ?? '';
  const seen = [...said.matchAll(/(\d{4})(?:\/(\d\d))?/g)].map((x) => (x[2] ? Number(x[1]!.slice(0, 2) + x[2]) : Number(x[1])));
  const years = / a /.test(said) && seen.length === 2 ? Array.from({ length: seen[1]! - seen[0]! + 1 }, (_, i) => seen[0]! + i) : seen, name = m?.[1] ?? text;
  return { name: name[0]!.toUpperCase() + name.slice(1), years };
}

/** Peso de um jogo da carreira: a divisão de então não está gravada, então vale o país e, no Brasil, a divisão do clube hoje. */
const BIG = new Set(['ENG', 'ESP', 'ITA', 'GER', 'FRA']);
const YOUTH = /\(base\)|Academy|Juvenil| II$| B$| U\d\d/;
/** Gols por jogo que um atacante ou meia comum faz. */
const RATE: Partial<Record<string, number>> = { CM: .08, AM: .13, RW: .16, LW: .16, ST: .24 };

/**
 * Experiência tirada da carreira gravada: até 3 pelos jogos (240 pesados) e, no ataque, até 1 pelos gols por jogo acima do comum. `null` quando não
 * há número nenhum de jogos gravado (sem carreira, ou só a base): não se sabe, e o atleta fica como o sorteio o fez. `top` e `second` são os
 * clubes das Séries A e B de hoje.
 */
export function experience(name: string, birth: string, position: string, top: ReadonlySet<string>, second: ReadonlySet<string>): number | null {
  const rows = known.get(`${name}|${birth}`)?.clubs.filter(([club, , , , , matches]) => matches !== null && !YOUTH.test(club));
  if (!rows?.length) return null;
  let games = 0, weighted = 0, goals = 0;
  for (const [club, country, , , , matches, scored] of rows) {
    weighted += matches! * (BIG.has(country ?? '') ? 1 : country === 'BRA' && top.has(club) ? 1 : country === 'BRA' && second.has(club) ? .6 : .35);
    if (scored !== null) { games += matches!; goals += scored; }
  }
  const rate = RATE[position];
  return Math.min(3, weighted / 80) + (rate !== undefined && games >= 30 ? Math.min(1, Math.max(0, (goals / games - rate) * 5)) : 0);
}

/** O que o atleta real fez antes do jogo. Só com nome e nascimento iguais: um homônimo não herda a carreira. */
export function careerOf(name: string, birth: string): Career | null {
  const c = known.get(`${name}|${birth}`), f = factsOf({ name, birth }), titles = champion.get(`${name}|${birth}`) ?? [];
  const season = f && (f.season || f.assists !== undefined || f.cleanSheets !== undefined), honours = (f?.awards ?? []).map((a) => honour(a.what));
  if (!c && !season && !honours.length && !titles.length) return null;
  return {
    readOn: CAREERS.readOn, source: !c ? null : c.revision ? `https://${c.lang ?? 'en'}.wikipedia.org/w/index.php?oldid=${c.revision}` : c.article ? `https://${c.lang ?? 'en'}.wikipedia.org/wiki/${encodeURIComponent(c.article.replaceAll(' ', '_'))}` : `https://www.wikidata.org/wiki/${c.item}`,
    clubs: (c?.clubs ?? []).map(([club, country, loan, from, to, matches, goals, listed]) => ({ name: club, country, loan: loan === 1, from, to, matches, goals, listed: listed === 1 })),
    national: (c?.national ?? []).map(([country, level, from, to, matches, goals]) => ({ country, level, from, to, matches, goals })),
    lastSeason: season ? {
      leagues: (f.season ?? []).map(([l, goals, penalties]) => ({ league: LEAGUE[l] ?? l, season: l.startsWith('BR') ? '2026' : '2025–26', goals, penalties })),
      assists: f.assists ?? null, cleanSheets: f.cleanSheets ?? null,
    } : null,
    honours, titles: titles.map(([title, team, years]) => ({ name: title, team, years })),
  };
}
