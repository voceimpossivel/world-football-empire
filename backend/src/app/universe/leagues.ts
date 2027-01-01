import firstDivisions from './first-divisions.json' with { type: 'json' };
import secondDivisions from './second-divisions.json' with { type: 'json' };
import { NATIONAL_CUPS } from '../../modules/competitions/national-cups.ts';

/**
 * O que o mundo real pode ter além do padrão. Cada liga a mais custa tempo em todo dia com jogo, por isso quem cria o mundo escolhe.
 * País inteiro: a liga dele só existe se for escolhida. Segunda divisão e copa: o país já tem a primeira no padrão.
 */
const WHOLE = 'RUS BUL SVK SVN ISR CYP CHN IRL KAZ FIN ISL EST LVA GEO BLR FRO CAN IRN IND THA IDN'.split(' ');
const SECOND = 'BEL TUR SCO AUT SUI POL JPN SRB UKR ROU MEX TUN RUS BUL ISL GEO FRO IRL FIN EST THA IND'.split(' ');
const CUPS = 'BEL TUR SCO AUT SUI GRE DEN CZE POL CRO HUN UKR ROU SRB KSA EGY ALG'.split(' ');
/**
 * Países que se ligam um a um e ganham a primeira divisão do catálogo: nome dela por sigla. Só os em que a fonte confirma dois turnos.
 * Sem queda (simplificado). Ficam fora de 'all', que já passa de 20 s por dia de jogo.
 */
export const FIRST_DIVISIONS: Readonly<Record<string, string>> = firstDivisions;
/** Os desses países que trazem também a segunda divisão: nome dela e quantos sobem e caem, pela fonte. Os outros ainda não têm rebaixamento. */
export const SECOND_DIVISIONS = secondDivisions as unknown as Readonly<Record<string, readonly [name: string, relegated: number]>>;
/** A Copa dos Campeões da Concacaf, com os clubes de países sem liga no jogo que a disputam. */
export const CONCACAF = 'CONCACAF';
/** As duas Ligas dos Campeões da AFC, as da Ásia, também com quem só joga por ela. */
export const AFC = 'AFC';
/** A Liga dos Campeões e a Copa da Confederação da CAF, as da África, idem. */
export const CAF = 'CAF';
export const EXTRA_LEAGUES: readonly string[] = [...new Set([...WHOLE, ...SECOND, ...CUPS, ...Object.keys(firstDivisions), CONCACAF, AFC, CAF])].sort();

/** Clubes do mundo padrão e quantos cada escolha soma sozinha, conferidos em test/leagues.test.ts. Escolhas juntas podem repetir clube: a soma é um teto. */
export const DEFAULT_CLUBS = 1959;
const CLUBS = 'AFC:229 ALG:124 AND:8 ANG:38 ARM:12 AUT:16 AZE:9 BDI:23 BEL:43 BEN:36 BFA:27 BHR:21 BIH:16 BLR:16 BUL:18 CAF:225 CAM:11 CAN:8 CHN:16 CIV:44 CONCACAF:56 CPV:12 CRO:16 CYP:0 CZE:0 DEN:0 EGY:0 EST:20 ETH:18 FIN:10 FRO:20 GAB:20 GAM:32 GEO:10 GRE:0 GUI:28 HKG:25 HUN:80 IDN:18 IND:23 IRL:20 IRN:18 ISL:24 ISR:16 JAM:30 JOR:22 JPN:20 KAZ:0 KEN:36 KOS:17 KSA:18 KUW:19 LBN:22 LBR:30 LUX:32 LVA:0 MAC:20 MDA:19 MEX:16 MKD:24 MLI:14 MNE:19 MNG:17 MWI:28 NIG:36 NIR:28 OMA:23 POL:108 QAT:12 ROU:22 RUS:35 SCO:71 SEN:32 SEY:20 SLE:16 SRB:16 SSD:14 SUI:28 SVK:16 SVN:30 SWZ:30 TAN:32 THA:34 TJK:28 TLS:20 TOG:29 TUN:28 TUR:20 UGA:31 UKR:16 ZAM:36';
/** Países que só entram inteiros e trazem também a copa. */
const WHOLE_WITH_CUP = 'RUS BUL SVK SVN ISR CYP'.split(' ');
const TOURNAMENTS = [CONCACAF, AFC, CAF];
export interface ExtraOption { code: string; clubs: number; adds: ('league' | 'first' | 'second' | 'third' | 'cup' | 'continental')[] }
export const EXTRA_OPTIONS: readonly ExtraOption[] = CLUBS.split(' ').map((x) => {
  const [code, n] = x.split(':') as [string, string];
  return { code, clubs: Number(n), adds: [...(TOURNAMENTS.includes(code) ? ['continental' as const] : []), ...(WHOLE.includes(code) ? ['league' as const] : []), ...(code in FIRST_DIVISIONS ? ['first' as const] : []), ...(SECOND.includes(code) || code in SECOND_DIVISIONS ? ['second' as const] : []), ...([...CUPS, ...WHOLE_WITH_CUP, ...Object.keys(NATIONAL_CUPS)].includes(code) ? ['cup' as const] : [])] };
});

/** Todas, ou só as dos países da lista, pela sigla da FIFA. Lista vazia: o mundo padrão. */
/** 'catalog': todas as opções e mais cada divisão que o catálogo de clubes traz, de todos os países. */
export type ExtraLeagues = 'all' | 'catalog' | readonly string[];

/** Lê a escolha escrita na linha de comando: "padrao", "todas" ou siglas separadas por vírgula. CONCACAF, AFC e CAF são torneios de clubes, não países. */
export function parseLeagues(text: string): ExtraLeagues {
  if (text === 'todas') return 'all';
  if (text === 'padrao') return [];
  if (text === 'catalogo') return 'catalog';
  const codes = [...new Set(text.toUpperCase().split(',').map((c) => c.trim()).filter(Boolean))], unknown = codes.filter((c) => !EXTRA_LEAGUES.includes(c));
  if (!codes.length || unknown.length) throw new Error(`ligas a mais${unknown.length ? ` desconhecidas: ${unknown.join(', ')}` : ''}. Use padrao, todas ou siglas de: ${EXTRA_LEAGUES.join(', ')}`);
  return codes;
}

export const wants = (extra: ExtraLeagues, code: string): boolean => extra === 'all' || extra === 'catalog' || extra.includes(code);
/** Pedido pelo nome: 'all' não basta. */
export const listedOne = (extra: ExtraLeagues, code: string): boolean => typeof extra !== 'string' && extra.includes(code);
interface League { code: string; second?: unknown; cups?: readonly unknown[] }
/** Tira o que não foi escolhido: o país inteiro, a segunda divisão ou as copas. */
export function chosen<T extends League>(leagues: readonly T[], extra: ExtraLeagues): T[] {
  return leagues.filter((n) => wants(extra, n.code) || !WHOLE.includes(n.code)).map((n) => {
    if (wants(extra, n.code)) return n;
    const { second, cups, ...rest } = n;
    return { ...rest, ...(second && !SECOND.includes(n.code) ? { second } : {}), ...(cups ? { cups: CUPS.includes(n.code) ? [] : cups } : {}) } as unknown as T;
  });
}
