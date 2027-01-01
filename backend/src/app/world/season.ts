import type { Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { publish } from '../../platform/events.ts';
import { ATTRIBUTES, type AttributeValues } from '../../modules/players/contract.ts';
import { createGrowthProfiles, intakeOf } from '../../modules/academy/contract.ts';
import { openNextSeason, scheduleEdition } from '../../modules/calendar/contract.ts';
import { createEdition } from '../../modules/competitions/contract.ts';
import { CATEGORIES, type Category, type Position, type Profile } from '../universe/generate.ts';
import { plain, type NamePool } from '../universe/names.ts';
import { insert, reserve } from '../universe/save.ts';
import { openNextConcacaf } from './concacaf.ts';
import { openNextContinental, openNextRecopa } from './continental.ts';
import { openNextCups, openNextDivisions } from './divisions.ts';
import { openCup, YOUTH } from './cup.ts';
import { autumnCountries } from './europe-season.ts';
import { payrollFactors } from './health.ts';
import { compareText, levelOf, MAX_AGE, planSeason, seedOf, SQUAD, type Athlete, type Club, type Decision, type Kind, type SeasonPlan, squadMax } from './season-plan.ts';

/** País e categoria sem edição nova, porque a anterior não terminou. */
export interface HeldCompetition { countryId: string; category: string; waitingSeason: string; openEditions: number }
export interface SeasonSummary {
  season: number; nextSeason: number;
  /** Atletas em atividade na temporada nova, com e sem clube. */
  players: number; freeAgents: number; retired: number; newPlayers: number;
  decisions: Record<Kind, number>; decidedForHumans: number;
  editions: number; held: HeldCompetition[];
}

/** Janela dos jogos da temporada nova. */
const WINDOW = { from: '02-01', to: '11-30', minRestDays: 3 };

/**
 * Vira a temporada: aposentadorias, contratos, subida de categoria, nova geração e competições do ano seguinte.
 * Chamar em 31/12, com o relógio ainda nesse dia, dentro da transação que o fecha. Tudo passa a valer em 1º de janeiro.
 * Repetir a mesma temporada não muda nada e devolve o mesmo resumo.
 */
export async function turnSeason(tx: Tx, universeId: string, day: string): Promise<SeasonSummary & { replayed: boolean }> {
  if (!/^\d{4}-12-31$/.test(day)) throw new AppError('invalid_request', ['day']);
  const season = Number(day.slice(0, 4)), next = `${season + 1}-01-01`;
  const universe = (await tx.query<{ seed: string | null; today: string }>('SELECT seed, current_day::text today FROM world.universe WHERE id = $1 FOR UPDATE', [universeId])).rows[0];
  if (!universe) throw new AppError('invalid_request', ['universeId']);
  const done = (await tx.query<{ summary: SeasonSummary }>('SELECT summary FROM world.season_turn WHERE universe_id = $1 AND season = $2', [universeId, season])).rows[0];
  if (done) return { ...done.summary, replayed: true };
  if (universe.today !== day) throw new Error(`universe ${universeId} is on ${universe.today}: season ${season} is not ending today`);
  if (universe.seed === null) throw new Error(`universe ${universeId} has no seed: its season cannot turn`);

  const { clubs, athletes, memberships, names, usedNames } = await load(tx, universeId, day, next);
  const plan = planSeason({ seed: universe.seed, nextYear: season + 1, clubs, athletes, names, usedNames });
  await store(tx, universeId, season, next, plan, memberships);
  await verify(tx, universeId, next);
  const { editions, held } = await openCompetitions(tx, universeId, universe.seed, day, season + 1);

  const decisions: Record<Kind, number> = { renewed: 0, not_renewed: 0, released: 0, promoted: 0, signed: 0, recruited: plan.newborns.length, retired: 0 };
  let decidedForHumans = plan.newborns.filter((n) => n.club.control === 'human').length;
  for (const o of plan.outcomes) for (const d of o.decisions) { decisions[d.kind]++; if (d.club.control === 'human' && d.kind !== 'retired') decidedForHumans++; }
  const retired = plan.outcomes.filter((o) => o.retired).length;
  const summary: SeasonSummary = {
    season, nextSeason: season + 1, players: plan.outcomes.length - retired + plan.newborns.length,
    freeAgents: plan.outcomes.filter((o) => !o.retired && !o.club).length, retired, newPlayers: plan.newborns.length, decisions, decidedForHumans, editions, held,
  };
  await tx.query('INSERT INTO world.season_turn (universe_id, season, turned_on, summary) VALUES ($1,$2,$3,$4)', [universeId, season, day, summary]);
  // players.player_created e contracts.contract_signed não são publicados: ninguém os escuta, e seriam milhares por virada.
  await publish(tx, {
    type: 'world.season_ended', version: 1, source: 'world', universeId, dedupeKey: `season-ended:${universeId}:${season}`,
    data: { universeId, endedOn: day, nextStartsOn: next, ...summary },
  });
  return { ...summary, replayed: false };
}

type Membership = { teamId: string; from: string | null; ongoing: boolean };

/** Fotografia do universo no último dia da temporada. only: só um clube e os atletas dele, sem os nomes da nova geração. */
export async function load(tx: Tx, universeId: string, day: string, next: string, only: string | null = null) {
  const u = [universeId], nextYear = Number(next.slice(0, 4));
  // A prévia de um clube lê só os atletas com contrato nele; a virada do universo lê todos.
  const mine = (column: string): string => `($4::bigint IS NULL OR ${column} IN (SELECT player_id FROM contracts.contract WHERE club_id = $4 AND upper(period) > $2::date))`;
  // A folha de referência é a do primeiro fechamento do universo: sem finanças ligadas, ela evita que os salários subam ou murchem ano a ano.
  const reference = (await tx.query<{ d: string }>('SELECT coalesce(min(turned_on), $2::date)::text d FROM world.season_turn WHERE universe_id = $1', [universeId, day])).rows[0]!.d;
  const payroll = (await tx.query<{ club_id: string; category: Category; cents: string }>(
    `SELECT t.club_id, t.category, sum(c.wage_cents_month)::text cents FROM contracts.contract c
     JOIN academy.squad_member s ON s.player_id = c.player_id AND s.period @> $2::date JOIN clubs.team t ON t.id = s.team_id AND t.club_id = c.club_id
     WHERE c.universe_id = $1 AND c.period @> $2::date AND t.category = ANY($3) AND ($4::bigint IS NULL OR t.club_id = $4) GROUP BY 1, 2`, [universeId, reference, CATEGORIES, only])).rows;
  const budgets = new Map(payroll.map((p) => [`${p.club_id}/${p.category}`, Number(p.cents)]));
  // Transferências, renovações, contratações e dispensas anteriores ao primeiro fechamento são desfeitas na conta: vender não encolhe o clube para sempre, nem comprar o engorda.
  for (const t of (await tx.query<{ club: string; category: Category; cents: string }>(
    `SELECT x.club, x.category, sum(x.cents)::text cents FROM transfers.transfer t
     CROSS JOIN LATERAL (VALUES (t.from_club_id, t.from_category, t.old_wage_cents_month), (t.to_club_id, t.to_category, -t.new_wage_cents_month)) x(club, category, cents)
     WHERE t.universe_id = $1 AND t.completed_on < $2::date GROUP BY 1, 2
     UNION ALL SELECT club_id, category, sum(old_wage_cents_month - wage_cents_month)::text FROM contracts.offer WHERE universe_id = $1 AND outcome = 'accepted' AND made_on < $2::date GROUP BY 1, 2
     UNION ALL SELECT t.club_id, CASE WHEN y.id IS NOT NULL AND extract(year FROM n.signed_on) - left(n.draft->>'birthDate', 4)::int <= 15 THEN 'men_u15'
       WHEN NOT EXISTS (SELECT 1 FROM clubs.team z WHERE z.club_id = t.club_id AND z.category = 'men_u17') THEN 'men_u20' ELSE 'men_u17' END, (-sum(n.wage_cents_month))::text
       FROM academy.tryout_candidate n JOIN academy.tryout t ON t.id = n.tryout_id LEFT JOIN clubs.team y ON y.club_id = t.club_id AND y.category = 'men_u15' WHERE n.universe_id = $1 AND n.signed_on < $2::date GROUP BY 1, 2
     UNION ALL SELECT club_id, category, sum(wage_cents_month)::text FROM contracts.release WHERE universe_id = $1 AND released_on < $2::date GROUP BY 1, 2`, [universeId, reference])).rows) {
    const k = `${t.club}/${t.category}`;
    budgets.set(k, Math.max(0, (budgets.get(k) ?? 0) + Number(t.cents)));
  }

  const teams = (await tx.query<{ id: string; club_id: string; category: Category }>('SELECT id, club_id, category FROM clubs.team WHERE universe_id = $1 AND club_id IS NOT NULL AND closed_on IS NULL AND category = ANY($2) ORDER BY id', [universeId, CATEGORIES])).rows;
  const teamOf = new Map(teams.map((t) => [t.id, t]));
  const clubRows = (await tx.query<{ id: string; name: string; control: 'human' | 'ai'; reputation: number; profile: Profile; country: string; confederation: string | null }>(
    `SELECT c.id, c.name, c.control, c.reputation, c.profile, c.country_id country, k.confederation_id confederation FROM clubs.club c JOIN world.country k ON k.id = c.country_id
     WHERE c.universe_id = $1 ORDER BY c.id`, u)).rows;
  const clubs = clubRows.filter((c) => only === null || c.id === only).map((c): Club => ({
    ...c, categories: new Set(teams.filter((t) => t.club_id === c.id).map((t) => t.category)),
    budget: { men_first: budgets.get(`${c.id}/men_first`) ?? 0, men_u20: budgets.get(`${c.id}/men_u20`) ?? 0, men_u17: budgets.get(`${c.id}/men_u17`) ?? 0, men_u15: budgets.get(`${c.id}/men_u15`) ?? 0 },
  })).filter((c) => c.categories.size > 0);
  // A folha de referência é do clube que ele era: quem mudou de tamanho, de divisão ou de situação financeira persegue outra.
  const factors = await payrollFactors(tx, universeId, day, reference, clubs);
  for (const c of clubs) { const f = factors.get(c.id) ?? 1; c.budget = { men_first: c.budget.men_first * f, men_u20: c.budget.men_u20 * f, men_u17: c.budget.men_u17 * f, men_u15: (c.budget.men_u15 ?? 0) * f }; }
  const intake = await intakeOf(tx, universeId, nextYear - 1);
  for (const c of clubs) { const i = intake.get(c.id); if (i) c.intake = i; }
  const clubOf = new Map(clubs.map((c) => [c.id, c]));

  // Vínculos de hoje e de amanhã. Quem está em equipe fora das três categorias não é assunto desta virada.
  const squads = (await tx.query<{ player_id: string; team_id: string; from: string | null; today: boolean; ongoing: boolean }>(
    `SELECT player_id, team_id, lower(period)::text "from", period @> $2::date today, period @> $3::date ongoing FROM academy.squad_member
     WHERE universe_id = $1 AND (period @> $2::date OR period @> $3::date) AND ${mine('player_id')} ORDER BY player_id, lower(period) DESC NULLS LAST, team_id`, [universeId, day, next, only])).rows;
  const memberships = new Map<string, Membership[]>(), elsewhere = new Set<string>();
  for (const s of squads) {
    if (!teamOf.has(s.team_id)) elsewhere.add(s.player_id);
    memberships.set(s.player_id, [...(memberships.get(s.player_id) ?? []), { teamId: s.team_id, from: s.from, ongoing: s.ongoing }]);
  }
  const contracts = (await tx.query<{ player_id: string; club_id: string; today: boolean; next: boolean; until: string; wage: string }>(
    `SELECT player_id, club_id, period @> $2::date today, period @> $3::date next, upper(period)::text "until", wage_cents_month::text wage
     FROM contracts.contract WHERE universe_id = $1 AND upper(period) > $2::date AND ${mine('player_id')} ORDER BY player_id, period`, [universeId, day, next, only])).rows;
  const deals = new Map<string, typeof contracts>();
  for (const c of contracts) deals.set(c.player_id, [...(deals.get(c.player_id) ?? []), c]);

  const { rows } = await tx.query<{ id: string; name: string; birth: string; position: Position; country: string; confederation: string | null } & Record<string, unknown>>(
    `SELECT p.id, p.full_name name, p.birth_date::text birth, p.position, p.country_id country, k.confederation_id confederation,
       ${ATTRIBUTES.map((a) => `h.${a} h_${a}, o.${a} o_${a}`).join(', ')}
     FROM players.player p JOIN world.country k ON k.id = p.country_id
     LEFT JOIN LATERAL (SELECT * FROM players.attribute_history x WHERE x.player_id = p.id AND x.effective_on <= $2::date ORDER BY x.effective_on DESC LIMIT 1) h ON true
     LEFT JOIN LATERAL (SELECT * FROM players.attribute_history x WHERE x.player_id = p.id AND x.effective_on <= ($2::date - interval '1 year')::date ORDER BY x.effective_on DESC LIMIT 1) o ON true
     WHERE p.universe_id = $1 AND p.gender = 'men' AND NOT p.outside AND (p.retired_on IS NULL OR p.retired_on > $3::date)
       AND ${mine('p.id')} ORDER BY p.id`, [universeId, day, next, only]);
  const estimates = new Map((await tx.query<{ player_id: string; club_id: string; mid: number }>(
    `SELECT DISTINCT ON (e.player_id, e.club_id) e.player_id, e.club_id, ((e.low + e.high) / 2.0)::float8 mid FROM academy.potential_estimate e JOIN players.player p ON p.id = e.player_id
     WHERE p.universe_id = $1 AND e.estimated_on BETWEEN $2::date - 400 AND $2::date AND ($3::bigint IS NULL OR e.club_id = $3)
     ORDER BY e.player_id, e.club_id, e.estimated_on DESC`, [universeId, day, only])).rows
    .map((e) => [`${e.player_id}/${e.club_id}`, e.mid]));

  const pick = (r: Record<string, unknown>, prefix: string): AttributeValues => Object.fromEntries(ATTRIBUTES.map((a) => [a, r[prefix + a]])) as AttributeValues;
  const athletes: Athlete[] = [];
  for (const r of rows) {
    if (elsewhere.has(r.id)) continue;
    const held = deals.get(r.id) ?? [], ahead = held.find((c) => c.next), now = held.find((c) => c.today);
    // Contrato assinado que só começa depois de 1º de janeiro: já tem destino e não entra no mercado.
    if (!ahead && held.some((c) => !c.today)) continue;
    const places = (memberships.get(r.id) ?? []).map((m) => teamOf.get(m.teamId)!);
    // Contrato antigo com um clube e vínculo de elenco com outro: vale o contrato.
    const clubId = ahead?.club_id ?? now?.club_id ?? places[0]?.club_id, club = clubId === undefined ? undefined : clubOf.get(clubId);
    if (clubId !== undefined && !club) continue;
    const age = nextYear - Number(r.birth.slice(0, 4)), level = r['h_pace'] === null ? 0 : levelOf(pick(r, 'h_'), r.position);
    const at = places.filter((t) => t.club_id === clubId).map((t) => t.category).sort((a, b) => CATEGORIES.indexOf(a) - CATEGORIES.indexOf(b))[0];
    const category = club ? at ?? CATEGORIES.findLast((c) => club.categories.has(c) && age <= MAX_AGE[c]) ?? [...club.categories][0]! : null;
    athletes.push({
      id: r.id, key: `${r.name}|${r.birth}`, age, position: r.position, country: r.country, confederation: r.confederation, level,
      drop: r['o_pace'] === null || r['h_pace'] === null ? 0 : levelOf(pick(r, 'o_'), r.position) - level,
      potential: clubId === undefined ? null : estimates.get(`${r.id}/${clubId}`) ?? null,
      club: club ?? null, category, until: ahead?.until ?? null, wage: Number((ahead ?? now)?.wage ?? 0), idle: !now && !places.length,
    });
  }

  // Os nomes da nova geração saem dos nomes que o próprio país já usa, dos mais comuns aos mais raros: a cultura se mantém sem depender do gerador.
  const people = only !== null ? [] : (await tx.query<{ name: string; country: string }>('SELECT full_name name, country_id country FROM players.player WHERE universe_id = $1', u)).rows;
  const usedNames = new Set(people.map((p) => plain(p.name))), names = new Map<string, NamePool>(), all = tally(people.map((p) => p.name));
  for (const country of new Set(clubs.map((c) => c.country))) {
    const local = tally(people.filter((p) => p.country === country).map((p) => p.name));
    names.set(country, local.given.length >= 20 && local.family.length >= 20 ? local : all);
  }
  return { clubs, athletes, memberships, names, usedNames };
}

/** Nomes e sobrenomes, dos mais comuns aos mais raros. "de" e "dos" não são sobrenome. */
export function tally(full: readonly string[]): NamePool {
  const given = new Map<string, number>(), family = new Map<string, number>();
  for (const f of full) for (const [i, part] of f.split(' ').filter((x) => !/^\p{Ll}/u.test(x)).entries()) { const m = i ? family : given; m.set(part, (m.get(part) ?? 0) + 1); }
  const order = (m: Map<string, number>): string[] => [...m].sort((a, b) => b[1] - a[1] || compareText(a[0], b[0])).map(([n]) => n);
  return { given: order(given), family: order(family) };
}

async function store(tx: Tx, universeId: string, season: number, next: string, plan: SeasonPlan, memberships: Map<string, Membership[]>): Promise<void> {
  const teams = new Map((await tx.query<{ id: string; key: string }>(`SELECT id, club_id || '/' || category "key" FROM clubs.team WHERE universe_id = $1 AND club_id IS NOT NULL`, [universeId])).rows.map((t) => [t.key, t.id]));
  const { outcomes, newborns } = plan, day = `${season}-12-31`, nextYear = season + 1;
  await tx.query('UPDATE players.player SET retired_on = $2 WHERE id = ANY($1::bigint[])', [outcomes.filter((o) => o.retired).map((o) => o.athlete.id), next]);
  // Quem joga fora do jogo só para pela idade: a seleção cria outro quando precisar.
  await tx.query(`UPDATE players.player SET retired_on = $2 WHERE universe_id = $1 AND outside AND retired_on IS NULL AND $3::int - extract(year FROM birth_date) > CASE position WHEN 'GK' THEN 38 ELSE 35 END`, [universeId, next, nextYear]);
  // O adolescente cresce até a altura adulta; o gerador já desconta o que falta em cada idade.
  await tx.query(
    `UPDATE players.player SET height_cm = least(206, height_cm + CASE $2::int - extract(year FROM birth_date) WHEN 15 THEN 3 WHEN 16 THEN 3 WHEN 17 THEN 2 ELSE 1 END)
     WHERE universe_id = $1 AND birth_date BETWEEN make_date($2::int - 18, 1, 1) AND make_date($2::int - 15, 12, 31) AND (retired_on IS NULL OR retired_on > $3::date)`, [universeId, nextYear, next]);

  // O contrato encerrado antes do prazo fica no histórico até 31/12, e o prazo original fica na decisão.
  const cut = outcomes.filter((o) => o.athlete.until !== null && (o.club !== o.athlete.club || o.deal)).map((o) => o.athlete.id);
  // Contrato ou vínculo que só valeria a partir de amanhã nunca existiu.
  await tx.query('DELETE FROM contracts.contract WHERE universe_id = $1 AND player_id = ANY($2::bigint[]) AND lower(period) >= $3::date', [universeId, cut, next]);
  await tx.query('UPDATE contracts.contract SET period = daterange(lower(period), $3::date) WHERE universe_id = $1 AND player_id = ANY($2::bigint[]) AND period @> $3::date', [universeId, cut, next]);

  const leaves = { player: [] as string[], team: [] as string[] }, joins: { player_id: string; team_id: string }[] = [];
  for (const { athlete, club, category } of outcomes) {
    const team = club ? teams.get(`${club.id}/${category}`)! : null, ongoing = (memberships.get(athlete.id) ?? []).filter((m) => m.ongoing);
    for (const m of ongoing) if (m.teamId !== team) { leaves.player.push(athlete.id); leaves.team.push(m.teamId); }
    if (team !== null && !ongoing.some((m) => m.teamId === team)) joins.push({ player_id: athlete.id, team_id: team });
  }
  const left = [leaves.player, leaves.team, next];
  await tx.query('DELETE FROM academy.squad_member s USING unnest($1::bigint[], $2::bigint[]) x (p, t) WHERE s.player_id = x.p AND s.team_id = x.t AND lower(s.period) >= $3::date', left);
  await tx.query('UPDATE academy.squad_member s SET period = daterange(lower(s.period), $3::date) FROM unnest($1::bigint[], $2::bigint[]) x (p, t) WHERE s.player_id = x.p AND s.team_id = x.t AND s.period @> $3::date', left);

  const ids = await reserve(tx, 'players.player', newborns.length);
  await insert(tx, 'players.player', newborns.map(({ club, draft: d }, i) => ({
    id: ids[i], universe_id: universeId, country_id: club.country, full_name: d.fullName, birth_date: d.birthDate, gender: 'men', preferred_foot: d.foot,
    height_cm: d.heightCm, content_origin: 'procedural', position: d.position, secondary_positions: d.secondary,
  })));
  await insert(tx, 'players.attribute_history', newborns.map(({ draft }, i) => ({ player_id: ids[i], effective_on: next, ...draft.attributes })));
  await insert(tx, 'academy.potential_estimate', newborns.flatMap(({ club, draft }, i) => (draft.estimate ? [{ player_id: ids[i], club_id: club.id, estimated_on: next, ...draft.estimate }] : [])));
  await createGrowthProfiles(tx, universeId, next, newborns.map((n, i) => ({ playerId: ids[i]!, seed: n.growthSeed, goalkeeper: n.draft.position === 'GK' })));
  await insert(tx, 'academy.squad_member', [...joins, ...newborns.map((n, i) => ({ player_id: ids[i]!, team_id: teams.get(`${n.club.id}/${n.draft.category}`)! }))].map((m) => ({ universe_id: universeId, ...m, period: `[${next},)` })));

  const signed = [
    ...outcomes.flatMap((o) => (o.deal ? [{ club_id: o.club!.id, player_id: o.athlete.id, deal: o.deal }] : [])),
    ...newborns.map((n, i) => ({ club_id: n.club.id, player_id: ids[i]!, deal: n.deal })),
  ];
  const contractIds = await reserve(tx, 'contracts.contract', signed.length);
  await insert(tx, 'contracts.contract', signed.map(({ deal, ...s }, i) => ({ id: contractIds[i], universe_id: universeId, ...s, period: `[${next},${deal.until})`, wage_cents_month: deal.wage })));

  const row = (d: Decision, player_id: string) => ({
    universe_id: universeId, season, club_id: d.club.id, player_id, decided_on: day, control: d.club.control, kind: d.kind, reason: d.reason,
    from_category: d.from, to_category: d.to, contract_until: d.deal?.until ?? null, wage_cents_month: d.deal?.wage ?? null, cut_contract_until: d.cut,
  });
  await insert(tx, 'contracts.season_decision', [
    ...outcomes.flatMap((o) => o.decisions.map((d) => row(d, o.athlete.id))),
    ...newborns.map((n, i) => row({ club: n.club, kind: 'recruited', reason: n.draft.category === 'men_u17' || n.draft.category === 'men_u15' ? 'new_generation' : 'minimum_squad', from: null, to: n.draft.category, deal: n.deal, cut: null }, ids[i]!)),
  ]);
}

/** Confere no banco, e não no plano, que toda equipe consegue jogar no ano novo. Qualquer falha desfaz a virada inteira. */
async function verify(tx: Tx, universeId: string, next: string): Promise<void> {
  const { rows } = await tx.query<{ name: string; control: string; category: Category; size: number; keepers: number; oldest: number | null; loose: number; shared: number }>(
    `WITH m AS (SELECT s.player_id, s.team_id, count(*) OVER (PARTITION BY s.player_id) teams FROM academy.squad_member s WHERE s.universe_id = $1 AND s.period @> $2::date)
     SELECT c.name, c.control, t.category, count(m.player_id)::int size, count(*) FILTER (WHERE p.position = 'GK')::int keepers,
       max(extract(year FROM $2::date) - extract(year FROM p.birth_date))::int oldest, count(*) FILTER (WHERE m.teams > 1)::int shared,
       count(m.player_id) FILTER (WHERE k.player_id IS NULL OR p.retired_on <= $2::date)::int loose
     FROM clubs.team t JOIN clubs.club c ON c.id = t.club_id LEFT JOIN m ON m.team_id = t.id LEFT JOIN players.player p ON p.id = m.player_id
     LEFT JOIN contracts.contract k ON k.player_id = m.player_id AND k.club_id = t.club_id AND k.universe_id = $1 AND k.period @> $2::date
     WHERE t.universe_id = $1 AND t.category = ANY($3) GROUP BY t.id, c.name, c.control ORDER BY c.name, t.category`, [universeId, next, CATEGORIES]);
  const problems = rows.flatMap((r) => {
    const { min, keepers } = SQUAD[r.category], max = squadMax(r.category, r.control), found: string[] = [];
    if (r.size < min || r.size > max) found.push(`${r.size} atletas (de ${min} a ${max})`);
    if (r.keepers < keepers) found.push(`${r.keepers} goleiros (mínimo ${keepers})`);
    if ((r.oldest ?? 0) > MAX_AGE[r.category]) found.push(`atleta de ${r.oldest} anos (máximo ${MAX_AGE[r.category]})`);
    if (r.loose) found.push(`${r.loose} no elenco sem contrato ou aposentados`);
    if (r.shared) found.push(`${r.shared} em mais de uma equipe`);
    return found.length ? [`${r.name}, ${r.category}: ${found.join('; ')}`] : [];
  });
  if (problems.length) throw new Error(`a virada do universo ${universeId} deixaria equipes sem condição de jogar em ${next}:\n${problems.slice(0, 20).join('\n')}`);
}

/**
 * Liga sem acesso nem queda (as divisões que vêm do catálogo) repete os mesmos clubes. Em país de divisões em fases ou de temporada
 * que vira no meio do ano, ninguém mais a reabriria. Só vale para liga sem regulamento: as regulamentadas têm o próprio caminho.
 */
async function reopenPlainLeagues(tx: Tx, universeId: string, seed: string, nextSeason: string): Promise<number> {
  const { rows } = await tx.query<{ competition: string; name: string; rule: string; table: string; teams: string[] }>(
    `SELECT c.id competition, c.name, x.rule_set_id rule, x.table_rule_id "table", (SELECT array_agg(n.team_id::text ORDER BY n.seed) FROM competitions.entry n WHERE n.edition_id = x.id) teams
     FROM competitions.competition c JOIN competitions.edition x ON x.competition_id = c.id JOIN competitions.table_rule r ON r.id = x.table_rule_id
     WHERE c.universe_id = $1 AND c.category = 'men_first' AND c.tier IS NOT NULL AND x.regulation_id IS NULL AND r.promotion_slots = 0 AND r.relegation_slots = 0 AND x.state = 'finished' AND x.season < $2
       AND x.season = (SELECT max(e.season) FROM competitions.edition e WHERE e.competition_id = c.id)
     ORDER BY c.id`, [universeId, nextSeason]);
  for (const l of rows) {
    const { editionId } = await createEdition(tx, { competitionId: l.competition, season: nextSeason, ruleSetId: l.rule, tableRuleId: l.table, teamIds: l.teams, drawSeed: BigInt(seedOf(seed, 'competitions', `${l.name}:${l.competition}:${nextSeason}`)) });
    await scheduleEdition(tx, editionId, { from: `${nextSeason}-${WINDOW.from}`, to: `${nextSeason}-${WINDOW.to}` });
  }
  return rows.length;
}

/**
 * Cria a edição seguinte de cada país e categoria com todas as ligas encerradas; as outras ficam registradas em season_hold.
 * Copa que não acabou não segura ninguém. País sem copa, de um universo anterior a ela, ganha a sua aqui.
 * A base acompanha a divisão do profissional: a liga sub-20 e a sub-17 de cada divisão são dos clubes que estarão nela no ano novo.
 * Quem cai leva a base junto e quem sobe a traz. Cada categoria de base tem também a sua copa, com todos os clubes que a têm. Se o profissional está parado, valem as divisões da última temporada dele.
 */
async function openCompetitions(tx: Tx, universeId: string, seed: string, day: string, nextYear: number): Promise<{ editions: number; held: HeldCompetition[] }> {
  const nextSeason = String(nextYear), held: HeldCompetition[] = [];
  const { rows } = await tx.query<{ country: string; code: string; category: string; season: string; open: number }>(
    `WITH e AS (SELECT c.country_id, c.category, c.tier, c.format, c.decider, x.season, x.state, max(x.season) OVER (PARTITION BY c.country_id, c.category) latest
       FROM competitions.edition x JOIN competitions.competition c ON c.id = x.competition_id WHERE c.universe_id = $1 AND c.country_id IS NOT NULL AND x.season ~ '^[0-9]{4}$')
     SELECT e.country_id country, k.code, e.category, e.season, count(*) FILTER (WHERE e.state <> 'finished' AND (e.format = 'league' OR e.tier IS NOT NULL OR e.decider))::int "open" FROM e JOIN world.country k ON k.id = e.country_id
     WHERE e.season = e.latest AND e.latest < $2 GROUP BY 1, 2, 3, 4 ORDER BY e.country_id, e.category`, [universeId, nextSeason]);
  let editions = await openNextRecopa(tx, { universeId, season: String(nextYear - 1), nextSeason, seed });
  const autumn = await autumnCountries(tx, universeId);
  // men_first vem primeiro: a base depende de quem ficou em cada divisão.
  for (const g of rows.sort((a, b) => Number(b.category === 'men_first') - Number(a.category === 'men_first'))) {
    if (autumn.has(g.country)) continue;
    if (g.open > 0) { held.push({ countryId: g.country, category: g.category, waitingSeason: g.season, openEditions: g.open }); continue; }
    const staged = g.category === 'men_first' ? await openNextDivisions(tx, { universeId, countryId: g.country, code: g.code, season: g.season, nextSeason, seed }) : null;
    editions += staged ?? 0;
    const base = YOUTH.find((c) => c === g.category), follow = new Map<number, string[]>();
    // Todas as equipes da categoria, na ordem da divisão que o profissional terá, preenchem as ligas dela de cima para baixo: ninguém fica em duas
    // nem de fora, mesmo que suba um clube sem base.
    const youth = !base ? [] : (await tx.query<{ team: string }>(
      `WITH pro AS (SELECT t.club_id, min(c.tier) tier, min(n.seed) seed FROM competitions.edition x JOIN competitions.competition c ON c.id = x.competition_id JOIN competitions.entry n ON n.edition_id = x.id JOIN clubs.team t ON t.id = n.team_id
         WHERE c.universe_id = $1 AND c.country_id = $2 AND c.category = 'men_first' AND c.tier IS NOT NULL
           AND x.season = (SELECT max(e.season) FROM competitions.edition e JOIN competitions.competition d ON d.id = e.competition_id WHERE d.universe_id = $1 AND d.country_id = $2 AND d.category = 'men_first' AND d.tier IS NOT NULL AND e.season <= $3) GROUP BY 1)
       SELECT y.id team FROM clubs.team y JOIN clubs.club k ON k.id = y.club_id LEFT JOIN pro ON pro.club_id = k.id
       WHERE k.universe_id = $1 AND k.country_id = $2 AND y.category = $4 AND y.closed_on IS NULL AND EXISTS (SELECT 1 FROM pro) ORDER BY pro.tier NULLS LAST, pro.seed, k.reputation DESC, k.name`, [universeId, g.country, nextSeason, base])).rows.map((r) => r.team);
    if (youth.length) {
      const leagues = (await tx.query<{ tier: number; n: number }>(
        `SELECT c.tier, x.entrants n FROM competitions.edition x JOIN competitions.competition c ON c.id = x.competition_id
         WHERE c.universe_id = $1 AND c.country_id = $2 AND c.category = $3 AND c.format = 'league' AND c.tier IS NOT NULL AND x.season = $4 ORDER BY c.tier`, [universeId, g.country, base, g.season])).rows;
      let from = 0;
      for (const l of leagues) { follow.set(l.tier, youth.slice(from, from + l.n)); from += l.n; }
    }
    // País com divisões em fases não tem liga profissional de pontos corridos, e a copa é aberta logo abaixo.
    const made = staged !== null ? [] : await openNextSeason(tx, {
      universeId, countryId: g.country, category: g.category, season: g.season, nextSeason, follow, ...(youth.length ? { cup: youth } : {}),
      drawSeed: BigInt(seedOf(seed, 'competitions', `${g.code}:${g.category}:${nextSeason}`)),
      from: `${nextSeason}-${WINDOW.from}`, to: `${nextSeason}-${WINDOW.to}`, minRestDays: WINDOW.minRestDays,
    });
    editions += made.filter((e) => e.created).length;
    // Universo de antes das copas de base: ganha a sua aqui.
    if (base && await openCup(tx, { universeId, countryId: g.country, season: nextSeason, category: base, teamIds: youth, drawSeed: BigInt(seedOf(seed, 'competitions', `${g.code}:${base}:cup:${nextSeason}`)) })) editions++;
    if (g.category !== 'men_first') continue;
    const cups = await openNextCups(tx, { universeId, countryId: g.country, code: g.code, season: g.season, nextSeason, seed });
    editions += cups;
    // País de regulamentos reais não ganha a copa inventada.
    if (cups || staged !== null) continue;
    // No mundo real (o que tem regulamentos escritos), país sem copa continua sem: só repete a copa quem já tinha uma.
    if ((await tx.query(`SELECT 1 FROM competitions.edition e JOIN competitions.competition c ON c.id = e.competition_id WHERE c.universe_id = $1 AND e.regulation_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM competitions.competition k WHERE k.universe_id = $1 AND k.country_id = $2 AND k.category = 'men_first' AND k.format = 'cup') LIMIT 1`, [universeId, g.country])).rowCount) continue;
    // A mesma ordem de cabeças de chave que createNextSeason dá às copas: a classificação final do ano que acaba.
    const teamIds = (await tx.query<{ t: string }>(`SELECT s.team_id t FROM competitions.final_standing s JOIN competitions.edition e ON e.id = s.edition_id JOIN competitions.competition c ON c.id = e.competition_id
      WHERE c.universe_id = $1 AND c.country_id = $2 AND c.category = 'men_first' AND c.tier IS NOT NULL AND e.season = $3 ORDER BY c.tier, s.position`, [universeId, g.country, g.season])).rows.map((r) => r.t);
    if (await openCup(tx, { universeId, countryId: g.country, season: nextSeason, teamIds, drawSeed: BigInt(seedOf(seed, 'competitions', `${g.code}:cup:${nextSeason}`)) })) editions++;
  }
  editions += await reopenPlainLeagues(tx, universeId, seed, nextSeason);
  editions += await openNextContinental(tx, { universeId, season: String(nextYear - 1), nextSeason, seed });
  editions += await openNextConcacaf(tx, { universeId, season: String(nextYear - 1), nextSeason, seed });
  await insert(tx, 'competitions.season_hold', held.map((h) => ({
    universe_id: universeId, country_id: h.countryId, category: h.category, season: nextSeason, waiting_season: h.waitingSeason, reason: 'unfinished_editions',
    open_editions: h.openEditions, held_on: day,
  })));
  return { editions, held };
}
