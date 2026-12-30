import type { TestContext } from 'node:test';
import { randomBytes } from 'node:crypto';
import { connect, migrate, type Db } from '../src/platform/db.ts';
import { RULES } from './rules.ts';

const admin = process.env['WFE_TEST_DATABASE_URL'];
if (!admin) throw new Error('WFE_TEST_DATABASE_URL is not set; run scripts/check.sh');

/** Banco novo por teste, removido ao final. */
export async function freshDb(t: TestContext): Promise<Db> {
  const name = `wfe_${randomBytes(6).toString('hex')}`;
  const root = connect(admin!);
  await root.query(`CREATE DATABASE ${name}`);
  const url = new URL(admin!);
  url.pathname = `/${name}`;
  const db = connect(url.href);
  t.after(async () => {
    await db.end();
    await root.query(`DROP DATABASE ${name} WITH (FORCE)`);
    await root.end();
  });
  await migrate(db);
  return db;
}

const one = async (db: Db, sql: string, args: unknown[] = []): Promise<string> => (await db.query<{ id: string }>(sql, args)).rows[0]!.id;

/** Dois clubes fictícios, com profissional, sub-20 e sub-17, e uma partida ao vivo da categoria pedida. */
export async function seed(db: Db, category = 'men_first', rules = { half: 60, l: 105, w: 68 }) {
  const u = await one(db, `INSERT INTO world.universe (name, kind, current_day) VALUES ('Teste','official','2027-01-10') RETURNING id`);
  const br = await one(db, `INSERT INTO world.country (universe_id, code, name) VALUES ($1,'AUR','Aurora') RETURNING id`, [u]);
  const birth = `${category === 'men_u17' ? 2010 : 2008}-05-01`; // sub-17 em 2027: nascidos de 2010 em diante
  const clubs: string[] = [], users: string[] = [], teams: string[] = [];
  const squads: string[][] = [];
  for (const [i, n] of ['Atlético Farol', 'Porto Bravo'].entries()) {
    const c = await one(db, `INSERT INTO clubs.club (universe_id, country_id, name, short_name, control, content_origin) VALUES ($1,$2,$3,$4,$5,'procedural') RETURNING id`, [u, br, n, `T${i}`, i ? 'ai' : 'human']);
    const user = await one(db, `INSERT INTO identity.app_user (handle) VALUES ($1) RETURNING id`, [`coach${i}`]);
    await db.query(`INSERT INTO permissions.club_role VALUES ($1,$2,'coach')`, [user, c]);
    for (const cat of ['men_first', 'men_u20', 'men_u17']) {
      const id = await one(db, `INSERT INTO clubs.team (universe_id, club_id, category) VALUES ($1,$2,$3) RETURNING id`, [u, c, cat]);
      if (cat === category) teams.push(id);
    }
    for (const [code, kind] of [['cash', 'asset'], ['tickets', 'revenue']]) await db.query('INSERT INTO finance.account (club_id, code, kind) VALUES ($1,$2,$3)', [c, code, kind]);
    const squad: string[] = [];
    for (let k = 0; k < 16; k++) squad.push(await one(db, `INSERT INTO players.player (universe_id, country_id, full_name, birth_date, gender, preferred_foot, height_cm) VALUES ($1,$2,$3,$4,'men','right',178) RETURNING id`, [u, br, `Jogador ${i}-${k}`, birth]));
    clubs.push(c); users.push(user); squads.push(squad);
  }
  const fixture = await one(db, `INSERT INTO calendar.fixture (universe_id, home_team_id, away_team_id, world_day) VALUES ($1,$2,$3,'2027-01-10') RETURNING id`, [u, teams[0], teams[1]]);
  const match = await one(db, `INSERT INTO matches.match (fixture_id, engine_rules_version, seed, half_seconds, max_substitutions, pitch_length_m, pitch_width_m, surface) VALUES ($1,${RULES},42,$2,5,$3,$4,'dry_grass') RETURNING id`, [fixture, rules.half, rules.l, rules.w]);
  for (const s of [0, 1]) for (const [k, p] of squads[s]!.entries())
    await db.query('INSERT INTO matches.lineup VALUES ($1,$2,$3,$4,$5,$6,$7)', [match, s, k, p, 7.1 + k * 0.13, 3.7 + k * 0.07, 0.6]);
  return { universe: u, country: br, clubs, users, squads, teams, fixture, match };
}

/** O relógio do mundo só anda um dia por vez: caminha até o dia pedido, sem processar nada. */
export async function walkTo(db: Db, universeId: string, day: string): Promise<void> {
  await db.query(`DO $$ BEGIN WHILE (SELECT current_day FROM world.universe WHERE id = ${BigInt(universeId)}) < '${day}'::date LOOP
    UPDATE world.universe SET current_day = current_day + 1 WHERE id = ${BigInt(universeId)}; END LOOP; END $$`);
}
