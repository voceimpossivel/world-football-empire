/**
 * O que o mundo real pode ter além do padrão. Cada liga a mais custa tempo em todo dia com jogo, por isso quem cria o mundo escolhe.
 * País inteiro: a liga dele só existe se for escolhida. Segunda divisão e copa: o país já tem a primeira no padrão.
 */
const WHOLE = 'RUS BUL SVK SVN ISR CYP CHN IRL KAZ FIN ISL EST LVA GEO BLR FRO CAN IRN IND THA IDN'.split(' ');
const SECOND = 'BEL TUR SCO AUT SUI POL JPN SRB UKR ROU MEX TUN RUS BUL ISL GEO FRO IRL FIN EST THA IND'.split(' ');
/** Da terceira divisão para baixo: o país já tem as duas primeiras no padrão. */
const THIRD = 'ENG ESP FRA GER ITA POR'.split(' ');
const CUPS = 'BEL TUR SCO AUT SUI GRE DEN CZE POL CRO HUN UKR ROU SRB KSA EGY ALG'.split(' ');
/** A Copa dos Campeões da Concacaf, com os clubes de países sem liga no jogo que a disputam. */
export const CONCACAF = 'CONCACAF';
/** As duas Ligas dos Campeões da AFC, as da Ásia, também com quem só joga por ela. */
export const AFC = 'AFC';
/** A Liga dos Campeões e a Copa da Confederação da CAF, as da África, idem. */
export const CAF = 'CAF';
export const EXTRA_LEAGUES: readonly string[] = [...new Set([...WHOLE, ...SECOND, ...THIRD, ...CUPS, CONCACAF, AFC, CAF])].sort();

/** Clubes do mundo padrão e quantos cada escolha soma sozinha, conferidos em test/leagues.test.ts. Escolhas juntas podem repetir clube: a soma é um teto. */
export const DEFAULT_CLUBS = 1367;
const CLUBS = 'AFC:35 ALG:48 AUT:16 BEL:16 BLR:16 BUL:30 CAF:17 CAN:8 CHN:16 CONCACAF:12 CRO:3 CYP:12 CZE:0 DEN:0 EGY:0 ENG:29 ESP:37 EST:20 FIN:21 FRA:16 FRO:20 GEO:19 GER:20 GRE:0 HUN:7 IDN:18 IND:23 IRL:20 IRN:18 ISL:24 ISR:19 ITA:60 JPN:20 KAZ:15 KSA:5 LVA:9 MEX:16 POL:21 POR:19 ROU:22 RUS:35 SCO:20 SRB:16 SUI:11 SVK:13 SVN:13 THA:34 TUN:28 TUR:20 UKR:16';
/** Países que só entram inteiros e trazem também a copa. */
const WHOLE_WITH_CUP = 'RUS BUL SVK SVN ISR CYP'.split(' ');
const TOURNAMENTS = [CONCACAF, AFC, CAF];
export interface ExtraOption { code: string; clubs: number; adds: ('league' | 'second' | 'third' | 'cup' | 'continental')[] }
export const EXTRA_OPTIONS: readonly ExtraOption[] = CLUBS.split(' ').map((x) => {
  const [code, n] = x.split(':') as [string, string];
  return { code, clubs: Number(n), adds: [...(TOURNAMENTS.includes(code) ? ['continental' as const] : []), ...(WHOLE.includes(code) ? ['league' as const] : []), ...(SECOND.includes(code) ? ['second' as const] : []), ...(THIRD.includes(code) ? ['third' as const] : []), ...([...CUPS, ...WHOLE_WITH_CUP].includes(code) ? ['cup' as const] : [])] };
});

/** O mundo menor: Brasil e as ligas vizinhas da América do Sul, que dão a Libertadores e a Sul-Americana. Não se junta a ligas a mais. */
export const SMALL = 'PEQUENO';
export const SMALL_CLUBS = 539;
export const isSmall = (extra: ExtraLeagues): boolean => extra !== 'all' && extra.includes(SMALL);

/** Todas, ou só as dos países da lista, pela sigla da FIFA. Lista vazia: o mundo padrão. */
export type ExtraLeagues = 'all' | readonly string[];

/** Lê a escolha escrita na linha de comando: "padrao", "todas" ou siglas separadas por vírgula. CONCACAF, AFC e CAF são torneios de clubes, não países. */
export function parseLeagues(text: string): ExtraLeagues {
  if (text === 'todas') return 'all';
  if (text === 'padrao') return [];
  if (text === 'pequeno') return [SMALL];
  const codes = [...new Set(text.toUpperCase().split(',').map((c) => c.trim()).filter(Boolean))], unknown = codes.filter((c) => !EXTRA_LEAGUES.includes(c));
  if (!codes.length || unknown.length) throw new Error(`ligas a mais${unknown.length ? ` desconhecidas: ${unknown.join(', ')}` : ''}. Use padrao, pequeno, todas ou siglas de: ${EXTRA_LEAGUES.join(', ')}`);
  return codes;
}

export const wants = (extra: ExtraLeagues, code: string): boolean => extra === 'all' || extra.includes(code);
interface League { code: string; second?: unknown; cups?: readonly unknown[] }
/** Tira o que não foi escolhido: o país inteiro, a segunda divisão ou as copas. */
export function chosen<T extends League>(leagues: readonly T[], extra: ExtraLeagues): T[] {
  return leagues.filter((n) => wants(extra, n.code) || !WHOLE.includes(n.code)).map((n) => {
    if (wants(extra, n.code)) return n;
    const { second, cups, ...rest } = n;
    return { ...rest, ...(second && !SECOND.includes(n.code) ? { second } : {}), ...(cups ? { cups: CUPS.includes(n.code) ? [] : cups } : {}) } as unknown as T;
  });
}
