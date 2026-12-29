// Processo que grava sem parar e só anuncia o que o banco confirmou. O teste o mata no meio.
import { connect, inTx } from '../src/platform/db.ts';
import { completeMatch } from '../src/modules/matches/contract.ts';
import { postTransaction } from '../src/modules/finance/contract.ts';

const [club, prefix, ...matches] = process.argv.slice(2) as [string, string, ...string[]];
const db = connect(process.env['WFE_DATABASE_URL']!);
const say = (s: string) => process.stdout.write(s + '\n');
const lanes = Array.from({ length: 6 }, async (_, lane) => {
  for (let i = 0; ; i++) {
    const key = `${prefix}-${lane}-${i}`;
    say(`try ${key}`);
    await inTx(db, (tx) => postTransaction(tx, { clubId: club, worldDay: '2027-01-10', description: 'x', idempotencyKey: key, entries: [{ account: 'cash', cents: 3n }, { account: 'tickets', cents: -3n }] }));
    say(`ok ${key}`);
  }
});
const play = (async () => { for (const m of matches) { await completeMatch(db, m); say(`match ${m}`); } })();
await Promise.all([...lanes, play]).catch(() => process.exit(3));
