import type { Tx } from '../../platform/db.ts';
import { usualPitches } from '../../modules/academy/contract.ts';
import { catalog, catalogCountries } from '../universe/clubs/index.ts';
import { insert } from '../universe/save.ts';
import { TRAINING_CENTRES, type TrainingCentre } from '../universe/training-centres.ts';

/** O centro que a base de um clube real usa: o que é só do profissional não conta, a não ser que não haja outro. O número de campos soma os centros usados, e é suposto se algum não tem fonte. */
export function groundFrom(centres: readonly TrainingCentre[], reputation: number): { name: string | null; city: string | null; opened_year: number | null; source: string | null; pitches: number; estimated: boolean } {
  const young = centres.filter((c) => c.use !== 'professional'), used = young.length ? young : centres, best = used.find((c) => c.use === 'youth') ?? used.find((c) => c.use === 'both') ?? used[0];
  const known = young.length > 0 && young.every((c) => c.pitches !== null);
  return { name: best?.name ?? null, city: best?.city ?? null, opened_year: best?.opened ?? null, source: best?.source ?? null, estimated: !known, pitches: known ? young.reduce((n, c) => n + c.pitches!, 0) : usualPitches(reputation) };
}

/** Dá centro de treinamento a quem ainda não tem: universo novo ou de antes deste módulo. */
export async function settleGrounds(tx: Tx, universeId: string): Promise<void> {
  if ((await tx.query('SELECT 1 FROM academy.training_ground WHERE universe_id = $1 LIMIT 1', [universeId])).rowCount) return;
  const { rows } = await tx.query<{ id: string; name: string; reputation: number; code: string; real: boolean }>(
    `SELECT c.id, c.name, c.reputation, k.code, c.content_origin = 'public' "real" FROM clubs.club c JOIN world.country k ON k.id = c.country_id WHERE c.universe_id = $1 ORDER BY c.id`, [universeId]);
  const known = new Set(catalogCountries()), ids = new Map<string, string>();
  for (const code of new Set(rows.filter((r) => r.real && known.has(r.code)).map((r) => r.code))) for (const c of catalog(code).clubs) ids.set(`${code}/${c.name}`, c.id);
  const byClub = new Map<string, TrainingCentre[]>();
  for (const c of TRAINING_CENTRES.centres) byClub.set(c.club, [...(byClub.get(c.club) ?? []), c]);
  await insert(tx, 'academy.training_ground', rows.map((r) => {
    const id = r.real ? ids.get(`${r.code}/${r.name.replace(/ \([A-Z]{3}\)$/, '')}`) : undefined;
    return { club_id: r.id, universe_id: universeId, ...groundFrom(id ? byClub.get(id) ?? [] : [], r.reputation) };
  }));
}
