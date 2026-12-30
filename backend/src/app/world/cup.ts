import type { Tx } from '../../platform/db.ts';
import { createEdition } from '../../modules/competitions/contract.ts';
import { scheduleEdition } from '../../modules/calendar/contract.ts';
import type { Category } from '../universe/generate.ts';

/** As categorias de base que têm liga e copa. */
export const YOUTH = ['men_u20', 'men_u17', 'men_u15'] as const;

/**
 * Cria e marca a copa nacional de uma categoria, se o país ainda não tem uma nesta temporada. Chamar depois de marcar as ligas dela.
 * teamIds vem do mais forte para o mais fraco: divisão e, dentro dela, a ordem da liga. Os primeiros folgam na primeira fase quando
 * o número de clubes não é potência de dois. Devolve se criou.
 */
export async function openCup(tx: Tx, c: { universeId: string; countryId: string; season: string; teamIds: string[]; drawSeed: bigint; /** Sem isto, a do time principal. */ category?: Category; /** Nome na criação; sem isto, "Copa de" e o país, ou na base o da liga dela. */ name?: string }): Promise<boolean> {
  if (c.teamIds.length < 2) return false;
  const category = c.category ?? 'men_first';
  const cups = (await tx.query<{ id: string; now: boolean }>(
    `SELECT c.id, EXISTS (SELECT 1 FROM competitions.edition e WHERE e.competition_id = c.id AND e.season = $3) now
     FROM competitions.competition c WHERE c.universe_id = $1 AND c.country_id = $2 AND c.category = $4 AND c.format = 'cup' ORDER BY c.id`, [c.universeId, c.countryId, c.season, category])).rows;
  if (cups.some((x) => x.now)) return false;
  const competitionId = cups[0]?.id ?? (await tx.query<{ id: string }>(
    `INSERT INTO competitions.competition (universe_id, country_id, name, category, format) SELECT $1, id, coalesce($3, (SELECT regexp_replace(l.name, '^Liga', 'Copa') FROM competitions.competition l WHERE l.universe_id = $1 AND l.country_id = $2 AND l.category = $4 AND l.category <> 'men_first' AND l.tier = 1), 'Copa de ' || name), $4, 'cup'
     FROM world.country WHERE id = $2 RETURNING id`, [c.universeId, c.countryId, c.name ?? null, category])).rows[0]!.id;
  // As regras de campo são as da primeira divisão da categoria.
  const ruleSetId = (await tx.query<{ r: string }>(
    `SELECT e.rule_set_id r FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id
     WHERE c.universe_id = $1 AND c.country_id = $2 AND c.category = $4 AND c.format <> 'cup' AND e.season = $3 ORDER BY c.tier NULLS LAST, c.id LIMIT 1`, [c.universeId, c.countryId, c.season, category])).rows[0]!.r;
  const { editionId } = await createEdition(tx, { competitionId, season: c.season, ruleSetId, drawSeed: c.drawSeed, teamIds: c.teamIds });
  await scheduleEdition(tx, editionId, { from: `${c.season}-02-01`, to: `${c.season}-11-30` });
  return true;
}
