// Uso: LAB_SEED=7 node --test bench/loan-growth-lab.ts. Mundo padrão de um país, calendário cheio, dois mundos iguais: num o clube empresta até dez do sub-20, no outro ninguém sai.
// Compara os MESMOS atletas em 30/06 e 30/11: minutos e quanto o nível subiu. O motor é o de teste: mede minutos e evolução, não futebol.
import test from 'node:test';
import { defaultUniverse } from '../src/app/universe/generate.ts';
import { foundUniverse } from '../src/app/world/found.ts';
import { clubContracts } from '../src/app/contracts.ts';
import { lend, loanOptions } from '../src/app/loans.ts';
import { rating } from '../src/modules/academy/contract.ts';
import { postTransaction } from '../src/modules/finance/contract.ts';
import { inTx } from '../src/platform/db.ts';
import { start } from '../test/api-support.ts';
import { fakeEngine, runTo } from '../test/world-support.ts';

const SEED = Number(process.env['LAB_SEED'] ?? 7);
test('mundo padrão: emprestado contra quem ficou no sub-20', async (t) => {
  fakeEngine(t);
  const live = async (lending: boolean) => {
    const x = await start(t), { db } = x, { universeId: u } = await foundUniverse(db, { ...defaultUniverse, countries: 1, confederations: 1 }, SEED);
    const mine = (await db.query('SELECT id FROM clubs.club WHERE universe_id = $1 ORDER BY reputation DESC, id LIMIT 1', [u])).rows[0].id, token = await x.login('dono'), me = (await x.call('GET', '/v1/me', { token })).body['id'];
    await x.call('POST', `/v1/clubs/${mine}/claim`, { token });
    await inTx(db, (tx) => postTransaction(tx, { clubId: mine, worldDay: '2027-01-10', description: 'a', idempotencyKey: 'a', entries: [{ account: 'cash', cents: 50_000_000_000n }, { account: 'equity', cents: -50_000_000_000n }] }));
    const chosen: { name: string; role: string }[] = [];
    for (const c of (await clubContracts(db, me, mine)).contracts.filter((c) => c.category === 'men_u20' && c.player.age >= 18 && !c.injured)) {
      if (chosen.length === 10) break;
      const o = (await loanOptions(db, me, mine, c.player.id)).clubs[0];
      if (!o) continue;
      if (lending) await lend(db, me, mine, c.player.id, { contractId: c.contractId, hostClubId: o.club.id, subsidyCents: o.subsidyCents });
      chosen.push({ name: c.player.name, role: o.role });
    }
    const at: Record<string, Map<string, { minutes: number; growth: number }>> = {};
    for (const day of ['2027-06-30', '2027-11-30']) {
      await runTo(db, u, day);
      at[day] = new Map();
      for (const { name, role } of chosen) {
        const p = (await db.query('SELECT id, position FROM players.player WHERE universe_id = $1 AND full_name = $2', [u, name])).rows[0];
        const h = (await db.query('SELECT * FROM players.attribute_history WHERE player_id = $1 ORDER BY effective_on', [p.id])).rows, r = (v: any) => rating(v, p.position === 'GK');
        at[day]!.set(`${name} (${role})`, { minutes: (await db.query('SELECT coalesce(sum(minutes),0)::int n FROM academy.match_minutes WHERE player_id = $1', [p.id])).rows[0].n, growth: r(h.at(-1)) - r(h[0]) });
      }
    }
    return at;
  };
  const away = await live(true), home = await live(false);
  for (const day of ['2027-06-30', '2027-11-30']) for (const [name, a] of away[day]!) console.log('ROW', SEED, day, name, a.minutes, a.growth.toFixed(2), home[day]!.get(name)!.minutes, home[day]!.get(name)!.growth.toFixed(2));
});
