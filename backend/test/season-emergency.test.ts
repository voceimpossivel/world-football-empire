import test from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES, POSITIONS, PROFILES, smallUniverse, squadPositions, type Category } from '../src/app/universe/generate.ts';
import { MAX_AGE, planSeason, rngOf, SQUAD, type Athlete, type Club, type SeasonPlan, type World } from '../src/app/world/season-plan.ts';
import { freshDb } from './support.ts';
import { liveYear, world } from './season-support.ts';

const NAMES = { given: Array.from({ length: 60 }, (_, i) => `Nome${'abcdefghij'[i % 10]}${'klmnop'[Math.floor(i / 10)]}`), family: Array.from({ length: 200 }, (_, i) => `Sobre${'abcdefghij'[i % 10]}${'klmnopqrstuvwxyzabcd'[Math.floor(i / 10)]}`) };
/** Um mundo sorteado e desfalcado: elencos de zero ao máximo, com goleiros raros, idades na borda e contratos acabando. */
function starved(seed: number): World {
  const r = rngOf(String(seed), 'faminto', ''), clubs: Club[] = [], athletes: Athlete[] = [];
  for (let c = 0; c < 6; c++) {
    const club: Club = {
      id: String(c), name: `Clube ${c}`, control: r.chance(.3) ? 'human' : 'ai', reputation: r.int(12, 95), profile: r.pick(PROFILES), country: String(c % 2), confederation: '1',
      categories: new Set(CATEGORIES), budget: { men_first: r.int(1, 9) * 1e8, men_u20: 1e7, men_u17: 3e6 },
    };
    clubs.push(club);
    for (const category of CATEGORIES) {
      const size = r.int(0, SQUAD[category].max), keepers = r.pick([0, 0, 1, 2, 3, size]);
      for (let i = 0; i < size; i++) {
        const age = category === 'men_first' ? r.int(17, 42) : MAX_AGE[category] + 1 - r.int(0, 3);
        athletes.push({
          id: `${c}${category}${i}`, key: `${c}|${category}|${i}`, age, position: i < keepers ? 'GK' : r.pick(POSITIONS.slice(1)), country: club.country, confederation: '1', level: r.int(20, 80), drop: 0,
          potential: null, club, category, until: r.chance(.5) ? '2030-01-01' : null, wage: 1e6, idle: false,
        });
      }
    }
  }
  return { seed: String(seed), nextYear: 2028, clubs, athletes, names: new Map([['0', NAMES], ['1', NAMES]]), usedNames: new Set() };
}
function problems(w: World, plan: SeasonPlan): string[] {
  return w.clubs.flatMap((club) => CATEGORIES.flatMap((c: Category) => {
    const old = plan.outcomes.filter((o) => o.club === club && o.category === c).map((o) => o.athlete), born = plan.newborns.filter((n) => n.club === club && n.draft.category === c).map((n) => n.draft);
    const all = [...old, ...born], { min, max, keepers } = SQUAD[c], gk = all.filter((p) => p.position === 'GK').length;
    return all.length < min || all.length > max || gk < keepers || all.some((p) => p.age > MAX_AGE[c]) ? [`${club.name} ${c}: ${all.length} atletas, ${gk} goleiros`] : [];
  }));
}

test('a virada sempre deixa toda equipe em condição de jogar, por mais que falte gente', () => {
  let rescued = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const w = starved(seed), plan = planSeason(w);
    assert.deepEqual(problems(w, plan), [], `semente ${seed}`);
    if (plan.newborns.some((n) => n.draft.category !== 'men_u17')) rescued++;
  }
  assert.ok(rescued > 50, `${rescued} mundos precisaram criar gente fora do sub-17`);
  const again = (): string => JSON.stringify(planSeason(starved(3)).newborns.map((n) => [n.draft, n.deal, n.growthSeed]));
  assert.equal(again(), again());
});

test('salário novo compensa os contratos em vigor: a folha chega à pretendida sem esperar anos', () => {
  const usual = 1e7;
  /** Metade do elenco segue com contrato, a kept vezes o usual; a outra metade renova. Devolve o salário médio das renovações e a folha final, em relação ao usual. */
  const renew = (kept: number, control: 'human' | 'ai'): [number, number] => {
    const club: Club = { id: '1', name: 'Clube', control, reputation: 50, profile: 'developer', country: '0', confederation: '1', categories: new Set(['men_first'] as const), budget: { men_first: 24 * usual, men_u20: 0, men_u17: 0 } };
    const athletes = squadPositions(24, 'men_first').map((position, i): Athlete => ({
      id: String(i), key: `a${i}`, age: 25, position, country: '0', confederation: '1', level: 60, drop: 0, potential: null, club, category: 'men_first', until: i % 2 ? '2030-01-01' : null, wage: usual * kept, idle: false,
    }));
    const { outcomes } = planSeason({ seed: '1', nextYear: 2028, clubs: [club], athletes, names: new Map([['0', NAMES]]), usedNames: new Set() });
    const deals = outcomes.flatMap((o) => (o.club && o.deal ? [o.deal.wage] : [])), all = outcomes.filter((o) => o.club).reduce((n, o) => n + (o.deal?.wage ?? o.athlete.wage), 0);
    return [deals.reduce((a, b) => a + b, 0) / deals.length / usual, all / (24 * usual)];
  };
  const near = (v: number, w: number): void => assert.ok(Math.abs(v - w) < .06, `${v} longe de ${w}`);
  const [up, total] = renew(.8, 'ai');
  near(up, 1.2); near(total, 1);
  near(renew(1.2, 'ai')[0], .8);
  near(renew(.2, 'ai')[0], 1.35); // o limite
  near(renew(.8, 'human')[0], 1); // por uma pessoa, o de sempre
});

test('livre de bom nível vai para clube do seu tamanho, e só aceita um bem menor depois de um ano parado', () => {
  const side = (id: string, reputation: number, level: number, wage: number): [Club, Athlete[]] => {
    const club: Club = { id, name: `Clube ${id}`, control: 'ai', reputation, profile: 'developer', country: '0', confederation: '1', categories: new Set(['men_first'] as const), budget: { men_first: 26 * wage, men_u20: 0, men_u17: 0 } };
    return [club, squadPositions(23, 'men_first').map((position, i): Athlete => ({
      id: `${id}-${i}`, key: `${id}|${i}`, age: 25, position, country: '0', confederation: '1', level, drop: 0, potential: null, club, category: 'men_first', until: '2030-01-01', wage: wage * .4, idle: false, // sobra folha: é a vontade do atleta que decide
    }))];
  };
  /** O melhor atacante do clube grande fica sem contrato e fora dos planos (elenco cheio); mid diz se há no mundo um clube do meio com vaga. */
  const destiny = (mid: boolean, idle: boolean): string | null => {
    const [small, weak] = side('pequeno', 25, 40, 2e6), [middle, medium] = side('medio', 60, 62, 1e7);
    const star: Athlete = { id: 'livre', key: 'livre', age: 27, position: 'ST', country: '0', confederation: '1', level: 63, drop: 0, potential: null, club: null, category: null, until: null, wage: 1.2e7, idle };
    const lacking = (l: Athlete[]): Athlete[] => l.filter((x) => x.position !== 'ST');
    const plan = planSeason({ seed: '1', nextYear: 2028, clubs: mid ? [small, middle] : [small], athletes: [...lacking(weak), ...(mid ? lacking(medium) : []), star], names: new Map([['0', NAMES]]), usedNames: new Set() });
    return plan.outcomes.find((o) => o.athlete.id === star.id)!.club?.id ?? null;
  };
  assert.equal(destiny(true, false), 'medio');
  assert.equal(destiny(false, false), null);
  assert.equal(destiny(false, true), 'pequeno');
});

test('craque acima do nível de todos os clubes não fica sem time: vai para um do porte do que deixou', () => {
  const club = (id: string, reputation: number): Club => ({ id, name: `Clube ${id}`, control: 'ai', reputation, profile: 'developer', country: '0', confederation: '1', categories: new Set(['men_first'] as const), budget: { men_first: 24e7, men_u20: 0, men_u17: 0 } });
  const squad = (c: Club, n: number): Athlete[] => squadPositions(24, 'men_first').slice(0, n).map((position, i): Athlete => ({
    id: `${c.id}-${i}`, key: `${c.id}|${i}`, age: 25, position, country: '0', confederation: '1', level: 60, drop: 0, potential: null, club: c, category: 'men_first', until: '2030-01-01', wage: 5e6, idle: false,
  }));
  // Reputação 70 tem nível-alvo 65: um atleta de 80 fica muito acima de qualquer clube deste mundo.
  const from = club('deixado', 70), rival = club('rival', 68), tiny = club('minusculo', 20);
  from.control = 'human'; // quem o dispensou não o traz de volta
  const star: Athlete = { id: 'craque', key: 'craque', age: 28, position: 'ST', country: '0', confederation: '1', level: 80, drop: 0, potential: null, club: from, category: 'men_first', until: null, wage: 1e7, idle: false };
  const go = (clubs: Club[]): string | null => {
    const full = squad(from, 24), crowd = Array.from({ length: 4 }, (_, i): Athlete => ({ ...full[0]!, id: `extra${i}`, key: `extra${i}`, position: 'CB' }));
    const athletes = [...full, ...crowd, star, ...clubs.flatMap((c) => squad(c, 24).filter((x) => x.position !== 'ST'))];
    return planSeason({ seed: '1', nextYear: 2028, clubs: [from, ...clubs], athletes, names: new Map([['0', NAMES]]), usedNames: new Set() }).outcomes.find((o) => o.athlete.id === star.id)!.club?.id ?? null;
  };
  assert.equal(go([rival, tiny]), 'rival');
  assert.equal(go([tiny]), null);
});

test('no banco: sem goleiro no sub-20 nem no sub-17, a virada cria um na base em vez de parar', async (t) => {
  const db = await freshDb(t), { universeId } = await world(db, { ...smallUniverse, countries: 1, confederations: 1 }, 21);
  // Os goleiros da base viram atacantes: não sobra nenhum abaixo dos 21 anos no mundo.
  await db.query(`UPDATE players.player p SET position = 'ST', secondary_positions = '{}' FROM academy.squad_member s JOIN clubs.team t ON t.id = s.team_id WHERE s.player_id = p.id AND p.position = 'GK' AND t.category <> 'men_first'`);
  await liveYear(db, universeId, 2027);
  const { rows } = await db.query<{ category: string; n: number }>(`SELECT to_category category, count(*)::int n FROM contracts.season_decision WHERE kind = 'recruited' AND reason = 'minimum_squad' GROUP BY 1`);
  assert.deepEqual(rows.map((r) => r.category), ['men_u20']);
  assert.ok(rows[0]!.n >= 8, `${rows[0]!.n} goleiros criados`);
  await liveYear(db, universeId, 2028);
});

test('a idade pesa aos poucos: o bom veterano renova e insiste, e aos 43 todos pararam', () => {
  /** Um elenco inteiro da mesma idade e um pouco acima do clube, com todos os contratos acabando, em 40 sementes: que parte fica e que parte para. */
  const year = (age: number, idle = false): { stay: number; stop: number } => {
    let stay = 0, stop = 0, all = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const club: Club = { id: '1', name: 'Clube', control: 'ai', reputation: 50, profile: 'rebuilding', country: '0', confederation: '1', categories: new Set(['men_first'] as const), budget: { men_first: 24 * 1e7, men_u20: 0, men_u17: 0 } };
      const athletes = squadPositions(24, 'men_first').filter((p) => p !== 'GK').map((position, i): Athlete => ({
        id: String(i), key: `a${i}`, age, position, country: '0', confederation: '1', level: 62, drop: 0, potential: null, club: idle ? null : club, category: idle ? null : 'men_first', until: null, wage: 1e7, idle: false,
      }));
      const { outcomes } = planSeason({ seed: String(seed), nextYear: 2028, clubs: idle ? [] : [club], athletes, names: new Map([['0', NAMES]]), usedNames: new Set() });
      all += outcomes.length; stay += outcomes.filter((o) => o.club).length; stop += outcomes.filter((o) => o.retired).length;
    }
    return { stay: stay / all, stop: stop / all };
  };
  const [young, old] = [year(27), year(34)];
  assert.ok(old.stay > .75 * young.stay, `aos 34 ficam ${old.stay}, aos 27 ficam ${young.stay}`);
  const alone = [33, 35, 37, 39].map((age) => year(age, true).stop);
  assert.ok(alone[0]! < .35 && alone.every((p, i) => i === 0 || p > alone[i - 1]!), `sem clube, param ${alone}`);
  assert.equal(year(43).stop, 1);
});

test('quem deixa o sub-20 acha uma vaga de aposta se ainda interessa; senão, quase sempre para', () => {
  /** Clube com o elenco pretendido completo e um livre do país: em que parte de 60 sementes ele é contratado e em que parte para. */
  const destiny = (age: number, level: number): { signed: number; stop: number } => {
    let signed = 0, stop = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const club: Club = { id: '1', name: 'Clube', control: 'ai', reputation: 50, profile: 'rebuilding', country: '0', confederation: '1', categories: new Set(['men_first'] as const), budget: { men_first: 24 * 1e7, men_u20: 0, men_u17: 0 } };
      const squad = squadPositions(24, 'men_first').map((position, i): Athlete => ({
        id: String(i), key: `a${i}`, age: 25, position, country: '0', confederation: '1', level: 60, drop: 0, potential: null, club, category: 'men_first', until: '2030-01-01', wage: 5e6, idle: false,
      }));
      const loose: Athlete = { id: 'livre', key: 'livre', age, position: 'CM', country: '0', confederation: '1', level, drop: 0, potential: null, club: null, category: null, until: null, wage: 1e5, idle: false };
      const o = planSeason({ seed: String(seed), nextYear: 2028, clubs: [club], athletes: [...squad, loose], names: new Map([['0', NAMES]]), usedNames: new Set() }).outcomes.find((x) => x.athlete.id === 'livre')!;
      signed += o.club ? 1 : 0; stop += o.retired ? 1 : 0;
    }
    return { signed: signed / 60, stop: stop / 60 };
  };
  const near = destiny(21, 55), far = destiny(21, 42), older = destiny(25, 42);
  assert.ok(near.signed > .8, `perto do clube: ${near.signed}`);
  assert.ok(far.signed < .05, `longe do clube: ${far.signed}`);
  assert.ok(far.stop > .65 && older.stop < .5, `param ${far.stop} aos 21 e ${older.stop} aos 25`);
});
