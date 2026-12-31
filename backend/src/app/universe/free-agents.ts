import { connect, inTx, type Tx } from '../../platform/db.ts';
import { seedOf } from '../../platform/seed.ts';
import { createGrowthProfiles } from '../../modules/academy/contract.ts';
import { ATTRIBUTES, draftPlayer, POSITIONS } from './generate.ts';
import { plain, type NamePool } from './names.ts';
import { BRAZILIAN } from './real.ts';
import { SPANISH } from './real-neighbours.ts';
import { Rng } from './rng.ts';
import { insert, reserve } from './save.ts';

/**
 * Atletas sem clube. Os elencos reais só trazem quem tem contrato, e sem isto o mundo nascia sem ninguém para
 * contratar de graça. São inventados, adultos e, como na vida real, quase todos modestos.
 */
const ORIGINS: readonly (readonly [string, NamePool, number])[] = [['BRA', BRAZILIAN, 24], ['ARG', SPANISH, 3], ['URU', SPANISH, 2], ['COL', SPANISH, 2], ['PAR', SPANISH, 1]];

/** Grava os livres no universo e devolve quantos foram. ORIGINS dá quantos há de cada país em cada posição. Não faz nada num universo que já recebeu os seus. */
export async function addFreeAgents(tx: Tx, universeId: string): Promise<number> {
  const u = (await tx.query<{ seed: string; day: string }>('SELECT seed::text seed, current_day::text "day" FROM world.universe WHERE id = $1 FOR UPDATE', [universeId])).rows[0];
  if (!u) throw new Error(`universo ${universeId} não existe`);
  const taken = (await tx.query<{ name: string; free: boolean }>(
    `SELECT p.full_name name, NOT EXISTS (SELECT 1 FROM contracts.contract c WHERE c.player_id = p.id) AND NOT p.outside free FROM players.player p WHERE p.universe_id = $1`, [universeId])).rows;
  if (taken.some((p) => p.free)) return 0;
  const countries = new Map((await tx.query<{ id: string; code: string }>('SELECT id, code FROM world.country WHERE universe_id = $1', [universeId])).rows.map((c) => [c.code, c.id]));
  const used = new Set(taken.map((p) => plain(p.name))), r = new Rng(`${u.seed}/livres`), year = Number(u.day.slice(0, 4));
  const found = ORIGINS.flatMap(([code, pool, each]) => {
    const country = countries.get(code);
    if (!country) return [];
    return POSITIONS.flatMap((position) => Array.from({ length: each }, () => {
      const age = r.int(19, 36), level = Math.round(Math.max(36, Math.min(70, 52 + r.gauss() * 7)));
      return { country, player: draftPlayer(r, { country: 0, club: 0, category: 'men_first', position, age, level, academy: 0 }, year, pool, used) };
    }));
  });
  const ids = await reserve(tx, 'players.player', found.length);
  await insert(tx, 'players.player', found.map(({ country, player: p }, i) => ({
    id: ids[i], universe_id: universeId, country_id: country, full_name: p.fullName, birth_date: p.birthDate, gender: 'men', preferred_foot: p.foot,
    height_cm: p.heightCm, content_origin: 'procedural', position: p.position, secondary_positions: p.secondary,
  })));
  await insert(tx, 'players.attribute_history', found.map(({ player: p }, i) => ({ player_id: ids[i], effective_on: u.day, ...Object.fromEntries(ATTRIBUTES.map((a) => [a, p.attributes[a]])) })));
  await createGrowthProfiles(tx, universeId, u.day, found.map(({ player: p }, i) => ({ playerId: ids[i]!, seed: seedOf(u.seed, 'free-growth', i), goalkeeper: p.position === 'GK' })));
  return found.length;
}

// Para um mundo que já existe: node src/app/universe/free-agents.ts --universe ID
if (import.meta.main) {
  const universe = process.argv[process.argv.indexOf('--universe') + 1]!;
  const db = connect(process.env['WFE_DATABASE_URL']!);
  try { console.log(`${await inTx(db, (tx) => addFreeAgents(tx, universe))} atletas sem clube criados`); } finally { await db.end(); }
}
