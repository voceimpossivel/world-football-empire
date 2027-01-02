import type { Preparation } from '../../modules/academy/contract.ts';
import { overEverything, type Db, type Tx } from '../../platform/db.ts';

const SKILLS = ['pace', 'acceleration', 'stamina', 'strength', 'passing', 'dribbling', 'finishing', 'tackling', 'positioning', 'goalkeeping', 'composure'] as const;
type Skill = (typeof SKILLS)[number];
/** Os atributos de uma linha `a` do histórico, num objeto só. */
export const SKILL_COLUMNS = `json_build_object(${SKILLS.map((s) => `'${s}', a.${s}`).join(', ')})`;
export interface Candidate {
  playerId: string; position: string; secondary: string[]; heightCm: number;
  /** De país diferente do clube. */
  foreign: boolean;
  /** De 0 (exausto) a 1. */
  condition: number;
  /** 'left', 'right' ou 'both'; ausente vale 'both'. */
  foot?: string;
  skills: Record<Skill, number>;
  /** Tem promessa de vaga em vigor com o clube: quem a fez, se está apto, ganha preferência no posto (ver PROMISED). */
  promised?: boolean;
}

/**
 * Quem tem promessa de vaga em vigor entra na frente quando não fica muito atrás do melhor do posto: até esta folga, em fração da nota do melhor,
 * e com este bônus sobre a nota. Escolhas nossas, sem medição com gente de verdade; só vale onde a escalação é automática.
 */
export const PROMISED = { slack: .85, bonus: 1.15, fitness: .6 } as const;

/** Os onze titulares, na ordem que o motor espera do 4-4-2. */
export const SLOTS = ['GK', 'RB', 'CB', 'CB', 'LB', 'RW', 'CM', 'CM', 'LW', 'ST', 'ST'] as const;
/** Quem ocupa cada índice do elenco em cada formação do motor (kFormations em move.cpp), com os papéis que sabemos avaliar. */
export const FORMATION_SLOTS = {
  '4-4-2': SLOTS,
  '4-3-3': ['GK', 'RB', 'CB', 'CB', 'LB', 'RW', 'CM', 'CM', 'LW', 'CM', 'ST'],
  '3-5-2': ['GK', 'RB', 'CB', 'CB', 'CB', 'CM', 'CM', 'CM', 'LB', 'ST', 'ST'],
} as const;
const LINE: Record<string, number> = { GK: 0, RB: 1, CB: 1, LB: 1, DM: 2, CM: 2, AM: 2, RW: 2, LW: 2, ST: 3 };
// O que pesa em cada posição. Soma 10.
const WEIGHTS: Record<string, Partial<Record<Skill, number>>> = {
  GK: { goalkeeping: 7, positioning: 1, composure: 2 },
  RB: { pace: 2, stamina: 2, tackling: 3, positioning: 2, passing: 1 }, LB: { pace: 2, stamina: 2, tackling: 3, positioning: 2, passing: 1 },
  CB: { tackling: 4, positioning: 3, strength: 2, composure: 1 },
  CM: { passing: 4, stamina: 2, positioning: 1, tackling: 1, dribbling: 1, composure: 1 },
  RW: { pace: 2, acceleration: 2, dribbling: 3, passing: 2, finishing: 1 }, LW: { pace: 2, acceleration: 2, dribbling: 3, passing: 2, finishing: 1 },
  ST: { finishing: 5, positioning: 2, pace: 1, strength: 1, composure: 1 },
};

// Montado uma vez: a nota é calculada centenas de milhares de vezes por dia.
const WEIGHED = Object.fromEntries(Object.entries(WEIGHTS).map(([slot, w]) => [slot, Object.entries(w) as [Skill, number][]]));

/** As formações só têm meio-campista: volante e meia de ofício jogam ali como em casa, quase sem perda. */
const MIDDLE = new Set(['DM', 'CM', 'AM']);
export const familiarity = (c: Pick<Candidate, 'position' | 'secondary'>, slot: string): number => {
  if (c.position === slot) return 1;
  if ((c.position === 'GK') !== (slot === 'GK')) return .3;
  if (c.secondary.includes(slot) || (MIDDLE.has(c.position) && MIDDLE.has(slot))) return .95;
  return [.88, .75, .65, .6][Math.abs(LINE[c.position]! - LINE[slot]!)]!;
};
/** Quanto o atleta rende naquela posição hoje: atributos, costume e cansaço. */
export function rating(c: Candidate, slot: string): number {
  let sum = 0;
  for (const [k, w] of WEIGHED[slot]!) sum += c.skills[k] * w;
  return sum / 10 * familiarity(c, slot) * (.5 + .5 * c.condition);
}

/**
 * Tira os estrangeiros além do limite do campeonato. Ficam primeiro os que a pessoa escolheu, na ordem dela, e depois os melhores.
 * Nunca deixa a equipe com menos de onze nem sem goleiro: ter partida vale mais do que o limite.
 */
export function limitForeigners<T extends Candidate>(squad: T[], max: number, chosen?: { playerIds: readonly (string | null)[]; bench: readonly string[] }): T[] {
  const wanted = [...(chosen?.playerIds ?? []), ...(chosen?.bench ?? [])], place = (c: T): number => { const i = wanted.indexOf(c.playerId); return i < 0 ? wanted.length : i; };
  const best = (c: T): number => Math.max(...Object.keys(WEIGHTS).map((s) => rating(c, s)));
  const extra = squad.filter((c) => c.foreign).sort((a, b) => place(a) - place(b) || best(b) - best(a) || (BigInt(a.playerId) < BigInt(b.playerId) ? -1 : 1)).slice(max);
  let out = squad;
  for (const c of extra.reverse()) {
    const rest = out.filter((x) => x !== c);
    if (rest.length >= SLOTS.length && (c.position !== 'GK' || rest.some((x) => x.position === 'GK'))) out = rest;
  }
  return out;
}

/**
 * Titulares na ordem de `slots` e depois os reservas. Não sorteia nada. Nulo se não há onze atletas.
 * Escolhe o melhor par (posição, atleta) por vez e depois troca dois a dois enquanto a soma melhorar.
 * O que a pessoa escolheu (chosen) é respeitado; só as vagas nulas são completadas.
 */
export function pickLineup(squad: Candidate[], benchSize: number, chosen?: { playerIds: readonly (string | null)[]; bench: readonly string[] }, slots: readonly string[] = SLOTS): Candidate[] | null {
  if (squad.length < slots.length) return null;
  const pool = [...squad].sort((a, b) => (BigInt(a.playerId) < BigInt(b.playerId) ? -1 : 1));
  const score = slots.map((s) => pool.map((c) => rating(c, s)));
  // Quem prometeu vaga a ele e está apto entra na frente, se não ficar muito atrás do melhor do posto.
  slots.forEach((_, s) => {
    const top = Math.max(...score[s]!);
    pool.forEach((c, p) => { if (c.promised && c.condition >= PROMISED.fitness && score[s]![p]! >= PROMISED.slack * top) score[s]![p] = score[s]![p]! * PROMISED.bonus; });
  });
  const at = new Array<number>(pool.length).fill(-1); // atleta -> vaga
  const who = new Array<number>(slots.length).fill(-1);
  const fixed = slots.map((_, s) => {
    const p = pool.findIndex((c) => c.playerId === chosen?.playerIds[s]);
    if (p < 0) return false;
    who[s] = p; at[p] = s;
    return true;
  });
  while (who.includes(-1)) {
    let best = -1, bs = 0, bp = 0;
    // O gol primeiro: ninguém improvisa ali por engano.
    const goal = who[0] === -1;
    for (let s = goal ? 0 : 1; s < (goal ? 1 : slots.length); s++) if (who[s] === -1)
      for (let p = 0; p < pool.length; p++) if (at[p] === -1 && score[s]![p]! > best) { best = score[s]![p]!; bs = s; bp = p; }
    who[bs] = bp; at[bp] = bs;
  }
  for (let better = true; better;) {
    better = false;
    for (let s = 0; s < slots.length; s++) if (!fixed[s]) for (let p = 0; p < pool.length; p++) {
      const o = who[s]!, t = at[p]!;
      if (p === o || (t >= 0 && fixed[t])) continue;
      const gain = score[s]![p]! - score[s]![o]! + (t >= 0 ? score[t]![o]! - score[t]![p]! : 0);
      if (gain <= 1e-9) continue;
      who[s] = p; at[p] = s; at[o] = t; if (t >= 0) who[t] = o;
      better = true;
    }
  }
  const top = (c: Candidate) => Math.max(...slots.slice(1).map((s) => rating(c, s)));
  const rest = pool.filter((_, p) => at[p] === -1);
  const wanted = (chosen?.bench ?? []).flatMap((id) => rest.filter((c) => c.playerId === id));
  const others = rest.filter((c) => !wanted.includes(c));
  const keepers = others.filter((c) => c.position === 'GK').sort((a, b) => rating(b, 'GK') - rating(a, 'GK'));
  const field = others.filter((c) => c.position !== 'GK').sort((a, b) => top(b) - top(a));
  return [...who.map((p) => pool[p]!), ...[...wanted, ...(wanted.some((c) => c.position === 'GK') ? [] : keepers.slice(0, 1)), ...field].slice(0, benchSize)];
}

/**
 * Quem pode jogar no dia, por equipe: no elenco, com contrato no clube, dentro da idade da categoria e sem lesão.
 * Quem está com a seleção não joga pelo clube; na equipe de um país, são os convocados.
 * from 'club': em vez do elenco, os atletas das outras equipes do clube que a categoria aceita. homeTeamId é a equipe de cada um.
 */
export async function candidates(db: Db | Tx, teamIds: string[], day: string, from: 'team' | 'club' = 'team'): Promise<Map<string, (Candidate & { homeTeamId: string })[]>> {
  const read = () => db.query<Candidate & { teamId: string; homeTeamId: string }>(
    `SELECT g.id "teamId", s.team_id "homeTeamId", p.id "playerId", p.position, p.secondary_positions secondary, p.height_cm "heightCm", p.preferred_foot foot, p.country_id <> b.country_id "foreign",
       coalesce(1 - c.fatigue / 10000.0, 1)::float8 condition, h.skills,
        EXISTS (SELECT 1 FROM squad.role_promise r WHERE r.club_id = g.club_id AND r.player_id = p.id AND r.role IN ('key', 'regular') AND r.made_on <= $2::date AND $2::date < r.made_on + 90) promised
     FROM clubs.team g JOIN clubs.club b ON b.id = g.club_id JOIN clubs.team_category k ON k.code = g.category JOIN clubs.team t ON ${from === 'team' ? 't.id = g.id' : 't.club_id = g.club_id AND t.id <> g.id'}
     JOIN academy.squad_member s ON s.team_id = t.id JOIN players.player p ON p.id = s.player_id${from === 'team' ? '' : ' AND p.gender = k.gender'}
     JOIN contracts.contract x ON x.player_id = p.id AND x.club_id = t.club_id AND x.period @> $2::date
     LEFT JOIN academy.condition c ON c.player_id = p.id
     JOIN LATERAL (SELECT ${SKILL_COLUMNS} skills
       FROM players.attribute_history a WHERE a.player_id = p.id AND a.effective_on <= $2::date ORDER BY a.effective_on DESC LIMIT 1) h ON true
     WHERE g.id = ANY($1) AND s.period @> $2::date
       AND (k.max_age IS NULL OR extract(year FROM $2::date) - extract(year FROM p.birth_date) <= k.max_age)
       AND NOT EXISTS (SELECT 1 FROM academy.call_up u WHERE u.player_id = p.id AND u.period @> $2::date)
       AND NOT EXISTS (SELECT 1 FROM medical.injury i WHERE i.player_id = p.id AND i.injured_on < $2::date AND (i.returned_on IS NULL OR i.returned_on > $2::date))
     ${from === 'club' ? '' : `UNION ALL
     SELECT g.id, g.id, p.id, p.position, p.secondary_positions, p.height_cm, p.preferred_foot, false, coalesce(1 - c.fatigue / 10000.0, 1)::float8, h.skills, false
     FROM clubs.team g JOIN academy.call_up u ON u.team_id = g.id AND u.period @> $2::date JOIN players.player p ON p.id = u.player_id LEFT JOIN academy.condition c ON c.player_id = p.id
     JOIN LATERAL (SELECT ${SKILL_COLUMNS} skills FROM players.attribute_history a WHERE a.player_id = p.id AND a.effective_on <= $2::date ORDER BY a.effective_on DESC LIMIT 1) h ON true
     WHERE g.id = ANY($1) AND g.country_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM medical.injury i WHERE i.player_id = p.id AND i.injured_on < $2::date AND (i.returned_on IS NULL OR i.returned_on > $2::date))`}
     ORDER BY 1, 3, 2`, [teamIds, day]);
  // A rodada inteira cruza por tabelas; poucas equipes, pelos índices.
  const { rows } = await (teamIds.length > 100 ? overEverything(db, read) : read());
  const out = new Map<string, (Candidate & { homeTeamId: string })[]>(teamIds.map((t) => [t, []]));
  for (const { teamId, ...c } of rows) out.get(teamId)!.push(c);
  return out;
}

/** Quanto um garoto recém-chegado ao profissional rende a menos em passe, colocação e calma no primeiro dia. Quem chega de outro clube perde metade disto. */
export const UNSETTLED = .06;
/** Do 1 a 100 do jogo para as unidades do motor. O cansaço acumulado reduz só o fôlego. settled: adaptação de quem subiu da base ou chegou de fora, de 0 a 1. prep: o que o treino da semana leva para o jogo. */
const boost = (v: number, by: number): number => Math.min(1, v * (1 + by));
export const toEngine = (c: Candidate, morale = 0, settled = 1, prep: Preparation = { sharpness: 0, head: 0 }) => ({
  playerId: c.playerId, maxSpeed: (6.2 + .033 * c.skills.pace) * (1 + prep.sharpness / 2), accel: (2.6 + .026 * c.skills.acceleration) * (1 + prep.sharpness / 2), stamina: boost(c.skills.stamina / 100, prep.sharpness), condition: c.condition, morale, ...(c.foot === 'left' ? { foot: -1 as const } : c.foot === 'right' ? { foot: 1 as const } : {}),
  skills: {
    strength: boost(c.skills.strength / 100, prep.sharpness), passing: boost(c.skills.passing / 100 * (1 - UNSETTLED * (1 - settled)), prep.sharpness), dribbling: boost(c.skills.dribbling / 100, prep.sharpness), finishing: boost(c.skills.finishing / 100, prep.sharpness),
    tackling: boost(c.skills.tackling / 100, prep.sharpness), positioning: boost(c.skills.positioning / 100 * (1 - UNSETTLED * (1 - settled)), prep.head), goalkeeping: boost(c.skills.goalkeeping / 100, prep.sharpness), composure: boost(c.skills.composure / 100 * (1 - UNSETTLED * (1 - settled)), prep.head), height: c.heightCm / 100,
  },
});
