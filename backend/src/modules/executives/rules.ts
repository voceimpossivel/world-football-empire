// Dirigentes contratáveis: presidente e diretor de cada clube. Puro, sem banco. Os números são escolha do projeto, sem dado real por trás.
// Os traços de honestidade e ambição ficam só no servidor; a tela recebe só as avaliações (publicView).

export const EXEC = {
  /** Bônus de assinatura, em fração do salário anual. */
  signingShare: 0.5,
  /** Multa de rescisão, em fração dos salários dos meses que faltam. */
  releaseShare: 0.5,
  /** Receita de referência por faixa (1 é a primeira), em milhares por ano, medida no mundo de teste e no real; o clube real usa a própria receita. */
  /** Fatia da receita que um dirigente de qualidade média custa por ano (0,5%: presidente e diretor juntos dão 1%). */
  revenueShare: 0.005,
  /** Mediana de avaliação que um dirigente inicial tem em cada faixa: o de divisão de cima é um pouco melhor. */
  medianByTier: [66, 60, 55, 50] as readonly number[],
  /** Mediana do mercado (candidatos avulsos). */
  marketMedian: 57,
  /** Maior média de avaliação que cada faixa ainda atrai: acima disso, o candidato recusa o clube. */
  acceptUpTo: [90, 78, 68, 62] as readonly number[],
  /** Efeitos reais, no máximo, entre a pior e a melhor avaliação (cada lado vale metade disso). */
  cap: { sponsor: 0.05, buy: 0.03, growth: 0.03, attendance: 0.02 },
  /** Teto de dirigentes livres no mercado por universo. */
  marketSize: 12,
} as const;

export type Role = 'president' | 'director';
export interface Traits { honesty: number; competence: number; ambition: number }
export interface Evaluations { finance: number; negotiation: number; youth: number; fans: number }

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** FNV-1a de 32 bits sobre um texto: o nome e o rótulo decidem o sorteio, nunca o id. */
function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

/** Número entre 0 e 1 de um texto, sempre igual para o mesmo texto (mulberry32 sobre o hash). */
export function unitOf(text: string): number {
  let t = hash32(text) + 0x6d2b79f5 | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/**
 * Avaliação de uma área, de 25 a 90, em torno de `median`. É a soma de dois sorteios independentes (triangular): a maioria fica entre
 * 40 e 70 e quem passa de 80 é raro. Cada área tem o seu sorteio: um dirigente pode ser bom em finanças e fraco em base.
 */
export function ratingOf(universe: string, role: Role, name: string, area: keyof Evaluations, median: number): number {
  const key = `${universe}|${role}|${name}|${area}`;
  const spread = (unitOf(`${key}|a`) + unitOf(`${key}|b`) - 1) * 24;
  return clamp(Math.round(median + spread), 25, 90);
}

/** Um dirigente sorteado: avaliações por área, traços escondidos (competência é a média das avaliações). */
export function draftOf(universe: string, role: Role, name: string, median: number): { traits: Traits; ev: Evaluations } {
  const ev: Evaluations = {
    finance: ratingOf(universe, role, name, 'finance', median),
    negotiation: ratingOf(universe, role, name, 'negotiation', median),
    youth: ratingOf(universe, role, name, 'youth', median),
    fans: ratingOf(universe, role, name, 'fans', median),
  };
  const competence = Math.round(qualityOf(ev));
  const honesty = Math.round(unitOf(`${universe}|${role}|${name}|honesty`) * 100);
  const ambition = Math.round(unitOf(`${universe}|${role}|${name}|ambition`) * 100);
  return { traits: { honesty, competence, ambition }, ev };
}

/** Média das avaliações, de 0 a 100. */
export const qualityOf = (ev: Evaluations): number => (ev.finance + ev.negotiation + ev.youth + ev.fans) / 4;

/**
 * Salário anual em milhares: a faixa da divisão vezes um fator que cresce com o quadrado da qualidade (média 57 vale ×0,9; média 90 vale
 * ×1,7; média 25 vale ×0,5). Quem é bom custa bem mais do que quem é fraco.
 */
/** Salário anual em milhares a partir da receita anual do clube (em milhares): a fatia da receita vezes o fator de qualidade. */
export function salaryFrom(revenueThousands: number, ev: Evaluations): number {
  const q = qualityOf(ev) / 100;
  return Math.round(revenueThousands * EXEC.revenueShare * (0.4 + 1.6 * q * q));
}

/** Rosto na tela: semente de 31 bits, do universo e do nome (estável entre instalações). */
export function faceSeedOf(universe: string, name: string): number {
  return Math.floor(unitOf(`${universe}|face|${name}`) * 2147483647);
}

/** O candidato aceita o clube? Melhor dirigente recusa clube pequeno. */
export function willAccept(tier: number, ev: Evaluations): boolean {
  return qualityOf(ev) <= (EXEC.acceptUpTo[clamp(tier - 1, 0, EXEC.acceptUpTo.length - 1)] ?? 0);
}

/** Avaliações mudam só por fatos (news, em pontos), sem puxão para um alvo: cada área guarda o seu nível. */
export function stepEvaluations(prev: Evaluations, news: Partial<Record<keyof Evaluations, number>> = {}): Evaluations {
  const step = (key: keyof Evaluations): number => clamp(Math.round(prev[key] + (news[key] ?? 0)), 0, 100);
  return { finance: step('finance'), negotiation: step('negotiation'), youth: step('youth'), fans: step('fans') };
}

/** Bônus pago ao contratar (milhares). */
export function signingFee(salary: number): number { return Math.round(salary * EXEC.signingShare); }

/** Multa para demitir com `monthsLeft` meses de contrato (milhares). */
export function releaseFee(salary: number, monthsLeft: number): number {
  return Math.round((salary / 12) * Math.max(0, monthsLeft) * EXEC.releaseShare);
}

/** Efeitos reais. Finanças: patrocínio (até ±5%). Negociação: preço de compra (até ±3%). Base: evolução dos garotos (até ±3%). Torcida: multiplicador fixo do público (até ±2%); o humor fica com os estádios. */
export function effectsOf(ev: Evaluations): { sponsor: number; buy: number; growth: number; attendance: number } {
  const side = (v: number): number => clamp((v - 50) / 50, -1, 1);
  return {
    sponsor: 1 + side(ev.finance) * EXEC.cap.sponsor,
    buy: 1 - side(ev.negotiation) * EXEC.cap.buy,
    growth: 1 + side(ev.youth) * EXEC.cap.growth,
    attendance: 1 + side(ev.fans) * EXEC.cap.attendance,
  };
}

/** O que a API pode mostrar: sem honestidade, sem competência, sem ambição. */
export function publicView<T extends { traits: Traits; evaluations: Evaluations }>(e: T): Omit<T, 'traits'> {
  const { traits: _hidden, ...rest } = e;
  return rest;
}

/** Nomes inventados, separados por sexo (o sexo escolhe a lista do primeiro nome). */
const MALE_FIRST = ['Antônio', 'Bruno', 'Diego', 'Fábio', 'Gustavo', 'Igor', 'Kleber', 'Marcos', 'Otávio', 'Renato', 'Tiago', 'Wagner', 'Élcio', 'Jonas', 'Rogério', 'Sérgio'] as const;
const FEMALE_FIRST = ['Carla', 'Elisa', 'Helena', 'Juliana', 'Lúcia', 'Nádia', 'Paula', 'Sílvia', 'Vera', 'Beatriz', 'Cíntia', 'Denise', 'Eliane', 'Fernanda', 'Gisele', 'Raquel'] as const;
const LAST_NAME = ['Almeida', 'Barbosa', 'Cardoso', 'Dias', 'Esteves', 'Freitas', 'Gomes', 'Horta', 'Lima', 'Moura', 'Nunes', 'Oliveira', 'Pires', 'Queiroz', 'Ramos', 'Souza', 'Teixeira', 'Vieira', 'Xavier', 'Zulian'] as const;

/** Sexo e nome sorteados de um rótulo (o clube e o cargo, ou a vaga do mercado), nunca de um id. */
export function personOf(universe: string, label: string): { sex: 'f' | 'm'; name: string } {
  const sex = unitOf(`${universe}|sex|${label}`) < 0.5 ? 'm' : 'f';
  const first = sex === 'm' ? MALE_FIRST : FEMALE_FIRST;
  const given = first[Math.floor(unitOf(`${universe}|first|${label}`) * first.length)] ?? first[0];
  const family = LAST_NAME[Math.floor(unitOf(`${universe}|last|${label}`) * LAST_NAME.length)] ?? LAST_NAME[0];
  return { sex, name: `${given} ${family}` };
}

/** Sexo de um nome já sorteado: a lista do primeiro nome. Serve para dirigentes de mundo antigo, sem rótulo. */
export function sexOf(name: string): 'f' | 'm' {
  const given = name.split(' ')[0] ?? '';
  return (FEMALE_FIRST as readonly string[]).includes(given) ? 'f' : 'm';
}

/** Idade de 40 a 70, sorteada do nome do universo e do nome do dirigente. */
export function ageOf(universe: string, name: string): number {
  return 40 + Math.floor(unitOf(`${universe}|age|${name}`) * 31);
}

/** Escândalo do clube. Frações do ano ou do mês de referência do próprio clube; números são escolha de Claude, a ajustar. */
export const SCANDAL = {
  /** Diretor financeiro com honestidade abaixo disso pode desviar (traço escondido). Honestidade sai uniforme de 0 a 100: corte 6 dá cerca de 6% dos diretores. */
  honestyBelow: 6,
  /** Desvio por mês, em fração do mês de referência do clube, enquanto o caso está escondido. */
  monthlyShare: 0.03,
  /** Pistas graduais na tela de finanças, em fração do ano de referência desviado: linha de funcionamento, boato e sinal. */
  clueShare: 0.01,
  rumorShare: 0.02,
  signShare: 0.03,
  /** Custo da auditoria independente, em fração do ano de referência. Interrompe o desvio. */
  auditShare: 0.02,
  /** Sinal sem decisão: a imprensa descobre depois de tantos meses. */
  autoRevealMonths: 6,
  /** Parte do desviado que volta ao caixa na revelação. */
  recoverShare: 0.4,
  /** Multa da federação, em vezes o desviado; depois de auditoria, metade; demissão sem prova paga a multa inteira e não recupera nada. */
  fineTimes: 1,
  /** Efeito na torcida (pontos), aplicado na revelação. */
  fansEffect: -20,
  /** Patrocínio: fator sobre o ano depois da revelação. */
  sponsorFactor: 0.7,
  sponsorMonths: 12,
} as const;

/** Pista imperfeita de integridade para o candidato do mercado: não é a honestidade, e erra de propósito. */
export function integrityHintOf(honesty: number, name: string): 'boa' | 'duvidosa' {
  const noise = (unitOf(`${name}|integrity`) - 0.5) * 50;
  return honesty + noise < 30 ? 'duvidosa' : 'boa';
}

/** Propina de fora (empresário oferece comissão por fora numa contratação). Números são escolha de Claude, a ajustar. */
export const BRIBE = {
  /** Candidato cujo empresário pode oferecer: honestidade abaixo disso (traço escondido). Raro: cerca de 10% com corte 10. */
  honestyBelow: 10,
  /** Comissão por fora, em fração do salário anual do dirigente. */
  share: 0.1,
  /** Prazo para decidir antes que a proposta expire, em meses. */
  expireMonths: 3,
  /** Meses depois de aceitar até a checagem de exposição. */
  exposureMonths: 6,
  /** Fração das propostas aceitas que são expostas na checagem (decidido por semente, não por sorte do dia). */
  exposureShare: 0.5,
  /** Multa quando exposta, em vezes a comissão. */
  fineTimes: 2,
  /** Sem contratar dirigentes depois da sanção, em meses. */
  banMonths: 6,
} as const;
