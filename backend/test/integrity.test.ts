import test from 'node:test';
import assert from 'node:assert/strict';
import { completeMatch } from '../src/modules/matches/contract.ts';
import { freshDb, seed } from './support.ts';

const fails = (p: Promise<unknown>, re: RegExp) => assert.rejects(p, re);
const id = async (q: Promise<{ rows: { id: string }[] }>) => (await q).rows[0]!.id;

test('competição só recebe equipes da própria categoria; amistoso é livre', async (t) => {
  const db = await freshDb(t);
  const s = await seed(db);
  const comp = await id(db.query(`INSERT INTO competitions.competition (universe_id, name, category) VALUES ($1,'Copa sub-20','men_u20') RETURNING id`, [s.universe]));
  const rules = await id(db.query(`INSERT INTO competitions.rule_set (name, version, half_seconds, max_substitutions, pitch_length_m, pitch_width_m) VALUES ('sub-20',1,2700,5,105,68) RETURNING id`));
  const edition = await id(db.query(`INSERT INTO competitions.edition (universe_id, competition_id, category, season, rule_set_id) VALUES ($1,$2,'men_u20','2027',$3) RETURNING id`, [s.universe, comp, rules]));
  await fails(db.query(`INSERT INTO competitions.edition (universe_id, competition_id, category, season, rule_set_id) VALUES ($1,$2,'men_first','2028',$3)`, [s.universe, comp, rules]), /foreign key/);
  const team = (club: string, cat: string) => id(db.query('SELECT id FROM clubs.team WHERE club_id = $1 AND category = $2', [club, cat]));
  const [a, b, pro] = [await team(s.clubs[0]!, 'men_u20'), await team(s.clubs[1]!, 'men_u20'), await team(s.clubs[1]!, 'men_first')];
  const enter = (team: string, n: number) => db.query('INSERT INTO competitions.entry (edition_id, universe_id, category, team_id, seed) VALUES ($1,$2,$3,$4,$5)', [edition, s.universe, 'men_u20', team, n]);
  await enter(a, 1);
  await fails(enter(pro, 2), /foreign key/);
  let slot = 0;
  const play = (home: string, away: string, e: string | null, cat: string | null, day = '2027-02-01') => db.query(
    `INSERT INTO calendar.fixture (universe_id, edition_id, category, phase, round, slot, attempt, home_team_id, away_team_id, world_day) VALUES ($1,$2,$3,$4,$5,$9,$5,$6,$7,$8)`,
    [s.universe, e, cat, e && 'league', e && 1, home, away, day, e && ++slot]);
  await fails(play(a, b, edition, 'men_u20'), /away_entered/);
  await enter(b, 2);
  await play(a, b, edition, 'men_u20');
  await fails(play(a, pro, edition, 'men_u20'), /foreign key/);
  await fails(play(a, pro, edition, 'men_first'), /foreign key/);
  await fails(play(a, b, edition, null), /category_iff_edition/);
  await play(a, pro, null, null, '2027-02-02');
});

test('confederação e elenco não cruzam universos', async (t) => {
  const db = await freshDb(t);
  const s = await seed(db);
  const other = await id(db.query(`INSERT INTO world.universe (name, kind, current_day) VALUES ('Outro','custom','2027-01-01') RETURNING id`));
  const conf = await id(db.query(`INSERT INTO world.confederation (universe_id, name) VALUES ($1,'C') RETURNING id`, [other]));
  await fails(db.query('UPDATE world.country SET confederation_id = $1', [conf]), /foreign key/);
  await fails(db.query(`INSERT INTO academy.squad_member (universe_id, team_id, player_id, period) VALUES ($1,$2,$3,'[2027-01-01,)')`, [other, s.teams[0], s.squads[0]![0]]), /foreign key/);
  await db.query(`INSERT INTO academy.squad_member (universe_id, team_id, player_id, period) VALUES ($1,$2,$3,'[2027-01-01,)')`, [s.universe, s.teams[0], s.squads[0]![0]]);
});

test('escalação recusa idade, gênero e universo errados', async (t) => {
  const db = await freshDb(t);
  const s = await seed(db, 'men_u17');
  const other = await id(db.query(`INSERT INTO world.universe (name, kind, current_day) VALUES ('Outro','custom','2027-01-01') RETURNING id`));
  const away = await id(db.query(`INSERT INTO world.country (universe_id, code, name) VALUES ($1,'X','X') RETURNING id`, [other]));
  let slot = 20;
  const pick = async (birth: string, gender = 'men', universe = s.universe, country = s.country) => {
    const p = await id(db.query(`INSERT INTO players.player (universe_id, country_id, full_name, birth_date, gender, preferred_foot, height_cm) VALUES ($1,$2,'P',$3,$4,'left',170) RETURNING id`, [universe, country, birth, gender]));
    return db.query('INSERT INTO matches.lineup VALUES ($1,0,$2,$3,8,4,0.5)', [s.match, slot++, p]);
  };
  await pick('2010-01-01'); // completa 17 em 2027
  await fails(pick('2009-12-31'), /age limit/);
  await fails(pick('2010-06-01', 'women'), /not eligible/);
  await fails(pick('2010-06-01', 'men', other, away), /another universe/);
});

test('partida: configuração fixa desde o início e tudo travado depois do fim', async (t) => {
  const db = await freshDb(t);
  const s = await seed(db);
  await fails(db.query('UPDATE matches.match SET seed = 1'), /immutable/);
  await completeMatch(db, s.match);
  for (const sql of [
    `UPDATE matches.match SET final_hash = '0'`, `UPDATE matches.match SET status = 'void'`, 'DELETE FROM matches.match',
    `INSERT INTO matches.command (match_id, side, seq, user_id, client_key, received_tick, type, a) VALUES (${s.match},0,99,${s.users[0]},gen_random_uuid(),1,1,1)`,
    `INSERT INTO matches.match_event (match_id, ordinal, tick, type) VALUES (${s.match},999,1,'goal')`,
  ]) await fails(db.query(sql), /closed/);
  for (const table of ['matches.match', 'matches.command', 'finance.entry', 'finance.transaction', 'platform.event', 'platform.audit'])
    await fails(db.query(`TRUNCATE ${table} CASCADE`), /append-only/);
});
