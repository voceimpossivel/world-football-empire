// Traz para "Mundos" um mundo criado por fora (create.ts): ganha anfitrião, configurações e convite, e passa a andar pelo botão das pessoas.
import { parseArgs } from 'node:util';
import { connect, inTx, type Db } from '../../platform/db.ts';
import { audit } from '../../platform/audit.ts';
import { registerWorld } from '../../modules/permissions/contract.ts';
import { lockDay, setPace } from '../../modules/world/contract.ts';
import { paceFor } from './requests.ts';

export async function adoptWorld(db: Db, universeId: string, handle: string): Promise<{ members: number }> {
  return inTx(db, async (tx) => {
    await lockDay(tx, universeId);
    const host = (await tx.query<{ id: string }>('SELECT id FROM identity.app_user WHERE lower(handle) = lower($1) AND deleted_at IS NULL', [handle])).rows[0];
    if (!host) throw new Error(`não há conta com o apelido ${handle}`);
    if ((await tx.query('SELECT 1 FROM permissions.private_world WHERE universe_id = $1', [universeId])).rowCount) throw new Error('este mundo já está em Mundos');
    const others = (await tx.query<{ id: string }>('SELECT DISTINCT user_id id FROM permissions.club_role WHERE universe_id = $1 AND user_id <> $2', [universeId, host.id])).rows.map((r) => r.id);
    // Sempre com lugar para amigos: quem hoje está só pode convidar.
    await tx.query(`UPDATE world.universe SET kind = 'custom' WHERE id = $1`, [universeId]);
    await registerWorld(tx, { universeId, mode: 'shared', maxMembers: Math.max(8, others.length + 1), hostUserId: host.id });
    for (const id of others) await tx.query('INSERT INTO permissions.world_member (universe_id, user_id) VALUES ($1,$2)', [universeId, id]);
    await setPace(tx, universeId, paceFor(null));
    await audit(tx, host.id, 'worlds.adopt', `universe:${universeId}`);
    return { members: others.length + 1 };
  });
}

if (import.meta.main) {
  const { values: v } = parseArgs({ options: { universe: { type: 'string' }, anfitriao: { type: 'string' } } });
  const url = process.env['WFE_DATABASE_URL'];
  if (!url || !v.universe || !v.anfitriao) { console.error('uso: WFE_DATABASE_URL=... node src/app/universe/adopt.ts --universe N --anfitriao APELIDO'); process.exit(2); }
  const db = connect(url);
  try {
    const { members } = await adoptWorld(db, v.universe, v.anfitriao);
    console.log(`universo ${v.universe} agora está em Mundos, com ${members} pessoa(s)`);
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
}
