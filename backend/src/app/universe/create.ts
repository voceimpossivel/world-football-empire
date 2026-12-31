// Uso: WFE_DATABASE_URL=... node src/app/universe/create.ts --name X --seed N [--kind ...]: clubes e atletas reais.
// --ligas padrao, todas ou siglas (JPN,BEL): divisões, países e copas além do padrão. O mundo fica maior e cada dia com jogo demora mais.
// Com --fictional, ou com qualquer medida, um mundo inventado: [--fictional] [--countries N] [--confederations N] [--divisions N] [--clubs N] [--kind official|custom|competitive]
import { parseArgs } from 'node:util';
import { connect, migrate } from '../../platform/db.ts';
import { foundUniverse } from '../world/found.ts';
import { defaultUniverse } from './generate.ts';
import { parseLeagues } from './leagues.ts';

const kinds = ['official', 'custom', 'competitive'] as const;
let db: ReturnType<typeof connect> | undefined;
try {
  const s = { type: 'string' } as const;
  const { values: v } = parseArgs({ options: { name: s, seed: s, countries: s, confederations: s, divisions: s, clubs: s, kind: s, ligas: s, fictional: { type: 'boolean' }, resumida: { type: 'boolean' } } });
  const url = process.env['WFE_DATABASE_URL'];
  if (!url || !v.name || !v.seed) throw new Error('uso: WFE_DATABASE_URL=... node src/app/universe/create.ts --name X --seed N [--kind official|custom|competitive] [--resumida] [--ligas padrao|todas|JPN,BEL] [--fictional] [--countries N] [--confederations N] [--divisions N] [--clubs N]');
  const kind = kinds.find((k) => k === (v.kind ?? 'official'));
  if (!kind) throw new Error(`tipo de universo desconhecido: ${v.kind}`);
  const fictional = v.fictional || [v.countries, v.confederations, v.divisions, v.clubs].some((x) => x !== undefined);
  const countries = Number(v.countries ?? defaultUniverse.countries);
  if (fictional && v.ligas) throw new Error('--ligas só vale no mundo real');
  const leagues = parseLeagues(v.ligas ?? 'padrao');
  const config = {
    ...defaultUniverse, countries, confederations: Number(v.confederations ?? Math.min(defaultUniverse.confederations, countries)),
    divisions: Number(v.divisions ?? defaultUniverse.divisions), clubsPerDivision: Number(v.clubs ?? defaultUniverse.clubsPerDivision),
  };
  db = connect(url);
  await migrate(db);
  const t0 = performance.now(), saved = await foundUniverse(db, fictional ? config : 'real', v.seed, { name: v.name, kind, leagues });
  if (v.resumida) await db.query('UPDATE world.universe SET summary_matches = true WHERE id = $1', [saved.universeId]);
  console.log(`universo ${saved.universeId} "${v.name}" criado com a semente ${v.seed}, com calendário, em ${Math.round(performance.now() - t0)} ms`);
  console.table(saved.totals);
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
} finally {
  await db?.end();
}
