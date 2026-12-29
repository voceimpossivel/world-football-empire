/** Contas simples sobre o que o servidor manda. Nada aqui decide regra do jogo. */
import type { Routes } from '../api/v1.gen.ts';

export type SquadPlayer = Routes['getSquad']['response']['players'][number];
export type LineupData = Routes['getLineup']['response'];
export type Orders = Routes['putLineup']['body']['orders'] & object;

export const TICKS_PER_SECOND = 50;
export const ATTRIBUTES = ['pace', 'acceleration', 'stamina', 'strength', 'passing', 'dribbling', 'finishing', 'tackling', 'positioning', 'composure', 'goalkeeping'] as const;
export type Attribute = (typeof ATTRIBUTES)[number];
export const POSITIONS = ['GK', 'RB', 'CB', 'LB', 'DM', 'CM', 'AM', 'RW', 'LW', 'ST'];
/** Vagas na ordem do contrato (NewLineup em docs/api). */
export const SLOTS = ['GK', 'RB', 'CB', 'CB', 'LB', 'RW', 'CM', 'CM', 'LW', 'ST', 'ST'] as const;
export const BENCH = 7;
/** Onde o motor põe cada vaga, cópia de kFormations em sim-core/src/move.cpp. x: 0 é o próprio gol; y negativo é a direita de quem ataca. */
export const FORMATIONS = {
  '4-4-2': [[.04, 0], [.22, -.36], [.18, -.13], [.18, .13], [.22, .36], [.45, -.36], [.42, -.12], [.42, .12], [.45, .36], [.68, -.12], [.68, .12]],
  '4-3-3': [[.04, 0], [.22, -.36], [.18, -.13], [.18, .13], [.22, .36], [.38, 0], [.48, -.2], [.48, .2], [.7, -.36], [.74, 0], [.7, .36]],
  '3-5-2': [[.04, 0], [.18, -.22], [.16, 0], [.18, .22], [.45, -.42], [.4, -.16], [.38, 0], [.4, .16], [.45, .42], [.68, -.12], [.68, .12]],
} as const;
export type Formation = keyof typeof FORMATIONS;
/** Onde cada vaga fica no campo deitado (x, y) e no campo em pé do celular (across, up), em frações da área livre. */
export interface Spot { x: number; y: number; across: number; up: number }
/** No campo em pé não cabem as distâncias reais: cada linha da formação divide a largura por igual, na mesma ordem de um lado ao outro. */
export function spotsOf(f: Formation | null): Spot[] {
  const name = f ?? '4-4-2', at = FORMATIONS[name], lines = [1, ...name.split('-').map(Number)];
  return at.map(([x, y], i) => {
    let line = 0, from = 0;
    while (i >= from + lines[line]!) from += lines[line++]!;
    const row = at.slice(from, from + lines[line]!), mean = row.reduce((n, p) => n + p[0], 0) / row.length;
    return { x, y, across: 1 - (row.filter((p) => p[1] < y).length + .5) / row.length, up: line / (lines.length - 1) + (x - mean) * .8 };
  });
}

/** Centavos em texto viram decimal em texto: Intl formata texto sem perder precisão. */
export function decimal(cents: string): string {
  const neg = cents.startsWith('-'), d = cents.replace('-', '').padStart(3, '0');
  return `${neg ? '-' : ''}${d.slice(0, -2)}.${d.slice(-2)}`;
}
export const negate = (cents: string): string => (cents === '0' ? '0' : cents.startsWith('-') ? cents.slice(1) : `-${cents}`);
export const sum = (list: readonly string[]): string => list.reduce((n, c) => n + BigInt(c), 0n).toString();
/** Débito é positivo no razão; receita, dívida e patrimônio aumentam a crédito e são lidos com o sinal trocado. */
export const natural = (kind: string, cents: string): string => (kind === 'asset' || kind === 'expense' ? cents : negate(cents));

/** Minuto de jogo como na súmula: o primeiro é 1, e o fim do primeiro tempo ainda é dele. O motor não tem acréscimos. */
export const matchMinute = (tick: number): number => Math.max(1, Math.ceil(tick / TICKS_PER_SECOND / 60));
/** Detalhe de lance do motor: "player=9 x=... y=... assist=7". Índices são os da escalação. Campo ausente ou fora do formato é nulo. */
export function parseDetail(detail: string): (key: string) => number | null {
  const f = new Map(detail.split(' ').map((p) => p.split('=') as [string, string]));
  return (key) => (/^\d{1,3}$/.test(f.get(key) ?? '') ? Number(f.get(key)) : null);
}
export const redReason = (detail: string): string | null => / reason=([a-z_]+)$/.exec(detail)?.[1] ?? null;
/** Texto de uma revisão do VAR: o que se revê e, na decisão, o que ficou. Nulo se o motor mandar algo que esta versão não conhece. */
export function varKey(type: string, detail: string): `var.${'goal' | 'penalty' | 'red_card'}.${'check' | 'confirmed' | 'overturned'}` | null {
  const reason = /(?:^| )reason=(goal|penalty|red_card)(?: |$)/.exec(detail)?.[1], result = type === 'var_check' ? 'check' : /(?:^| )result=(confirmed|overturned)(?: |$)/.exec(detail)?.[1];
  return reason && result ? `var.${reason as 'goal'}.${result as 'check'}` : null;
}
/** De que equipe é o atleta citado na revisão. No pênalti o lance é de quem ataca e o atleta, de quem defende; no gol pode ter sido contra, e o motor não diz: fica sem nome. */
export function varSide(detail: string, side: 'home' | 'away'): 'home' | 'away' | null {
  const reason = /(?:^| )reason=([a-z_]+)/.exec(detail)?.[1];
  return reason === 'red_card' ? side : reason === 'penalty' ? (side === 'home' ? 'away' : 'home') : null;
}
/** Lances que contam a história do jogo. O resto fica em "todos os lances". */
export const KEY_EVENTS = new Set(['match_started', 'goal', 'penalty', 'yellow_card', 'red_card', 'var_decision', 'substitution', 'half_time', 'full_time', 'command_applied', 'command_rejected']);
/** Números da partida contados pelos lances da súmula. */
export const COUNTED = ['shot', 'save', 'corner', 'foul', 'offside', 'yellow_card', 'red_card'] as const;
export function countEvents(events: readonly { type: string; side: 'home' | 'away' | null }[]): { type: (typeof COUNTED)[number]; home: number; away: number }[] {
  const n = (type: string, side: string) => events.filter((e) => e.type === type && e.side === side).length;
  const rows = COUNTED.map((type) => ({ type, home: n(type, 'home'), away: n(type, 'away') }));
  // Motor que não registra lances: melhor não mostrar números do que mostrar zeros.
  return rows.some((r) => r.home + r.away > 0) ? rows : [];
}

/** Partida marcada que ainda não começou: o servidor já a criou, com as escalações fechadas, mas a bola não rolou. */
export const upcoming = (m: { status: string; kickoffAt: string | null }, now: number): string | null => (m.status === 'live' && m.kickoffAt && Date.parse(m.kickoffAt) > now ? m.kickoffAt : null);
/** Quantas fases faltam para a final: 0 é a final, 1 a semifinal. */
export const roundKey = (round: number, rounds: number | null): 'final' | 'semi' | 'quarter' | null => (rounds === null ? null : (['final', 'semi', 'quarter'] as const)[rounds - round] ?? null);

/** O que o placar significou para a equipe da lista. Nulo sem placar. */
export function formOf(f: { venue: 'home' | 'away'; match: { score: { home: number; away: number } | null } | null }): 'win' | 'draw' | 'loss' | null {
  const s = f.match?.score;
  return !s ? null : s.home === s.away ? 'draw' : (s.home > s.away) === (f.venue === 'home') ? 'win' : 'loss';
}
/** `size` linhas seguidas com a escolhida o mais no meio possível; sem ela, as primeiras. */
export function around<T>(rows: readonly T[], mine: (r: T) => boolean, size: number): T[] {
  const at = Math.max(0, rows.findIndex(mine)), from = Math.max(0, Math.min(at - Math.floor(size / 2), rows.length - size));
  return rows.slice(from, from + size);
}

export const addDays = (day: string, n: number): string => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
/** Primeiro dia do mês, `n` meses adiante. */
export const monthStart = (day: string, n = 0): string => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 10);

/** starters.3.over_age -> { place: 'starters.3', why: 'over_age' } */
export function lineupProblems(fields: readonly string[]): Map<string, string> {
  return new Map(fields.flatMap((f) => { const m = /^((?:starters|bench)\.\d+)\.(\w+)$/.exec(f); return m ? [[m[1]!, m[2]!] as const] : []; }));
}

export interface Draft { version: number; starters: (string | null)[]; bench: (string | null)[]; orders: { [K in 'formation' | 'line' | 'width' | 'intensity']: Exclude<Orders[K], undefined> } }
export const draftOf = (l: LineupData): Draft => ({
  version: l.version, orders: l.orders,
  starters: SLOTS.map((_, i) => l.starters[i]?.playerId ?? null),
  bench: Array.from({ length: BENCH }, (_, i) => l.bench[i]?.playerId ?? null),
});
/** Põe o atleta na vaga. Se ele já estava em outra, quem ocupava esta vai para lá: ninguém fica repetido nem some. */
export function place(d: Draft, group: 'starters' | 'bench', at: number, playerId: string | null): Draft {
  const next = { ...d, starters: [...d.starters], bench: [...d.bench] };
  const before = next[group][at] ?? null;
  if (playerId !== null) for (const g of ['starters', 'bench'] as const) next[g] = next[g].map((p) => (p === playerId ? before : p));
  next[group][at] = playerId;
  return next;
}
/** Completa vagas vazias com quem é da posição, do mais descansado ao mais cansado. Vaga sem ninguém da posição continua vazia. */
export function fillByPosition(d: Draft, squad: { id: string; position: string; condition: number | null; injury?: object | null }[]): Draft {
  const used = new Set([...d.starters, ...d.bench]);
  const free = squad.filter((p) => !used.has(p.id) && !p.injury).sort((a, b) => (b.condition ?? -1) - (a.condition ?? -1));
  const starters = d.starters.map((now, i) => {
    if (now !== null) return now;
    const at = free.findIndex((p) => p.position === SLOTS[i]);
    return at < 0 ? null : free.splice(at, 1)[0]!.id;
  });
  return { ...d, starters };
}

export interface Point { day: string; value: number; cents?: string }
/** Caixa no fim de cada dia com movimento, refeito para trás a partir do saldo atual. Só cobre os lançamentos já lidos. */
export function cashHistory(balance: string, transactions: Routes['getClubFinance']['response']['transactions']): Point[] {
  const byDay = new Map<string, bigint>(); // do mais novo ao mais antigo, como a rota entrega
  for (const x of transactions) byDay.set(x.worldDay, (byDay.get(x.worldDay) ?? 0n) + BigInt(sum(x.entries.filter((e) => e.account === 'cash').map((e) => e.cents))));
  let left = BigInt(balance);
  const out: Point[] = [];
  for (const [day, change] of [...byDay].sort(([a], [b]) => (a < b ? 1 : -1))) { out.push({ day, value: Number(left) / 100, cents: left.toString() }); left -= change; }
  return out.reverse();
}
/** De três a sete marcas redondas que cobrem a faixa inteira. least: faixa mínima, para uma mudança pequena não parecer um salto. */
export function niceTicks(min: number, max: number, least = 0): number[] {
  const lack = (least - (max - min)) / 2;
  if (lack > 0) return niceTicks(min - lack, max + lack);
  const room = max - min || Math.abs(max) || 1, raw = room / 4, power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= raw)!;
  const from = Math.floor(min / step), to = Math.max(from + 2, Math.ceil(max / step));
  return Array.from({ length: to - from + 1 }, (_, i) => (from + i) * step);
}

export const ENDING_DAYS = 180;
/** Quem não tem contrato, ou tem um que acaba no prazo. */
export const endingContracts = (players: readonly SquadPlayer[], today: string): SquadPlayer[] => players.filter((p) => !p.contract || p.contract.endsOn <= addDays(today, ENDING_DAYS));
export function meanCondition(players: readonly Pick<SquadPlayer, 'condition'>[]): number | null {
  const known = players.flatMap((p) => (p.condition === null ? [] : [p.condition]));
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
}
/** Número de vagas com problema, ou se há escalação salva. */
export function lineupState(l: Pick<LineupData, 'version' | 'starters' | 'bench'>): 'none' | 'saved' | number {
  return !l.version ? 'none' : [...l.starters, ...l.bench].filter((p) => p.problem).length || 'saved';
}

/** Duração curta, na maior unidade inteira: 45 s, 12 min, 3 h, 5 d. */
export function duration(seconds: number, locale: string): string {
  const [unit, size] = ([['day', 86_400], ['hour', 3600], ['minute', 60]] as const).find(([, n]) => seconds >= n) ?? ['second', 1] as const;
  return new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short', maximumFractionDigits: unit === 'second' ? 1 : 0, roundingMode: 'trunc' } as Intl.NumberFormatOptions).format(seconds / size);
}

/** Quantia digitada em unidades inteiras, com ou sem separador de milhar, em centavos. Nulo se não for isso: "1,50" não vira 150. */
export function centsOf(text: string): string | null {
  const s = text.trim();
  if (!/^(\d+|\d{1,3}([.,\s\u00a0\u202f’'])\d{3}(\2\d{3})*)$/.test(s)) return null;
  const digits = s.replace(/\D/g, '').replace(/^0+/, '');
  return digits && digits.length <= 13 ? `${digits}00` : null;
}

type Table = NonNullable<Routes['getStandings']['response']['table']>;
/** A tabela em que a equipe está: a da liga, ou a do seu grupo na última fase de grupos que ela disputou. */
export function tableOf(d: Pick<Routes['getStandings']['response'], 'table' | 'stages'> | null | undefined, teamId: string): Table | null {
  return d?.table ?? d?.stages?.flatMap((s) => s.groups).findLast((g) => g.some((r) => r.team.teamId === teamId)) ?? null;
}
