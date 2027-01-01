/** Quantas horas de relógio de verdade a porta fechada entre duas pessoas dura no mínimo. Os testes que correm dias em segundos zeram. */
export const PERSON_HOLD = { hours: 24 };
/** Condição SQL: a porta fechada entre pessoas ainda está dentro do prazo mínimo. */
export const held = (column = 'person_at'): string => `(${column} IS NOT NULL AND ${column} > now() - make_interval(mins => ${Math.round(PERSON_HOLD.hours * 60)}))`;
/** Em quantos segundos, no máximo, o clube do computador responde a uma pessoa. Zero: na mesma hora. O servidor lê WFE_REPLY_SECONDS ao subir. */
export const AI_REPLY = { seconds: 0 };
/** Segundos até a resposta: varia entre um quinto e o prazo inteiro, sempre igual para o mesmo passo. */
export const replyDelay = (negotiationId: string, version: number): number =>
  Math.round(AI_REPLY.seconds * (.2 + .8 * ((Number(negotiationId) * 7919 + version * 104729) % 1000) / 999));
