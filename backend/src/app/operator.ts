// Concede e retira o papel de operador. Só por aqui, na máquina do servidor: a API não sabe criar operadores.
// Uso: WFE_DATABASE_URL=... node src/app/operator.ts list | grant <id ou apelido> "<motivo>" | revoke <id ou apelido>
import { connect, inTx, type Db } from '../platform/db.ts';

export async function setOperator(db: Db, who: string, note: string | null): Promise<string> {
  return inTx(db, async (tx) => {
    const { rows } = await tx.query<{ id: string }>('SELECT id FROM identity.app_user WHERE (id::text = $1 OR handle = $1) AND deleted_at IS NULL', [who]);
    if (rows.length !== 1) throw new Error(rows.length ? `"${who}" é o número de uma conta e o apelido de outra: use o apelido ou o número que só uma tenha` : `conta não encontrada: ${who}`);
    const id = rows[0]!.id;
    if (note === null) { if (!(await tx.query('DELETE FROM permissions.operator WHERE user_id = $1', [id])).rowCount) throw new Error(`conta ${id} não é de operador`); }
    else await tx.query('INSERT INTO permissions.operator (user_id, note) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET note = excluded.note', [id, note]);
    return id;
  });
}

if (import.meta.main) {
  const url = process.env['WFE_DATABASE_URL'], [op, who, note, ...rest] = process.argv.slice(2);
  const ok = !rest.length && (op === 'list' ? !who : op === 'grant' ? who && note : op === 'revoke' && who && !note);
  if (!url || !ok) { console.error('uso: node src/app/operator.ts list | grant <id ou apelido> "<motivo>" | revoke <id ou apelido>'); process.exit(2); }
  const db = connect(url);
  try {
    if (op === 'list') for (const r of (await db.query('SELECT o.user_id, u.handle, o.note, o.granted_at FROM permissions.operator o JOIN identity.app_user u ON u.id = o.user_id ORDER BY o.granted_at')).rows) console.log(`${r.user_id} ${r.handle}, desde ${r.granted_at.toISOString().slice(0, 10)}: ${r.note}`);
    else console.log(`conta ${await setOperator(db, who!, op === 'grant' ? note! : null)}: ${op === 'grant' ? 'agora é operador' : 'deixou de ser operador'}`);
  } catch (e) { console.error((e as Error).message); process.exitCode = 1; } finally { await db.end(); }
}
