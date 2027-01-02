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
  '4-3-3': [[.04, 0], [.22, -.36], [.18, -.13], [.18, .13], [.22, .36], [.6, -.36], [.38, 0], [.48, .2], [.6, .36], [.48, -.2], [.68, 0]],
  '3-5-2': [[.04, 0], [.45, -.42], [.19, -.3], [.16, 0], [.19, .3], [.4, -.16], [.38, 0], [.4, .16], [.45, .42], [.68, -.12], [.68, .12]],
} as const;
export type Formation = keyof typeof FORMATIONS;
/** A posição de cada vaga em cada formação, cópia de FORMATION_SLOTS do servidor: a décima vaga é atacante no 4-4-2 e meia no 4-3-3. */
export const FORMATION_SLOTS: Record<Formation, readonly string[]> = {
  '4-4-2': SLOTS,
  '4-3-3': ['GK', 'RB', 'CB', 'CB', 'LB', 'RW', 'CM', 'CM', 'LW', 'CM', 'ST'],
  '3-5-2': ['GK', 'RB', 'CB', 'CB', 'CB', 'CM', 'CM', 'CM', 'LB', 'ST', 'ST'],
};
export const slotsOf = (f: Formation | null): readonly string[] => FORMATION_SLOTS[f ?? '4-4-2'];
/** Onde cada vaga fica no campo visto de trás do gol: `across` da esquerda para a direita, `up` do nosso gol para o ataque, em frações da área livre. */
export interface Spot { across: number; up: number }
/** Os cartões não cabem nas distâncias reais: cada linha da formação divide a largura por igual, na mesma ordem de um lado ao outro. */
export function spotsOf(f: Formation | null): Spot[] {
  const name = f ?? '4-4-2', at = FORMATIONS[name], lines = [1, ...name.split('-').map(Number)], spots: Spot[] = [];
  const back = at.map(([x, y], i) => ({ x, y, i })).sort((a, b) => a.x - b.x);
  lines.forEach((size, line) => {
    const row = back.splice(0, size), mean = row.reduce((n, p) => n + p.x, 0) / size;
    for (const { x, y, i } of row) spots[i] = { across: 1 - (row.filter((p) => p.y < y).length + .5) / size, up: line / (lines.length - 1) + (x - mean) * .8 };
  });
  return spots;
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

type Lance = { tick: number; type: string };
/** Onde a bola volta a rolar: cada um destes lances abre um tempo no próprio tick. */
export const OPENS = ['half_time', 'extra_time', 'extra_half_time'];
export interface Clock { minute: number; /** Minuto dos acréscimos; 0 no tempo normal. */ added: number }
/**
 * Relógio da partida em um tick, dados os lances até ali: "45+2" nos acréscimos, e o segundo tempo volta do 46 mesmo que o primeiro tenha passado disso.
 * Cada tempo da prorrogação dura um terço de um normal. Nulo na disputa de pênaltis, que não tem relógio.
 */
export function clockAt(tick: number, before: readonly Lance[], halfSeconds: number): Clock | null {
  if (before.some((e) => e.type === 'shootout_started')) return null;
  const opened = before.filter((e) => OPENS.includes(e.type)), start = opened.at(-1)?.tick ?? 0, n = opened.length;
  const length = n < 2 ? halfSeconds : halfSeconds / 3, base = n < 2 ? n * halfSeconds : 2 * halfSeconds + (n - 2) * halfSeconds / 3;
  const second = Math.max(0, (tick - start) / TICKS_PER_SECOND), over = second - length;
  return { minute: Math.max(1, Math.floor(base / 60) + 1, Math.ceil((base + Math.min(second, length)) / 60)), added: over > 0 ? Math.ceil(over / 60) : 0 };
}
/** O relógio de cada lance, pela ordem da súmula: o apito do intervalo ainda é do primeiro tempo. */
export function clocksOf(events: readonly Lance[], halfSeconds: number): (Clock | null)[] {
  const marks: Lance[] = [];
  return events.map((e) => { const c = clockAt(e.tick, marks, halfSeconds); if (e.type === 'shootout_started' || OPENS.includes(e.type)) marks.push(e); return c; });
}
export const clockText = (c: Clock): string => (c.added ? `${c.minute}+${c.added}` : String(c.minute));
/** Placar da disputa de pênaltis, pelas cobranças. Nulo se não houve. */
export const shootoutOf = (events: readonly { type: string; side: 'home' | 'away' | null }[]): { home: number; away: number } | null => {
  const n = (side: string) => events.filter((e) => e.type === 'shootout_goal' && e.side === side).length;
  return events.some((e) => e.type === 'shootout_started') ? { home: n('home'), away: n('away') } : null;
};
/** Minutos corridos desde o começo, com acréscimos e sem saber dos intervalos. Só para a operação: a súmula usa clockAt. */
export const matchMinute = (tick: number): number => Math.max(1, Math.ceil(tick / TICKS_PER_SECOND / 60));
/** Detalhe de lance do motor: "player=9 x=... y=... assist=7". Índices são os da escalação. Campo ausente ou fora do formato é nulo. */
export function parseDetail(detail: string): (key: string) => number | null {
  const f = new Map(detail.split(' ').map((p) => p.split('=') as [string, string]));
  return (key) => (/^\d{1,3}$/.test(f.get(key) ?? '') ? Number(f.get(key)) : null);
}
/** Semanas de um mês para o calendário, com nulo fora dele. `first` é o dia em que a semana começa: 0 domingo, 1 segunda. */
export function weeksOf(month: string, first: 0 | 1): (string | null)[][] {
  const days: (string | null)[] = Array.from({ length: (new Date(`${month}T00:00:00Z`).getUTCDay() - first + 7) % 7 }, () => null);
  for (let d = month; d.slice(0, 7) === month.slice(0, 7); d = addDays(d, 1)) days.push(d);
  while (days.length % 7) days.push(null);
  return Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7));
}
export interface Scorer { /** Índice na escalação de `from`; nulo quando a súmula não diz quem foi. */ player: number | null; from: 'home' | 'away'; own: boolean; type: 'goal' | 'red_card'; at: (Clock | null)[] }
/** Gols e expulsões do lado, para o placar: um autor por linha, na ordem do primeiro lance. */
export function scorersOf(events: readonly { tick: number; type: string; side: 'home' | 'away' | null; detail: string }[], side: 'home' | 'away', halfSeconds: number): Scorer[] {
  const clocks = clocksOf(events, halfSeconds), rows: Scorer[] = [];
  events.forEach((e, i) => {
    if (e.side !== side || (e.type !== 'goal' && e.type !== 'red_card')) return;
    const d = parseDetail(e.detail), own = e.type === 'goal' && d('own') === 1, player = d('player');
    const same = rows.find((r) => r.type === e.type && r.player === player && r.own === own);
    if (same) same.at.push(clocks[i]!);
    else rows.push({ player, own, type: e.type, from: own ? (side === 'home' ? 'away' : 'home') : side, at: [clocks[i]!] });
  });
  return rows.sort((a, b) => Number(a.type === 'red_card') - Number(b.type === 'red_card'));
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
const ORDERS = ['formation', 'line', 'width', 'intensity'] as const;
const SHAPES = ['4-4-2', '4-3-3', '3-5-2'] as const; // na ordem do motor
/** A ordem que um aceite carrega: o que mudou e para quanto. */
export type GivenOrder = { field: 'formation'; shape: string } | { field: 'line' | 'width' | 'intensity'; step: 0 | 1 | 2 | 3 | 4; value: number };
export function orderOf(e: { type: string; order?: string }): GivenOrder | null {
  if (e.type !== 'command_applied') return null;
  const d = parseDetail(e.order ?? ''), field = ORDERS[d('order') ?? -1], v = d('value');
  if (!field || v === null) return null;
  // Na formação, o nome dela; nas outras, o degrau de 0 a 4 e o número.
  return field === 'formation' ? { field, shape: SHAPES[v] ?? String(v) } : { field, step: (v < 20 ? 0 : v < 40 ? 1 : v <= 60 ? 2 : v <= 80 ? 3 : 4) as 0 | 1 | 2 | 3 | 4, value: v };
}
/** "Ritmo: muito alto (90)": a ordem nas palavras de quem joga. */
export const orderText = (o: GivenOrder, t: (key: `order.${GivenOrder['field']}` | `order.${'line' | 'width' | 'intensity'}.${0 | 1 | 2 | 3 | 4}`) => string): string =>
  o.field === 'formation' ? `${t('order.formation')}: ${o.shape}` : `${t(`order.${o.field}`)}: ${t(`order.${o.field}.${o.step}`)} (${o.value})`;
export const KEY_EVENTS = new Set(['match_started', 'goal', 'penalty', 'yellow_card', 'red_card', 'substitution', 'injury', 'withdrawn', 'half_time', 'full_time', 'command_applied', 'command_rejected', 'var_decision', 'stoppage_time', 'extra_time', 'extra_half_time', 'shootout_started', 'shootout_goal', 'shootout_miss']);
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
/** Sem hora marcada, o servidor joga a partida de uma vez: não há transmissão nem ordens, só o resultado logo depois. */
export const instant = (m: { status: string; kickoffAt: string | null }): boolean => m.status === 'live' && !m.kickoffAt;
/** Quantas fases faltam para a final: 0 é a final, 1 a semifinal. */
export const roundKey = (round: number, rounds: number | null): 'final' | 'semi' | 'quarter' | null => (rounds === null ? null : (['final', 'semi', 'quarter'] as const)[rounds - round] ?? null);

/** O que o placar significou para a equipe da lista: empate decidido nos pênaltis vale o que os pênaltis disseram. Nulo sem placar. */
export function formOf(f: { venue: 'home' | 'away'; match: { score: { home: number; away: number } | null; penalties?: { home: number; away: number } | null } | null }): 'win' | 'draw' | 'loss' | null {
  const m = f.match, s = m?.score && m.score.home === m.score.away ? m.penalties ?? m.score : m?.score;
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

type Fits = { id: string; position: string; secondaryPositions?: readonly string[] };
/** As formações só têm meio-campista, e volante e meia de ofício jogam ali quase como em casa, como na conta da comissão (familiarity em lineup.ts). */
const MIDDLE = ['DM', 'CM', 'AM'];
/** Joga ali também, sem ser a posição de origem. */
export const alsoPlays = (p: Pick<Fits, 'position' | 'secondaryPositions'>, slot: string): boolean => (p.secondaryPositions?.includes(slot) ?? false) || (MIDDLE.includes(p.position) && MIDDLE.includes(slot));
/** Preenche as vagas vazias de `starters` com quem joga na posição: primeiro os de origem, depois os que também jogam ali. */
function seat<T extends Fits>(starters: readonly (string | null)[], slots: readonly string[], free: T[], score: (p: T, slot: string) => number = () => 0): (string | null)[] {
  const out = [...starters];
  for (const fits of [(p: T, slot: string) => p.position === slot, alsoPlays]) {
    for (const [i, slot] of slots.entries()) {
      if (out[i]) continue;
      const at = free.reduce((best, p, k) => (fits(p, slot) && (best < 0 || score(p, slot) > score(free[best]!, slot)) ? k : best), -1);
      if (at >= 0) out[i] = free.splice(at, 1)[0]!.id;
    }
  }
  return out;
}
// O que pesa em cada posição, igual ao que a comissão do servidor usa (WEIGHTS em lineup.ts). Soma 10. Um teste compara as duas contas.
const WEIGHTS: Record<string, Partial<Record<(typeof ATTRIBUTES)[number], number>>> = {
  GK: { goalkeeping: 7, positioning: 1, composure: 2 },
  RB: { pace: 2, stamina: 2, tackling: 3, positioning: 2, passing: 1 }, LB: { pace: 2, stamina: 2, tackling: 3, positioning: 2, passing: 1 },
  CB: { tackling: 4, positioning: 3, strength: 2, composure: 1 },
  CM: { passing: 4, stamina: 2, positioning: 1, tackling: 1, dribbling: 1, composure: 1 },
  RW: { pace: 2, acceleration: 2, dribbling: 3, passing: 2, finishing: 1 }, LW: { pace: 2, acceleration: 2, dribbling: 3, passing: 2, finishing: 1 },
  ST: { finishing: 5, positioning: 2, pace: 1, strength: 1, composure: 1 },
};
type Rated = Fits & { condition: number | null; injury?: object | null; attributes?: { [K in (typeof ATTRIBUTES)[number]]: number } | null };
/** Quanto o atleta rende hoje na posição: atributos e cansaço. Sem atributos à vista, vale só o cansaço. */
export function rated(p: Rated, slot: string): number {
  const a = p.attributes, skill = a ? Object.entries(WEIGHTS[slot] ?? {}).reduce((n, [k, w]) => n + a[k as keyof typeof a] * w, 0) / 10 : 1;
  return skill * (.5 + .5 * (p.condition ?? 0));
}
// Um reserva para cada setor, na ordem em que fazem falta; depois, o melhor que sobrar na própria posição.
const BENCH_LINES = ['GK', 'CB', 'CM', 'ST', 'RW', 'LB', 'CM'];
// A linha de cada posição e quanto rende quem joga a essa distância dela, como na conta da comissão (LINE e familiarity em lineup.ts).
const LINE: Record<string, number> = { GK: 0, RB: 1, CB: 1, LB: 1, DM: 2, CM: 2, AM: 2, RW: 2, LW: 2, ST: 3 }, NEAR = [.88, .75, .65, .6];
/** Vagas sem ninguém da posição ficam com quem rende mais ali, de preferência da mesma linha. No gol ninguém improvisa, nem o goleiro na linha. */
function improvise(starters: readonly (string | null)[], slots: readonly string[], free: Rated[]): (string | null)[] {
  const out = [...starters], worth = (p: Rated, slot: string) => rated(p, slot) * NEAR[Math.abs(LINE[p.position]! - LINE[slot]!)]!;
  for (;;) {
    let best = -1, at = -1, who = -1;
    for (const [i, slot] of slots.entries()) if (!out[i] && slot !== 'GK') for (const [k, p] of free.entries()) if (p.position !== 'GK' && worth(p, slot) > best) { best = worth(p, slot); at = i; who = k; }
    if (at < 0) return out;
    out[at] = free.splice(who, 1)[0]!.id;
  }
}
/** Completa titulares e reservas com o melhor de cada posição hoje; onde falta atleta da posição, entra quem joga mais perto dela. */
export function fillByPosition(d: Draft, squad: Rated[]): Draft {
  const used = new Set([...d.starters, ...d.bench]);
  const free = squad.filter((p) => !used.has(p.id) && !p.injury);
  const slots = slotsOf(d.orders.formation), starters = improvise(seat(d.starters, slots, free, rated), slots, free), bench = seat(d.bench, BENCH_LINES.slice(0, d.bench.length), free, rated);
  free.sort((a, b) => Number(a.position === 'GK') - Number(b.position === 'GK') || rated(b, b.position) - rated(a, a.position));
  return { ...d, starters, bench: bench.map((id) => id ?? free.shift()?.id ?? null) };
}
/** Põe o time que a comissão sugere, que vem nas vagas do 4-4-2, na formação do rascunho. As ordens da pessoa ficam. */
export function suggest(d: Draft, s: { starters: readonly { playerId: string }[]; bench: readonly { playerId: string }[] }, squad: readonly Fits[]): Draft {
  const flat: Draft = { ...d, starters: s.starters.map((p) => p.playerId), bench: d.bench.map((_, i) => s.bench[i]?.playerId ?? null), orders: { ...d.orders, formation: null } };
  return d.orders.formation ? reshape(flat, squad, d.orders.formation) : flat;
}
/** Muda a formação com os mesmos onze: cada um vai para uma vaga da sua posição, e quem não tem vaga fica com as que sobrarem. */
export function reshape(d: Draft, squad: readonly Fits[], formation: Formation | null): Draft {
  const before = slotsOf(d.orders.formation), slots = slotsOf(formation), orders = { ...d.orders, formation };
  const kept = d.starters.map((id, i) => (before[i] === slots[i] ? id : null));
  const loose = d.starters.filter((id, i) => id !== null && kept[i] === null);
  const known = loose.flatMap((id) => squad.find((p) => p.id === id) ?? []);
  const starters = seat(kept, slots, known);
  // Dois atacantes para uma vaga: vai para o meio o que também joga ali, mesmo que a vaga de ataque já fosse dele.
  for (const [i, slot] of slots.entries()) if (!starters[i]) {
    const from = starters.findIndex((id, k) => squad.some((p) => p.id === id && alsoPlays(p, slot)) && known.some((p) => p.position === slots[k]));
    if (from < 0) continue;
    starters[i] = starters[from]!;
    starters[from] = known.splice(known.findIndex((p) => p.position === slots[from]), 1)[0]!.id;
  }
  const left = loose.filter((id) => !starters.includes(id));
  return { ...d, orders, starters: starters.map((id) => id ?? left.shift() ?? null) };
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
const ONE_OFF = new Set(['prize', 'transfer', 'release']);
/** Quanto entrou e saiu do caixa por mês, na média do que aconteceu nos últimos 90 dias (ou no trecho carregado, se for menor).
 * Saldo de abertura e empréstimos não são receita. Com menos de quatro semanas de movimentos não há média: devolve nulo. */
export type CashByCode = Map<string, { in: bigint; out: bigint }>;
/** O mês de caixa com o quanto veio e foi por código de lançamento; os mesmos números de monthlyCash, em uma só conta. */
export function monthlyFlows(transactions: Routes['getClubFinance']['response']['transactions'], today: string, upTo = today): { days: number; in: bigint; out: bigint; once: bigint; byCode: CashByCode } | null {
  const oldest = transactions.at(-1)?.worldDay;
  if (!oldest) return null;
  // upTo: a mesma conta, num trecho mais antigo, para ver para onde a sobra andou.
  // Sem mais páginas, o primeiro movimento é o começo das contas; com mais páginas, é só o começo do que veio. Nos dois casos a média não vai além dele.
  const start = addDays(upTo, -90), since = oldest > start ? oldest : start;
  const days = Math.round((Date.parse(upTo) - Date.parse(since)) / 86_400_000);
  if (days < 28) return null;
  // once: o que veio (ou foi) de premiação e de negócios de atletas, que não se repetem todo mês.
  let into = 0n, out = 0n, once = 0n;
  const raw: Map<string, { in: bigint; out: bigint }> = new Map();
  for (const x of transactions) {
    if (x.worldDay < since || x.worldDay > upTo || x.code === 'opening_balance' || x.code === 'loan') continue;
    for (const e of x.entries) if (e.account === 'cash') {
      const v = BigInt(e.cents), cur = raw.get(x.code) ?? { in: 0n, out: 0n };
      if (v > 0n) { into += v; cur.in += v; } else { out -= v; cur.out -= v; }
      if (ONE_OFF.has(x.code)) once += v;
      raw.set(x.code, cur);
    }
  }
  const d = BigInt(days), byCode: CashByCode = new Map([...raw].map(([code, v]) => [code, { in: v.in * 30n / d, out: v.out * 30n / d }]));
  return { days, in: into * 30n / d, out: out * 30n / d, once: once * 30n / d, byCode };
}
export function monthlyCash(transactions: Routes['getClubFinance']['response']['transactions'], today: string, upTo = today): { days: number; in: bigint; out: bigint; once: bigint } | null {
  const f = monthlyFlows(transactions, today, upTo);
  return f && { days: f.days, in: f.in, out: f.out, once: f.once };
}
/** As maiores parcelas de um lado do caixa, e o resto em uma linha (code nulo), para que as linhas somem exatamente o total. */
export function sharesOf(byCode: CashByCode, side: 'in' | 'out', total: bigint, top = 3): { code: string | null; cents: bigint }[] {
  const rows = [...byCode].filter(([, v]) => v[side] > 0n).map(([code, v]) => ({ code, cents: v[side] })).sort((a, b) => (a.cents > b.cents ? -1 : a.cents < b.cents ? 1 : 0));
  const shown = rows.slice(0, top), rest = total - shown.reduce((n, r) => n + r.cents, 0n);
  return rest > 0n ? [...shown, { code: null, cents: rest }] : shown;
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
/** Os três de linha que mais rendem na própria posição, sem contar o cansaço, entre os que não estão lesionados. */
export const strongest = (players: readonly SquadPlayer[]): SquadPlayer[] => {
  const level = (p: SquadPlayer) => rated({ ...p, condition: 1 }, p.position);
  return players.filter((p) => p.attributes && !p.injury && p.position !== 'GK').sort((a, b) => level(b) - level(a)).slice(0, 3);
};
/** A temporada como o torcedor escreve: a que atravessa o ano leva os dois, "2026/27". */
export const seasonName = (e: { season: string; seasonStartsYear: number }): string => (Number(e.season) === e.seasonStartsYear + 1 ? `${e.seasonStartsYear}/${e.season.slice(-2)}` : e.season);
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

/** Texto sem acento nem maiúscula, para busca. */
export const plain = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

type Placed = { name: string; country: { id: string; name: string; code?: string } | null; region: string | null; tier: number | null; decider: boolean };
/** Campeonatos por país: primeiro o de casa, depois os internacionais, depois os demais em ordem alfabética. Em cada um: divisões, copas, repescagens; os regionais à parte. */
export function byCountry<C extends Placed>(list: readonly C[], home: string | null, locale: string): { country: C['country']; list: C[]; regional: C[] }[] {
  const groups = new Map<string, C[]>();
  for (const c of list) { const k = c.country?.id ?? '', of = groups.get(k); if (of) of.push(c); else groups.set(k, [c]); }
  const rank = (c: C['country']) => (c === null ? 1 : c.id === home ? 0 : 2), order = (c: C) => c.tier ?? (c.decider ? 99 : 90);
  return [...groups.values()].map((of) => { const sorted = of.toSorted((a, b) => order(a) - order(b) || a.name.localeCompare(b.name, locale)); return { country: of[0]!.country, list: sorted.filter((c) => c.region === null), regional: sorted.filter((c) => c.region !== null) }; })
    .sort((a, b) => rank(a.country) - rank(b.country) || (a.country?.name ?? '').localeCompare(b.country?.name ?? '', locale));
}

type Entry = Routes['getClubCompetitions']['response']['competitions'][number];
/**
 * O campeonato com tabela que conta a história do clube hoje, na equipe principal se houver: o que está em andamento. Com mais de um, a liga nacional;
 * com nenhum, também ela. Em fevereiro é o estadual, e não uma Série C que só começa em abril.
 */
export function mainLeague(list: readonly Entry[] | undefined): Entry | undefined {
  const leagues = list?.filter((c) => c.league) ?? [], first = leagues.filter((c) => c.category === 'men_first'), all = first.length ? first : leagues;
  const best = (l: readonly Entry[]) => l.find((c) => c.edition.competition.tier !== null) ?? l[0];
  return best(all.filter((c) => c.edition.state === 'running')) ?? best(all);
}

export const SCOPES = ['sensible', 'affordable', 'any'] as const;
export type Scope = (typeof SCOPES)[number];
/** Tetos da busca no mercado, em centavos. `sensible`: até 30% do caixa e 10% da folha, sem passar do que ela ainda sustenta; `affordable`: tudo o que cabe. Folha já cheia não vira teto: a ficha avisa. */
export function capsOf(m: { cash: string | null; wages: string | null; payroll: string | null }, scope: Scope): { fee: string; wage: string | null } | null {
  if (scope === 'any' || !m.cash) return null;
  if (scope === 'affordable') return { fee: m.cash, wage: m.wages };
  const cash = BigInt(m.cash), room = m.wages && BigInt(m.wages), part = m.payroll && BigInt(m.payroll) / 10n;
  return { fee: String(cash * 3n / 10n || 1n), wage: room ? String((part && part < room ? part : room) || 1n) : null };
}

/** Quanto a folha passa do que o clube sustenta (por mês) com um salário a mais, e quantos meses inteiros o caixa cobre a sobra depois do que se paga agora. Nulo: cabe, ou não se sabe. */
export function payrollOver(means: { cash: string | null; payroll: string | null; limit: string | null; due?: string | null }, wage: string | null, replaces = '0', fee: string | null = null): { excess: string; months: number } | null {
  if (!wage || means.limit === null) return null;
  const excess = BigInt(means.payroll ?? '0') - BigInt(replaces) + BigInt(wage) - BigInt(means.limit), left = BigInt(means.cash ?? '0') - BigInt(fee ?? '0') - BigInt(means.due ?? '0');
  return excess > 0n ? { excess: String(excess), months: left > 0n ? Number(left / excess) : 0 } : null;
}
