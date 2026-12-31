// Uso: LAB_SEED=7 node --test bench/loan-report-lab.ts (com /tmp/env.sh: motor real). Empresta até seis do sub-20 e imprime o boletim.
import test from 'node:test';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { clubContracts } from '../src/app/contracts.ts';
import { clubLoans, lend, loanOptions } from '../src/app/loans.ts';
import { postTransaction } from '../src/modules/finance/contract.ts';
import { inTx } from '../src/platform/db.ts';
import { start } from '../test/api-support.ts';
import { runTo } from '../test/world-support.ts';

const SEED = Number(process.env['LAB_SEED'] ?? 7);
test('boletim do emprestado', async (t) => {
  const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 6, squads: { men_first: 24, men_u20: 24, men_u17: 20 } }, SEED);
  const mine = (await db.query('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id LIMIT 1', [u])).rows[0].id, token = await x.login('dono'), me = (await x.call('GET', '/v1/me', { token })).body['id'];
  await x.call('POST', `/v1/clubs/${mine}/claim`, { token });
  await inTx(db, (tx) => postTransaction(tx, { clubId: mine, worldDay: '2027-01-10', description: 'a', idempotencyKey: 'a', entries: [{ account: 'cash', cents: 50_000_000_000n }, { account: 'equity', cents: -50_000_000_000n }] }));
  let lent = 0;
  for (const c of (await clubContracts(db, me, mine)).contracts.filter((c) => c.category === 'men_u20' && c.player.age >= 18 && !c.injured)) {
    if (lent === 6) break;
    const o = (await loanOptions(db, me, mine, c.player.id)).clubs.at(-1);
    if (!o) continue;
    await lend(db, me, mine, c.player.id, { contractId: c.contractId, hostClubId: o.club.id, subsidyCents: o.subsidyCents });
    lent++;
  }
  for (const day of ['2027-03-31', '2027-07-20']) {
    await runTo(db, u, day);
    console.log('== ' + day);
    for (const l of (await clubLoans(db, me, mine)).loans) {
      console.log(l.player.name, l.player.age, l.role, l.warning ?? 'sem aviso', JSON.stringify(l.recall));
      for (const m of l.months) console.log('   ', m.month, 'jogos', m.games, 'atuou', m.matches, 'titular', m.starts, 'min', m.minutes, 'nota', m.rating, 'nivel', m.level, 'mudou', m.growth);
    }
  }
});
