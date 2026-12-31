/**
 * O que o atleta espera do clube e como reage ao que lhe dizem. Puro. Os números são suposições de projeto: pequenos perto do que o resultado e os
 * minutos já fazem com a moral, para que conversar ajude quem administra bem e nunca substitua jogar bem.
 */
export const ROLES = ['key', 'regular', 'rotation', 'backup', 'prospect'] as const;
export type SquadRole = (typeof ROLES)[number];
export type OwnRole = Exclude<SquadRole, 'key'>;
export const TOPICS = ['praise', 'demand', 'encourage', 'explain'] as const;
export type Topic = (typeof TOPICS)[number];
export type TalkReason = 'fits' | 'not_now' | 'too_low' | 'going_well' | 'bad_day';

/** Parte dos minutos que cada papel espera jogar, e a altura dele na hierarquia. */
export const SHARE: Readonly<Record<SquadRole, number>> = { key: .85, regular: .75, rotation: .35, backup: .1, prospect: .1 };
const HEIGHT: Readonly<Record<SquadRole, number>> = { key: 3, regular: 2, rotation: 1, prospect: .5, backup: 0 };
export const LIFE = {
  /** Um papel novo só depois destes dias; o que se espera dele entra aos poucos neste mesmo prazo. */
  roleDays: 30,
  /** Reação ao papel, por degrau acima ou abaixo de como ele se via, e em quantos dias passa. */
  up: .06, down: -.1, roleFades: 45,
  /** Quem perdeu a braçadeira. */
  armband: -.1, armbandFades: 30, captainDays: 30,
  /** Dias entre duas conversas com o mesmo atleta, conversas por equipe em cada semana e em quantos dias o efeito passa. */
  talkDays: 14, talksPerWeek: 3, talkFades: 28,
  /** Conversa que acerta o momento, e quanto ela vale com quem responde melhor a ela. Repetir o assunto em 90 dias perde força. */
  talk: .08, preferred: 1.5, repeatDays: 90, repeat: .6, wrong: -.06, tooLow: -.1,
  /**
   * Reunião com o elenco todo: só muda algo com a equipe abaixo do esperado, e nos dois tons pode dar errado. Cobrar mexe mais, para os dois lados.
   * A chance cresce com a liderança do capitão e cai a cada reunião dos últimos 90 dias: com capitão fraco ou grupo cansado de reunião, não vale a pena.
   */
  meeting: { days: 30, fades: 21, low: -.1, support: .1, demand: .18, supportFails: -.08, backfire: -.15, chance: .15, lead: .6, worn: .2, tooLow: -.55, least: .05 },
  /** Teto de tudo o que a pessoa consegue mexer na moral de um atleta. */
  most: .25,
  /** Quanto o melhor capitão possível segura a moral coletiva quando ela está abaixo do normal. */
  captain: .25,
  /** Mentor: idade e liderança mínimas, idade máxima do garoto na temporada, mentores por equipe, dias até poder trocar. */
  mentor: { age: 26, leadership: .55, pupilAge: 21, perTeam: 3, days: 30,
    /** Evolução da semana do garoto, e quanto cada dia com mentor vale a mais na adaptação ao profissional. */
    growth: 1.03, settling: .5 },
} as const;

/** O lugar do atleta na disputa pela própria posição: titular, alternativa ou fora das duas. */
export type Place = 'eleven' | 'second' | 'out';
/** Como o atleta se vê, pelo lugar dele na posição e pela idade que completa no ano. */
export const ownRole = (place: Place, seasonAge: number): OwnRole => (place === 'eleven' ? 'regular' : place === 'second' ? 'rotation' : seasonAge <= 21 ? 'prospect' : 'backup');

/** Minutos que ele espera. Promessa acima do que ele se acha vale inteira; abaixo, ele só aceita metade. days: há quanto tempo foi combinada. */
export function expectedShare(own: OwnRole, promise: { role: SquadRole; days: number } | null): number {
  const base = SHARE[own];
  if (!promise) return base;
  const p = SHARE[promise.role], agreed = p >= base ? p : (p + base) / 2;
  return base + (agreed - base) * Math.min(1, Math.max(0, promise.days) / LIFE.roleDays);
}
const fading = (effect: number, days: number, over: number): number => (days < 0 || days >= over ? 0 : effect * (1 - days / over));
export function roleEffect(own: OwnRole, role: SquadRole, days: number): number {
  const step = HEIGHT[role] - HEIGHT[own];
  return fading(step * (step > 0 ? LIFE.up : -LIFE.down), days, LIFE.roleFades);
}
export const talkEffect = (hundredths: number, days: number): number => fading(hundredths / 100, days, LIFE.talkFades);
export const armbandEffect = (days: number): number => fading(LIFE.armband, days, LIFE.armbandFades);

/** De 0 a 1: calma, experiência e tempo de clube. */
export const leadership = (composure: number, age: number, years: number): number =>
  Math.round(100 * (.5 * composure / 100 + .3 * Math.min(1, Math.max(0, (age - 18) / 14)) + .2 * Math.min(1, Math.max(0, years) / 5))) / 100;

export interface Mind {
  /** Moral de hoje; nula para quem está lesionado. */
  morale: number | null;
  /** Partes dela: fase da equipe e minutos. */
  team: number; minutes: number;
  /** Parte dos minutos recentes que jogou. */
  share: number; injured: boolean;
}
/** repeats: quantas vezes o mesmo assunto já foi usado com ele nos últimos 90 dias. luck: uniforme em [0, 1). */
export function answerTalk(topic: Topic, m: Mind, prefers: Topic, repeats: number, luck: number): { reaction: 'good' | 'neutral' | 'bad'; reason: TalkReason; effect: number } {
  const neutral = (reason: TalkReason) => ({ reaction: 'neutral' as const, reason, effect: 0 });
  const bad = (reason: TalkReason, effect: number) => ({ reaction: 'bad' as const, reason, effect: Math.round(100 * effect) });
  const morale = m.morale ?? 0, plays = m.share >= .5;
  if (topic === 'demand' && morale <= -.3) return bad('too_low', LIFE.tooLow);
  if (topic === 'demand' && m.team >= .05) return bad('going_well', LIFE.wrong);
  const fits = { praise: plays && m.team >= 0, demand: plays && m.team < 0, encourage: m.injured || morale <= -.1, explain: m.minutes <= -.05 }[topic];
  if (!fits) return neutral('not_now');
  if (luck < (topic === prefers ? .05 : .2)) return neutral('bad_day');
  const size = topic === 'explain' ? Math.min(.13, Math.max(LIFE.talk, .6 * -m.minutes)) : LIFE.talk;
  return { reaction: 'good', reason: 'fits', effect: Math.max(1, Math.round(100 * size * (topic === prefers ? LIFE.preferred : 1) * LIFE.repeat ** repeats)) };
}

export const TONES = ['support', 'demand'] as const;
export type Tone = (typeof TONES)[number];
export const meetingEffect = (hundredths: number, days: number): number => fading(hundredths / 100, days, LIFE.meeting.fades);
/** team: fase da equipe, com o que o capitão segura. lead: liderança do capitão. before: reuniões nos últimos 90 dias. */
export function meetingChance(tone: Tone, team: number, lead: number, before: number): number {
  const m = LIFE.meeting, chance = (m.chance + m.lead * lead - m.worn * before) * (tone === 'demand' && team <= m.tooLow ? .5 : 1);
  return Math.round(100 * Math.max(m.least, chance)) / 100;
}
/** luck: uniforme em [0, 1). */
export function answerMeeting(tone: Tone, team: number, lead: number, before: number, luck: number): { reaction: 'good' | 'neutral' | 'bad'; effect: number } {
  const m = LIFE.meeting, points = (n: number) => Math.round(100 * n);
  // Time rendendo o esperado: não há o que consertar, e cobrar só irrita.
  if (team > m.low) return tone === 'demand' ? { reaction: 'bad', effect: points(m.backfire) } : { reaction: 'neutral', effect: 0 };
  return luck < meetingChance(tone, team, lead, before)
    ? { reaction: 'good', effect: points(m[tone]) }
    : { reaction: 'bad', effect: points(tone === 'demand' ? m.backfire : m.supportFails) };
}
