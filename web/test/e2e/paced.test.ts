import test from 'node:test';
import assert from 'node:assert/strict';
import { stepUniverse } from '../../../backend/src/app/world/pacer.ts';
import { inTx } from '../../../backend/src/platform/db.ts';
import { LiveMatches } from '../../../backend/src/modules/matches/contract.ts';
import { setPace } from '../../../backend/src/modules/world/contract.ts';
import { audit, visible, world } from './stack.ts';

/** O jogo do calendário do clube, com hora marcada pelo servidor, jogado pelo motor C++ e visto do aviso à súmula. */
test('mundo com ritmo: prazo da escalação, hora do jogo, partida ao vivo e resultado oficial', { timeout: 150_000 }, async (t) => {
  const real = process.env['WFE_MATCH_RUNNER'];
  assert.ok(real, 'compile o motor: scripts/check.sh interface');
  let live!: LiveMatches;
  const s = await world(t, '2027-01-12', undefined, (db) => (live = new LiveMatches(db)));
  t.after(() => live.stop());
  const club = s.u.clubIds[0]!, u = s.u.universeId;
  // Dois minutos de jogo em vez de noventa: o que se testa é o caminho, não a duração.
  await inTx(s.db, async (tx) => { await tx.query('SET LOCAL session_replication_role = replica'); await tx.query('UPDATE competitions.rule_set SET half_seconds = 60'); });
  const day = await s.one(`SELECT min(world_day)::text v FROM calendar.fixture f JOIN clubs.team t ON t.id IN (f.home_team_id, f.away_team_id) WHERE t.club_id = $1 AND t.category = 'men_first' AND world_day >= '2027-01-12'`, [club]);
  const { advanceDay } = await import('../../../backend/src/app/world/clock.ts');
  for (let d = '2027-01-12'; d < day; d = (await advanceDay(s.db, u)).day);
  await s.db.query(`UPDATE clubs.club SET control = 'human' WHERE id = $1`, [club]);
  await s.db.query('DELETE FROM permissions.club_role');
  await s.db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'coach')`, [s.s.users[0], club]);

  await inTx(s.db, (tx) => setPace(tx, u, { daySeconds: 1200, lineupSeconds: 300, kickoffSeconds: [315], speed: 8 }));
  const page = await s.signedIn('coach0');
  await page.goto(`${s.origin}/club/${club}`);
  await visible(page, 'Relógio do mundo');
  await visible(page, /Cada dia do mundo dura 20 minutos/);
  const looks = await audit(page, 'relógio');
  await page.goto(s.origin);
  await visible(page, /Dá para mudar o time até .* \(em [45] minutos\)/);
  await page.goto(`${s.origin}/club/${club}`);
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Escalação' }).click();
  await visible(page, /se for salva até .* \(em [45] minutos\)/);

  // As escalações fecham; faltam quinze segundos para o apito.
  await s.db.query(`UPDATE world.pace SET day_starts_at = clock_timestamp() - interval '300 s' WHERE universe_id = $1`, [u]);
  process.env['WFE_MATCH_RUNNER'] = real;
  assert.equal(await stepUniverse(s.db, u), 'opened');
  live.start(20);
  const match = await s.one('SELECT match_id v FROM matches.kickoff WHERE match_id <> $1', [s.s.match]);
  await page.goto(`${s.origin}/match/${match}`);
  await visible(page, /Começa às .*, em (\d+ segundos?|1 minuto)/);
  await visible(page, /Principal masculino, Marcado/);
  assert.equal(await page.locator('.big').textContent(), 'Sem placar', 'antes do apito não há placar');
  assert.equal(await page.getByRole('button', { name: 'Mudar formação' }).count(), 0, 'nem ordens');
  looks.push(...await audit(page, 'antes do apito'));
  await page.goto(`${s.origin}/club/${club}/fixtures`);
  await page.locator(`.games a.score[href="/match/${match}"]`).getByText(/^às \d/).waitFor();

  // Sozinha, sem recarregar, a tela passa do horário marcado ao jogo.
  await page.getByRole('link', { name: 'Ir para a partida' }).click();
  await page.locator('.clock').getByText(/ao vivo/).waitFor({ timeout: 30_000 });
  await visible(page, 'O tempo da partida corre 8 vezes mais rápido que o relógio.');
  await visible(page, /^Ordens/);
  looks.push(...await audit(page, 'ao vivo'));
  await page.getByText(/Encerrado/).waitFor({ timeout: 60_000 });
  const m = (await s.db.query<{ status: string; h: number; a: number }>('SELECT status, home_score h, away_score a FROM matches.match WHERE id = $1', [match])).rows[0]!;
  assert.equal(m.status, 'completed');
  await visible(page, `${m.h}–${m.a}`);
  assert.deepEqual([looks, s.problems], [[], []]);
});
