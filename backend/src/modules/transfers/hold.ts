/** Quantas horas de relógio de verdade um prazo entre duas pessoas dura no mínimo. Os testes que correm dias em segundos zeram. */
export const PERSON_HOLD = { hours: 24 };
/** Condição SQL: o passo de pessoa ainda está dentro do prazo mínimo. */
export const held = (column = 'person_at'): string => `(${column} IS NOT NULL AND ${column} > now() - make_interval(mins => ${Math.round(PERSON_HOLD.hours * 60)}))`;
/** A hora em que o prazo mínimo acaba, em ISO, ou nulo. */
export const holdEnd = (column = 'person_at'): string => `CASE WHEN ${held(column)} THEN to_char((${column} + make_interval(mins => ${Math.round(PERSON_HOLD.hours * 60)})) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') END`;
/** O mesmo, para quem já tem a linha em mãos: a hora em que o prazo mínimo acaba, ou nulo se já passou ou não há pessoa dos dois lados. */
export function holdOf(personAt: Date | string | null): string | null {
  const end = personAt === null ? 0 : new Date(personAt).getTime() + PERSON_HOLD.hours * 3_600_000;
  return end > Date.now() ? new Date(end).toISOString() : null;
}
