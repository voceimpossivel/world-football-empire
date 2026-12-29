// Define em que ritmo o servidor anda com um universo. Só por aqui, na máquina do servidor: a API apenas mostra.
// Uso: WFE_DATABASE_URL=... node src/app/world/pace.ts --universe ID [--day-minutes N [--kickoffs M[,M...]] [--lineups M] [--speed 1|2|4|8] [--starts-at ISO] | --pause | --resume]
// Minutos contados do começo do dia. Sem mais nada além de --universe, mostra o ritmo atual.
import { parseArgs } from 'node:util';
import { audit } from '../../platform/audit.ts';
import { connect, inTx, migrate, type Db } from '../../platform/db.ts';
import { paceOf, pausePace, setPace, SPEEDS, type PaceSettings, type PaceView } from '../../modules/world/contract.ts';

const USAGE = 'uso: --universe ID [--day-minutes N [--kickoffs M[,M...]] [--lineups M] [--speed 1|2|4|8] [--starts-at ISO] | --pause | --resume]';
/** Sem horário no pedido, a partida começa a um terço do dia. As escalações fecham um minuto antes da primeira. */
export function settings(v: { dayMinutes: string; kickoffs?: string | undefined; lineups?: string | undefined; speed?: string | undefined }): PaceSettings {
  const minutes = (s: string): number => { const n = Number(s); if (!s.trim() || !(n >= 0 && n <= 10_080)) throw new Error(`minutos inválidos: ${s}`); return Math.round(n * 60); };
  const daySeconds = minutes(v.dayMinutes), speed = SPEEDS.find((s) => String(s) === (v.speed ?? '8'));
  if (!speed) throw new Error('a velocidade é 1, 2, 4 ou 8');
  const kickoffSeconds = v.kickoffs === undefined ? [Math.round(daySeconds / 3)] : v.kickoffs.split(',').map(minutes);
  if (kickoffSeconds.length > 4 || kickoffSeconds.some((k, i) => i > 0 && k <= kickoffSeconds[i - 1]!)) throw new Error('até quatro horários, em ordem crescente');
  const lineupSeconds = v.lineups === undefined ? Math.max(0, kickoffSeconds[0]! - 60) : minutes(v.lineups);
  if (lineupSeconds > kickoffSeconds[0]!) throw new Error('as escalações fecham antes da primeira partida');
  // Sem isto o dia fecharia sempre atrasado, e os horários anunciados seriam mentira.
  const length = 5400 / speed, fits = kickoffSeconds.at(-1)! + length;
  if (fits > daySeconds) throw new Error(`uma partida de 90 minutos leva ${length / 60} minutos na velocidade ${speed}: o último horário acabaria no minuto ${fits / 60}, depois do fim do dia`);
  return { daySeconds, lineupSeconds, kickoffSeconds, speed };
}

const save = (db: Db, universeId: string, detail: Record<string, unknown>, work: Parameters<typeof inTx<void>>[1]): Promise<void> =>
  inTx(db, async (tx) => { await work(tx); await audit(tx, null, 'world.pace', `universe:${universeId}`, detail); });

const show = (v: PaceView | undefined): string => (!v ? 'sem ritmo: só anda por comando' : [
  `${v.paused ? 'pausado; ' : ''}um dia a cada ${v.daySeconds / 60} min, partidas ao vivo a ${v.speed}x`,
  ...(v.paused ? [] : [`escalações de ${v.lineups.day} fecham às ${v.lineups.closeAt}`, `partidas ao vivo do dia corrente: ${v.kickoffsAt.join(', ')}`, `o dia fecha às ${v.nextCloseAt}`]),
].join('\n'));

if (import.meta.main) {
  let db: Db | undefined;
  try {
    const s = { type: 'string' } as const, b = { type: 'boolean' } as const;
    const { values: v } = parseArgs({ options: { universe: s, 'day-minutes': s, kickoffs: s, lineups: s, speed: s, 'starts-at': s, pause: b, resume: b } });
    const url = process.env['WFE_DATABASE_URL'], id = v.universe, day = v['day-minutes'], startsAt = v['starts-at'] === undefined ? undefined : new Date(v['starts-at']);
    if (!url || !id || !/^[1-9]\d{0,17}$/.test(id) || [day, v.pause, v.resume].filter(Boolean).length > 1 || (!day && (v.kickoffs ?? v.lineups ?? v.speed ?? startsAt) !== undefined)) throw new Error(USAGE);
    if (startsAt && !(Math.abs(startsAt.getTime() - Date.now()) < 7 * 86_400_000)) throw new Error('--starts-at: uma data ISO a menos de sete dias de agora');
    db = connect(url);
    await migrate(db);
    if (day) { const p = settings({ dayMinutes: day, kickoffs: v.kickoffs, lineups: v.lineups, speed: v.speed }); await save(db, id, { ...p, startsAt }, (tx) => setPace(tx, id, p, startsAt)); }
    if (v.pause || v.resume) await save(db, id, { paused: !!v.pause }, (tx) => pausePace(tx, id, !!v.pause));
    console.log(show((await paceOf(db, [id])).get(id)));
  } catch (e) { console.error((e as Error).message); process.exitCode = 1; } finally { await db?.end(); }
}
