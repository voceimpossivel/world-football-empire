/**
 * O que o mundo real pode ter além do padrão. Cada liga a mais custa tempo em todo dia com jogo, por isso quem cria o mundo escolhe.
 * País inteiro: a liga dele só existe se for escolhida. Segunda divisão e copa: o país já tem a primeira no padrão.
 */
const WHOLE = 'RUS BUL SVK SVN ISR CYP CHN IRL KAZ FIN ISL EST LVA GEO BLR FRO CAN IRN IND THA IDN'.split(' ');
const SECOND = 'BEL TUR SCO AUT SUI POL JPN SRB UKR ROU'.split(' ');
const CUPS = 'BEL TUR SCO AUT SUI GRE DEN CZE POL CRO HUN UKR ROU SRB KSA EGY ALG'.split(' ');
/** A Copa dos Campeões da Concacaf, com os clubes de países sem liga no jogo que a disputam. */
export const CONCACAF = 'CONCACAF';
/** As duas Ligas dos Campeões da AFC, as da Ásia, também com quem só joga por ela. */
export const AFC = 'AFC';
/** A Liga dos Campeões e a Copa da Confederação da CAF, as da África, idem. */
export const CAF = 'CAF';
export const EXTRA_LEAGUES: readonly string[] = [...new Set([...WHOLE, ...SECOND, ...CUPS, CONCACAF, AFC, CAF])].sort();

/** Todas, ou só as dos países da lista, pela sigla da FIFA. Lista vazia: o mundo padrão. */
export type ExtraLeagues = 'all' | readonly string[];

/** Lê a escolha escrita na linha de comando: "padrao", "todas" ou siglas separadas por vírgula. CONCACAF, AFC e CAF são torneios de clubes, não países. */
export function parseLeagues(text: string): ExtraLeagues {
  if (text === 'todas') return 'all';
  if (text === 'padrao') return [];
  const codes = [...new Set(text.toUpperCase().split(',').map((c) => c.trim()).filter(Boolean))], unknown = codes.filter((c) => !EXTRA_LEAGUES.includes(c));
  if (!codes.length || unknown.length) throw new Error(`ligas a mais${unknown.length ? ` desconhecidas: ${unknown.join(', ')}` : ''}. Use padrao, todas ou siglas de: ${EXTRA_LEAGUES.join(', ')}`);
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
