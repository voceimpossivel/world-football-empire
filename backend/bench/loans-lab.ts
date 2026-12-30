// Uso: LAB_SEED=7 WFE_TEST_DATABASE_URL=... node bench/loans-lab.ts. Dois mundos iguais: num, o clube empresta do sub-20 quem alguém recebe; no outro, ninguém sai.
// Compara os MESMOS atletas em 30/11: minutos e quanto o nível subiu. O motor é o de teste: mede minutos e evolução, não futebol.
import test from 'node:test';
import { smallUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { clubContracts } from '../src/app/contracts.ts';
import { lend, loanOptions } from '../src/app/loans.ts';
import { rating } from '../src/modules/academy/contract.ts';
import { postTransaction } from '../src/modules/finance/contract.ts';
import { inTx } from '../src/platform/db.ts';
import { start } from '../test/api-support.ts';
import { fakeEngine, runTo } from '../test/world-support.ts';

const SEED = Number(process.env['LAB_SEED'] ?? 7);
test('empréstimo contra ficar', async (t) => {
  fakeEngine(t);
  const live = async (lending: boolean) => {
    const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: 6, squads: { men_first: 24, men_u20: 24, men_u17: 20 } }, SEED);
    const mine = (await db.query('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id LIMIT 1', [u])).rows[0].id, token = await x.login('dono'), me = (await x.call('GET', '/v1/me', { token })).body['id'];
    await x.call('POST', `/v1/clubs/${mine}/claim`, { token });
    await inTx(db, (tx) => postTransaction(tx, { clubId: mine, worldDay: '2027-01-10', description: 'a', idempotencyKey: 'a', entries: [{ account: 'cash', cents: 50_000_000_000n }, { account: 'equity', cents: -50_000_000_000n }] }));
    const chosen: string[] = [], roles: string[] = [];
    for (const c of (await clubContracts(db, me, mine)).contracts.filter((c) => c.category === 'men_u20' && c.player.age >= 17 && !c.injured)) {
      if (chosen.length === 5) break;
      const o = (await loanOptions(db, me, mine, c.player.id)).clubs[0];
      if (!o) continue;
      if (lending) await lend(db, me, mine, c.player.id, { contractId: c.contractId, hostClubId: o.club.id, subsidyCents: o.subsidyCents });
      chosen.push(c.player.name); roles.push(o.role);
    }
    await runTo(db, u, '2027-11-30');
    const out = new Map<string, { minutes: number; growth: number }>();
    for (const name of chosen) {
      const p = (await db.query('SELECT id, position FROM players.player WHERE universe_id = $1 AND full_name = $2', [u, name])).rows[0];
      const h = (await db.query('SELECT * FROM players.attribute_history WHERE player_id = $1 ORDER BY effective_on', [p.id])).rows, r = (v: any) => rating(v, p.position === 'GK');
      out.set(`${name} (${roles[chosen.indexOf(name)]})`, { minutes: (await db.query('SELECT coalesce(sum(minutes),0)::int n FROM academy.match_minutes WHERE player_id = $1', [p.id])).rows[0].n, growth: r(h.at(-1)) - r(h[0]) });
    }
    return { out, roles };
  };
  const [away, home] = await Promise.all([live(true), live(false)]);
  for (const [name, a] of away.out) { const h = home.out.get(name); console.log(name, JSON.stringify({ emprestado: a, ficou: h })); }
  const mean = (m: typeof away.out, k: 'minutes' | 'growth') => ([...m.values()].reduce((n, v) => n + v[k], 0) / m.size).toFixed(2);
  console.log('média', { papeis: away.roles.join(), emprestado: [mean(away.out, 'minutes'), mean(away.out, 'growth')], ficou: [mean(home.out, 'minutes'), mean(home.out, 'growth')] });
});
