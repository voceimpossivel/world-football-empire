// Concede e retira o papel de operador. Só por aqui, na máquina do servidor: a API não sabe criar operadores.
// Uso: WFE_DATABASE_URL=... node src/app/operator.ts list | grant <id ou apelido> "<motivo>" | revoke <id ou apelido>
import { connect, inTx, type Db } from '../platform/db.ts';

/** Só dígitos é sempre número de conta, nunca apelido: um apelido "1001" não pode se passar pela conta 1001. */
export async function setOperator(db: Db, who: string, note: string | null): Promise<{ id: string; handle: string }> {
  return inTx(db, async (tx) => {
    const { rows } = await tx.query<{ id: string; handle: string }>(`SELECT id, handle FROM identity.app_user WHERE ${/^\d+$/.test(who) ? 'id::text = $1' : 'lower(handle) = lower($1)'} AND deleted_at IS NULL`, [who]);
    const user = rows[0];
    if (!user) throw new Error(`conta não encontrada: ${who}`);
    const id = user.id;
    if (note === null) { if (!(await tx.query('DELETE FROM permissions.operator WHERE user_id = $1', [id])).rowCount) throw new Error(`conta ${id} não é de operador`); }
    else await tx.query('INSERT INTO permissions.operator (user_id, note) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET note = excluded.note', [id, note]);
    return user;
  });
}

if (import.meta.main) {
  const url = process.env['WFE_DATABASE_URL'], [op, who, note, ...rest] = process.argv.slice(2);
  const ok = !rest.length && (op === 'list' ? !who : op === 'grant' ? who && note : op === 'revoke' && who && !note);
  if (!url || !ok) { console.error('uso: node src/app/operator.ts list | grant <id ou apelido> "<motivo>" | revoke <id ou apelido>'); process.exit(2); }
  const db = connect(url);
  try {
    if (op === 'list') for (const r of (await db.query('SELECT o.user_id, u.handle, o.note, o.granted_at FROM permissions.operator o JOIN identity.app_user u ON u.id = o.user_id ORDER BY o.granted_at')).rows) console.log(`${r.user_id} ${r.handle}, desde ${r.granted_at.toISOString().slice(0, 10)}: ${r.note}`);
    else { const u = await setOperator(db, who!, op === 'grant' ? note! : null); console.log(`conta ${u.id} (${u.handle}): ${op === 'grant' ? 'agora é operador' : 'deixou de ser operador'}`); }
  } catch (e) { console.error((e as Error).message); process.exitCode = 1; } finally { await db.end(); }
}
