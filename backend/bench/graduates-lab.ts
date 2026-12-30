// Uso: WFE_TEST_DATABASE_URL=... node bench/graduates-lab.ts [semente] [viradas]. O que acontece com quem deixa o sub-20 pela idade (21 no ano novo): fica, muda de clube,
// segue sem clube ou para; e quantos dos que ficaram sem clube acham um nos dois anos seguintes. Evolução e nova geração reais, sem partidas nem mercado.
import { smallUniverse } from '../src/app/universe/generate.ts';
import { freshDb } from '../test/support.ts';
import { liveYear, world } from '../test/season-support.ts';

const seed = Number(process.argv[2] ?? 1), years = Number(process.argv[3] ?? 8), ends: (() => unknown)[] = [];
const db = await freshDb({ after: (f: () => unknown) => ends.push(f) } as never), w = await world(db, { ...smallUniverse, countries: 2 }, seed);
for (let y = 2027; y < 2027 + years; y++) await liveYear(db, w.universeId, y);
const total = { formados: 0, ficam: 0, mudam: 0, param: 0, semClube: 0, voltam: 0, levelStay: 0, levelMove: 0, levelStop: 0, levelWait: 0 };
for (let y = 2029; y < 2027 + years - 1; y++) {
  const { rows } = await db.query(
    `WITH who AS (
       SELECT p.id, p.position, p.retired_on, t.club_id club FROM players.player p JOIN academy.squad_member m ON m.player_id = p.id AND m.period @> make_date($2, 12, 31) JOIN clubs.team t ON t.id = m.team_id AND t.category = 'men_u20'
       WHERE p.universe_id = $1 AND extract(year FROM p.birth_date) = $2 - 20)
     SELECT w.club, (SELECT t.club_id FROM academy.squad_member m JOIN clubs.team t ON t.id = m.team_id WHERE m.player_id = w.id AND m.period @> make_date($2 + 1, 1, 2)) now, w.retired_on IS NOT NULL AND w.retired_on <= make_date($2 + 1, 1, 2) stopped,
       EXISTS (SELECT 1 FROM academy.squad_member m WHERE m.player_id = w.id AND lower(m.period) > make_date($2 + 1, 1, 2) AND lower(m.period) <= make_date($2 + 3, 1, 2)) back,
       (SELECT (h.pace + h.acceleration + h.stamina + h.strength + h.passing + h.dribbling + h.finishing + h.tackling + h.positioning + h.composure)::float / 10 FROM players.attribute_history h WHERE h.player_id = w.id AND h.effective_on <= make_date($2, 12, 31) ORDER BY h.effective_on DESC LIMIT 1) level
     FROM who w WHERE w.position <> 'GK'`, [w.universeId, y]);
  for (const r of rows) {
    total.formados++;
    if (r.now === r.club) { total.ficam++; total.levelStay += r.level; } else if (r.now) { total.mudam++; total.levelMove += r.level; }
    else if (r.stopped) { total.param++; total.levelStop += r.level; } else { total.semClube++; total.levelWait += r.level; if (r.back) total.voltam++; }
  }
}
const part = (n: number) => `${(100 * n / total.formados).toFixed(0)}%`, avg = (s: number, n: number) => (s / Math.max(1, n)).toFixed(1);
console.log('semente', seed, total.formados, 'formados | ficam', part(total.ficam), avg(total.levelStay, total.ficam), '| mudam', part(total.mudam), avg(total.levelMove, total.mudam), '| param', part(total.param), avg(total.levelStop, total.param), '| sem clube', part(total.semClube), avg(total.levelWait, total.semClube), '| destes voltam em dois anos', `${(100 * total.voltam / Math.max(1, total.semClube)).toFixed(0)}%`);
for (const f of ends.reverse()) await f();
process.exit(0);
