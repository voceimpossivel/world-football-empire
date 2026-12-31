import test from 'node:test';
import assert from 'node:assert/strict';
import { foundUniverse } from '../src/app/world/found.ts';
import { academyCosts, closeMonth, economy, turnAcademies } from '../src/app/world/finance.ts';
import { inShortTx } from '../src/platform/db.ts';
import { freshDb } from './support.ts';
import { claimClub } from '../src/app/claims.ts';
import { academyOf, clubTryouts, holdTryout, openAcademy, shutAcademy, signCandidate } from '../src/app/academy.ts';
import { checkIntegrity } from '../src/app/integrity.ts';

test('clube só com o profissional não paga categorias de base', async (t) => {
  const db = await freshDb(t), u = await foundUniverse(db, 'real', 7, { name: 'Sem base' });
  // Fecha janeiro direto, sem jogar o mês: andar 24 dias no mundo real levava mais que o limite do teste no GitHub.
  const day = '2027-02-02';
  await inShortTx(db, (tx) => closeMonth(tx, u.universeId, '2027-01-31'));
  const { rows } = await db.query<{ youth: boolean; clubs: number; paying: number }>(
    `SELECT youth, count(*)::int clubs, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM finance.transaction f JOIN finance.entry e ON e.transaction_id = f.id JOIN finance.account a ON a.id = e.account_id
         WHERE a.club_id = k.id AND a.code = 'academy'))::int paying
     FROM (SELECT c.id, EXISTS (SELECT 1 FROM clubs.team y WHERE y.club_id = c.id AND y.category <> 'men_first') youth FROM clubs.club c WHERE c.universe_id = $1) k GROUP BY youth ORDER BY youth`, [u.universeId]);
  t.diagnostic(JSON.stringify(rows));
  assert.equal(rows[0]!.paying, 0);
  assert.equal(rows[1]!.paying, rows[1]!.clubs);
  await inShortTx(db, async (tx) => {
    const small = [...(await economy(tx, u.universeId, day, false)).clubs.values()].find((c) => !c.youth)!;
    assert.deepEqual(await academyCosts(tx, u.universeId, small.id, day), [0n, 0n, 0n, 0n, 0n]);
    await turnAcademies(tx, u.universeId, day); // quem não tem base não ganha campo de graça
  });
  // Quem assume um clube sem base recebe a oferta, e nada é cobrado enquanto não aceita.
  const trem = (await db.query<{ id: string }>(`SELECT id FROM clubs.club WHERE universe_id = $1 AND name = 'Trem'`, [u.universeId])).rows[0]!.id;
  const user = (await db.query<{ id: string }>(`INSERT INTO identity.app_user (handle) VALUES ('dono') RETURNING id`)).rows[0]!.id;
  await db.query(`UPDATE world.universe SET kind = 'official' WHERE id = $1`, [u.universeId]);
  await claimClub(db, user, trem);
  const before = await academyOf(db, user, trem);
  assert.ok(before.offer && !before.closable && before.teams.length === 1);
  t.diagnostic(JSON.stringify(before.offer));
  await assert.rejects(openAcademy(db, user, trem, { costCentsYear: '1' }), /version_conflict/);
  assert.equal((await openAcademy(db, user, trem, before.offer)).replayed, false);
  assert.equal((await openAcademy(db, user, trem, before.offer)).replayed, true);
  const squad = async () => (await db.query<{ n: number; age: number }>(
    `SELECT count(*)::int n, coalesce(max(2027 - extract(year FROM p.birth_date)), 0)::int age FROM academy.squad_member m JOIN clubs.team y ON y.id = m.team_id JOIN players.player p ON p.id = m.player_id
     WHERE y.club_id = $1 AND y.category = 'men_u20' AND m.period @> (SELECT w.current_day FROM world.universe w WHERE w.id = y.universe_id)`, [trem])).rows[0]!;
  const opened = await squad();
  assert.ok(opened.n === 18 && opened.age <= 19, JSON.stringify(opened));
  assert.ok((await academyOf(db, user, trem)).closable);
  // Sem campeonato até a temporada seguinte: os amistosos já estão marcados, com folga entre um e outro.
  const { friendlies, currentDay } = await academyOf(db, user, trem);
  assert.ok(friendlies.length >= 5 && friendlies.every((g) => g.day > currentDay && g.day <= '2027-11-30' && g.score === null), JSON.stringify(friendlies));
  assert.ok(friendlies.every((g, i) => !i || Date.parse(g.day) - Date.parse(friendlies[i - 1]!.day) > 2 * 86_400_000));
  t.diagnostic(JSON.stringify(friendlies));
  const offer = await clubTryouts(db, user, trem);
  assert.deepEqual(offer.reaches.map((r) => r.reach), ['local']);
  const held = await holdTryout(db, user, trem, { focus: 'any', costCents: offer.reaches[0]!.costCents });
  await signCandidate(db, user, trem, held.tryout.id, held.tryout.candidates[0]!.number);

  // Fechar para a despesa e solta os garotos; só reabre no ano seguinte.
  assert.equal((await shutAcademy(db, user, trem)).replayed, false);
  assert.equal((await squad()).n, 0);
  const closed = await academyOf(db, user, trem);
  assert.equal((await db.query(`SELECT 1 FROM calendar.fixture f JOIN clubs.team y ON y.id IN (f.home_team_id, f.away_team_id) WHERE y.club_id = $1 AND y.category = 'men_u20' AND f.edition_id IS NULL`, [trem])).rowCount, 0, 'desmarcados');
  assert.equal(closed.offer!.availableOn, '2028-01-01');
  await assert.rejects(openAcademy(db, user, trem, closed.offer!), /work_limit/);
  await inShortTx(db, async (tx) => assert.deepEqual(await academyCosts(tx, u.universeId, trem, day), [0n, 0n, 0n, 0n, 0n]));
  assert.deepEqual((await checkIntegrity(db, 0)).flatMap((c) => c.problems), []);
});
