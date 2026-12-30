import { inTx, type Db, type Tx } from '../../platform/db.ts';
import { createUniverse } from '../../modules/world/contract.ts';
import { UNIVERSE_STEPS } from '../universe-version.ts';
import { saveIdols } from '../../modules/staff/contract.ts';
import { openWindows } from '../../modules/transfers/contract.ts';
import { MARKET } from '../world/market-rules.ts';
import { settleStadiums } from '../world/stadiums.ts';
import { settleGrounds } from '../world/training-grounds.ts';
import { openAccounts, postMany } from '../../modules/finance/contract.ts';
import { ATTRIBUTES, categoriesIn, type Category, type UniversePlan } from './generate.ts';

export interface SavedLeague {
  competitionId: string; editionId: string; countryId: string; name: string; category: Category; tier: number; slots?: number;
  /** Equipes da categoria, da de clube com maior reputação para a menor: serve de ordem de cabeças de chave. */
  teamIds: string[];
}
export interface SavedUniverse {
  universeId: string; countryIds: string[]; clubIds: string[]; playerIds: string[]; leagues: SavedLeague[];
  totals: Record<'confederations' | 'countries' | 'clubs' | 'teams' | 'players' | 'contracts' | 'leagues' | 'estimates', number>;
}

/** Números reservados na sequência da própria tabela, em ordem: o vínculo entre linhas não depende da ordem de RETURNING. */
export async function reserve(tx: Tx, table: string, n: number): Promise<string[]> {
  const { rows } = await tx.query<{ id: string }>(`SELECT nextval(pg_get_serial_sequence($1, 'id')) id FROM generate_series(1, $2::int) ORDER BY 1`, [table, n]);
  return rows.map((r) => r.id);
}

/** Nomes de tabela e coluna vêm só deste arquivo; os valores viajam como parâmetro JSON. */
export async function insert(tx: Tx, table: string, rows: Record<string, unknown>[]): Promise<void> {
  if (!rows[0]) return;
  const columns = Object.keys(rows[0]).join(', ');
  for (let i = 0; i < rows.length; i += 2000)
    await tx.query(`INSERT INTO ${table} (${columns}) OVERRIDING SYSTEM VALUE SELECT ${columns} FROM json_populate_recordset(NULL::${table}, $1::json)`,
      [JSON.stringify(rows.slice(i, i + 2000), (_, v: unknown) => (typeof v === 'bigint' ? v.toString() : v))]);
}

/** Grava tudo ou nada. Chamar duas vezes cria dois universos independentes. */
export const saveUniverse = (db: Db, plan: UniversePlan, as?: SaveOptions): Promise<SavedUniverse> => inTx(db, (tx) => writeUniverse(tx, plan, as));

export interface SaveOptions { name?: string; kind?: 'official' | 'custom' | 'competitive' }
export async function writeUniverse(tx: Tx, plan: UniversePlan, as: SaveOptions = {}): Promise<SavedUniverse> {
  const day = plan.config.startDay;
  const universe_id = await createUniverse(tx, { name: as.name ?? `Universo ${plan.seed}`, kind: as.kind ?? 'official', currentDay: day, seed: plan.seed }, UNIVERSE_STEPS);
  const confederations = await reserve(tx, 'world.confederation', plan.confederations.length);
  await insert(tx, 'world.confederation', plan.confederations.map((c, i) => ({ id: confederations[i], universe_id, name: c.name })));
  const countryIds = await reserve(tx, 'world.country', plan.countries.length);
  await insert(tx, 'world.country', plan.countries.map((c, i) => ({ id: countryIds[i], universe_id, confederation_id: confederations[c.confederation], code: c.code, name: c.name })));

  const clubIds = await reserve(tx, 'clubs.club', plan.clubs.length);
  await insert(tx, 'clubs.club', plan.clubs.map((c, i) => ({
    id: clubIds[i], universe_id, country_id: countryIds[c.country], name: c.name, short_name: c.shortName, control: 'ai', content_origin: c.origin ?? 'procedural',
    reputation: c.reputation, profile: c.profile, primary_color: c.primaryColor, secondary_color: c.secondaryColor, city: c.city, founded_year: c.foundedYear,
    stadium_name: c.stadium, stadium_capacity: c.capacity, region: c.region ?? null, founded_on: c.foundedOn ?? null, history: c.history?.text ?? null, history_source: c.history?.source ?? null,
  })));
  await settleStadiums(tx, universe_id);
  await settleGrounds(tx, universe_id);
  await saveIdols(tx, universe_id, plan.clubs.flatMap((c, i) => (c.idols ?? []).map((p) => ({ clubId: clubIds[i]!, name: p.name, line: p.line, fromYear: p.fromYear ?? null, toYear: p.toYear ?? null, deceased: p.deceased ?? false }))));
  const teams = plan.clubs.flatMap((c, i) => (c.categories ?? categoriesIn(plan.config)).map((category) => ({ club: i, category })));
  const teamIds = await reserve(tx, 'clubs.team', teams.length), at = new Map(teams.map((t, i) => [`${t.club}/${t.category}`, teamIds[i]!]));
  const team = (club: number, category: Category): string => {
    const id = at.get(`${club}/${category}`);
    if (!id) throw new Error(`o clube ${plan.clubs[club]?.name} não tem equipe ${category}`);
    return id;
  };
  await insert(tx, 'clubs.team', teams.map((t, i) => ({ id: teamIds[i], universe_id, club_id: clubIds[t.club], category: t.category })));

  const playerIds = await reserve(tx, 'players.player', plan.players.length);
  await insert(tx, 'players.player', plan.players.map((p, i) => ({
    id: playerIds[i], universe_id, country_id: countryIds[p.country], full_name: p.fullName, birth_date: p.birthDate, gender: 'men', preferred_foot: p.foot,
    height_cm: p.heightCm, content_origin: p.origin ?? 'procedural', position: p.position, secondary_positions: p.secondary,
  })));
  await insert(tx, 'players.attribute_history', plan.players.map((p, i) => ({ player_id: playerIds[i], effective_on: day, ...Object.fromEntries(ATTRIBUTES.map((a) => [a, p.attributes[a]])) })));
  const contractIds = await reserve(tx, 'contracts.contract', plan.players.length);
  await insert(tx, 'contracts.contract', plan.players.map((p, i) => ({
    id: contractIds[i], universe_id, club_id: clubIds[p.club], player_id: playerIds[i], period: `[${p.contract.from},${p.contract.until})`, wage_cents_month: p.contract.wageCents,
  })));
  // Aberto: sair do elenco é um fato futuro. Em que categoria o atleta esteve antes de hoje não é conhecido.
  await insert(tx, 'academy.squad_member', plan.players.map((p, i) => ({ universe_id, team_id: team(p.club, p.category), player_id: playerIds[i], period: `[${day},)` })));
  const estimates = plan.players.flatMap((p, i) => (p.estimate ? [{ player_id: playerIds[i], club_id: clubIds[p.club], estimated_on: day, ...p.estimate }] : []));
  await insert(tx, 'academy.potential_estimate', estimates);

  await openAccounts(tx, clubIds);
  await postMany(tx, plan.clubs.map((c, i) => ({ clubId: clubIds[i]!, worldDay: day, description: 'Saldo de abertura', idempotencyKey: 'opening-balance', entries: c.opening })));

  const windows = new Map<string, NonNullable<UniversePlan['windows']>>();
  for (const w of plan.windows ?? []) windows.set(countryIds[w.country]!, [...(windows.get(countryIds[w.country]!) ?? []), w]);
  await openWindows(tx, universe_id, MARKET.windows, windows);

  // Catálogo comum a todos os universos e imutável: reaproveita, mas nunca aceita um homônimo com valores diferentes.
  const rules = new Map<Category, string>();
  for (const r of plan.ruleSets) {
    const values = [r.name, r.version, r.halfSeconds, r.maxSubstitutions, r.length, r.width];
    await tx.query(`INSERT INTO competitions.rule_set (name, version, half_seconds, max_substitutions, pitch_length_m, pitch_width_m) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (name, version) DO NOTHING`, values);
    const { rows } = await tx.query<{ id: string }>(`SELECT id FROM competitions.rule_set WHERE name = $1 AND version = $2 AND half_seconds = $3 AND max_substitutions = $4 AND pitch_length_m = $5 AND pitch_width_m = $6`, values);
    if (!rows[0]) throw new Error(`o regulamento "${r.name}" versão ${r.version} já existe com outros valores`);
    rules.set(r.category, rows[0].id);
  }
  const competitionIds = await reserve(tx, 'competitions.competition', plan.leagues.length);
  const editionIds = await reserve(tx, 'competitions.edition', plan.leagues.length);
  await insert(tx, 'competitions.competition', plan.leagues.map((l, i) => ({ id: competitionIds[i], universe_id, country_id: countryIds[l.country], name: l.name, category: l.category, tier: l.tier, format: l.regulation ? 'staged' : 'league' })));
  await insert(tx, 'competitions.edition', plan.leagues.map((l, i) => ({ id: editionIds[i], universe_id, competition_id: competitionIds[i], category: l.category, season: plan.season, rule_set_id: rules.get(l.category) })));

  return {
    universeId: universe_id, countryIds, clubIds, playerIds,
    leagues: plan.leagues.map((l, i) => ({
      competitionId: competitionIds[i]!, editionId: editionIds[i]!, countryId: countryIds[l.country]!, name: l.name, category: l.category, tier: l.tier, ...(l.slots === undefined ? {} : { slots: l.slots }),
      teamIds: l.clubs.map((c) => team(c, l.category)),
    })),
    totals: {
      confederations: confederations.length, countries: countryIds.length, clubs: clubIds.length, teams: teamIds.length, players: playerIds.length,
      contracts: contractIds.length, leagues: competitionIds.length, estimates: estimates.length,
    },
  };
}
