import type { Tx } from '../../platform/db.ts';
import { raisePromisesOf, raisePromiseBroken, type RaisePromise, DISCIPLINE, exitPromisesOf, grow, outburstFinesOf, playPromisesOf, openRaise, OUTBURST, outburstsOf, LOYAL, LEADER, satisfied, raiseAsk, RAISE, raisesOf, recordOutburst, recordRaise, promisesOf, quarrelChance, quarrelsOf, recordQuarrel, recordUnrest, sidelinedOn, unrestOf, UNREST } from '../../modules/squad/contract.ts';
import { talksOf } from '../../modules/squad/contract.ts';
import { placeProgressOf } from '../../modules/squad/place.ts';
import { Rng } from '../universe/rng.ts';
import { patience, stance } from './ambition.ts';
import { candidates, type Candidate } from './lineup.ts';
import { pledgeKey, pledgesProgress } from './pledges.ts';
import { reinforcementsOf } from './reinforcement.ts';
import { marketClubs, marketPlayers } from './market.ts';
import { usualWage } from './market-rules.ts';
import { moraleOn } from './morale.ts';
import { compareText } from './season-plan.ts';

/**
 * O vestiário, uma vez por semana, no profissional masculino dos clubes de pessoas. Primeiro cada atleta refaz a queixa dele; depois se sorteia, por nomes, se houve
 * briga. Quem está lesionado não reclama nem briga nesta semana, mas a queixa que tinha continua. Clube da IA não passa por aqui: os atletas dele já saem pela ambição.
 */
export async function unrestDay(tx: Tx, u: { id: string; day: string; seed: string }): Promise<{ felt: number; out: number; quarrels: number; outbursts: number; raises: number }> {
  const done = { felt: 0, out: 0, quarrels: 0, outbursts: 0, raises: 0 };
  if (new Date(`${u.day}T00:00:00Z`).getUTCDay() !== 1) return done;
  const all = await marketClubs(tx, u.id, false), clubs = [...all.values()].filter((c) => c.control === 'human' && c.teams.has('men_first')).sort((a, b) => compareText(a.name, b.name));
  if (!clubs.length) return done;
  const ids = clubs.map((c) => c.id), teams = clubs.map((c) => c.teams.get('men_first')!), year = Number(u.day.slice(0, 4));
  const squads = await candidates(tx, teams, u.day), morale = await moraleOn(tx, squads, u.day), players = await marketPlayers(tx, u.id, u.day, null, ids);
  const at = (l: readonly { clubId: string; playerId: string }[]) => new Map(l.map((x) => [`${x.clubId}/${x.playerId}`, x])) as Map<string, never>;
  const before: Map<string, Awaited<ReturnType<typeof unrestOf>>[number]> = at(await unrestOf(tx, ids, u.day)), raises: Map<string, RaisePromise> = at(await raisePromisesOf(tx, ids, u.day)), exits: Map<string, Awaited<ReturnType<typeof exitPromisesOf>>[number]> = at(await exitPromisesOf(tx, ids, u.day));
  const aside: Map<string, Awaited<ReturnType<typeof sidelinedOn>>[number]> = at(await sidelinedOn(tx, ids, u.day)), promises = new Map((await promisesOf(tx, teams, u.day)).map((p) => [`${p.teamId}/${p.playerId}`, p])), place = await placeProgressOf(tx, (await promisesOf(tx, teams, u.day)).filter((p) => ['key', 'regular'].includes(p.role)).map((p) => ({ teamId: p.teamId, playerId: p.playerId, madeOn: p.madeOn })), u.day);
  // Proposta de clube maior que uma pessoa recusou; a mais nova de cada atleta.
  const refused = new Map((await tx.query<{ key: string; days: number }>(
    `SELECT n.seller_club_id || '/' || n.player_id "key", min($2::date - m.made_on)::int days FROM transfers.move m JOIN transfers.negotiation n ON n.id = m.negotiation_id
     JOIN clubs.club s ON s.id = n.seller_club_id JOIN clubs.club b ON b.id = n.buyer_club_id
     WHERE n.seller_club_id = ANY($1::bigint[]) AND m.kind = 'reject' AND m.side = 'seller' AND m.control = 'human' AND m.made_on BETWEEN $2::date - 56 AND $2::date AND b.reputation >= s.reputation + 4 GROUP BY 1`, [ids, u.day])).rows.map((r) => [r.key, r.days]));
  const pledged = await playPromisesOf(tx, ids, u.day), pledges = await pledgesProgress(tx, pledged, u.day), fines = await outburstFinesOf(tx, ids, u.day);
  const recent = await quarrelsOf(tx, ids, u.day, 7), bursts = await outburstsOf(tx, ids, u.day, OUTBURST.statementEvery), asked = await raisesOf(tx, ids, u.day, RAISE.every);
  const talked = new Set((await talksOf(tx, teams, u.day, OUTBURST.talked)).map((x) => `${x.teamId}/${x.playerId}`));
  for (const c of clubs) {
    const team = c.teams.get('men_first')!, squad = players.filter((p) => p.clubId === c.id), men = squad.filter((p) => p.category === 'men_first').sort((a, b) => compareText(a.key, b.key)), stages = new Map<string, string>();
    // Estrela do elenco é relativa ao clube: as três melhores, ou 5 pontos acima da média dos 11 titulares.
    const ranked = [...men].sort((x, y) => y.level - x.level), XI = ranked.slice(0, 11), avg = XI.reduce((n, p) => n + p.level, 0) / Math.max(1, XI.length), stars = new Set(ranked.filter((p, i) => i < 3 || p.level >= avg + 5).map((p) => p.id));
    const top = men.reduce((n, p) => Math.max(n, p.wage), 0), signings = await reinforcementsOf(tx, c.id, u.day, squad);
    // A oferta de ficar não ocupa o lugar de um pedido do empresário.
    let waiting = asked.filter((r) => r.clubId === c.id && openRaise(r) && r.reason !== 'loyal').length, spoke = bursts.some((b) => b.clubId === c.id && b.kind === 'statement' && b.days < 7);
    // Quem não responde não pode levar um pedido e um incidente toda semana: há um intervalo por clube.
    let pestered = asked.some((r) => r.clubId === c.id && r.days < RAISE.apart && r.reason !== 'loyal'), flared = bursts.some((b) => b.clubId === c.id && b.days < OUTBURST.apart);
    // Do grupo da semana passada: quem está satisfeito e tem perfil de líder segura o vestiário.
    const led = men.some((p) => { const m = morale.mood(team, p.id); return !!m && (morale.leadership(team, p.id) ?? 0) >= LEADER.min && satisfied(m, before.get(`${c.id}/${p.id}`)?.stage ?? 'calm'); });
    for (const p of men) {
      const key = `${c.id}/${p.id}`, mood = morale.mood(team, p.id), was = before.get(key) ?? null, exit = exits.get(key), promise = promises.get(`${team}/${p.id}`);
      if (!mood) { if (was) await recordUnrest(tx, { ...was, universeId: u.id, week: u.day }); continue; }
      // Quem ofereceu ficar não cobra: recusar ou deixar passar não magoa.
      const denied = asked.find((r) => r.clubId === c.id && r.playerId === p.id && !openRaise(r) && r.reason !== 'loyal'), paid = p.wage / usualWage(squad, 'men_first', p.level, p.seasonAge);
      const pledge = pledges.get(pledgeKey(c.id, p.id)), fined = fines.find((f) => f.clubId === c.id && f.playerId === p.id);
      const now = grow(was, {
        // Vencido o prazo sem a meta, a promessa fica quebrada por um tempo, mesmo que ele não esperasse muito.
        // Reforço prometido e não trazido conta como promessa quebrada.
        play: signings.get(p.id) === 'broken' ? 'broken' : !pledge ? null : pledge.until >= u.day ? 'waiting' : pledge.played < pledge.need && Date.parse(u.day) - Date.parse(pledge.until) < UNREST.play.brokenDays * 86_400_000 ? 'broken' : null,
        finedDays: fined && !fined.worked ? fined.days : null,
        promiseBreach: place.get(`${team}:${p.id}`)?.breach ?? 0, star: stars.has(p.id), raiseBroken: !!raises.get(key) && raisePromiseBroken(raises.get(key)!, p.wage, u.day), gap: mood.expected - mood.share, games: mood.games, promisedDays: promise && ['key', 'regular'].includes(promise.role) ? promise.days : null, offerDays: refused.get(key) ?? null,
        paid, raiseDays: denied && !denied.accepted ? Math.max(0, denied.days - (denied.answeredOn ? 0 : RAISE.answer)) : null, ambition: stance(u.seed, year, p, c).reason === 'ambition', sidelined: aside.has(key),
        exit: exit ? (exit.until > u.day ? 'waiting' : 'broken') : null, calm: patience(u.seed, year, p.key), led,
      });
      // O empresário aproveita a valorização ou a proposta de fora, uma vez a cada meio ano. Perto da virada ninguém pede.
      // Sem motivo de dinheiro, o titular satisfeito com contrato acabando oferece ficar. Quem sonha com clube maior não faz isso.
      const loyal = paid >= UNREST.underpaid && paid <= RAISE.over && Number(p.until.slice(0, 4)) <= year + 1 && p.age >= LOYAL.ages[0] && p.age <= LOYAL.ages[1]
        && satisfied(mood, now.stage) && stance(u.seed, year, p, c).reason !== 'ambition';
      const reason = paid < RAISE.valued ? 'valued' as const : refused.has(key) ? 'offer' as const : loyal ? 'loyal' as const : null;
      if (reason && (reason === 'loyal' || (!pestered && waiting < RAISE.open)) && p.age >= 18 && u.day.slice(5) < '12-01' && now.stage !== 'wants_out' && !asked.some((r) => r.clubId === c.id && r.playerId === p.id)
        && new Rng(`${u.seed}/raise/${u.day}/${p.key}`).chance(reason === 'loyal' ? LOYAL.chance : RAISE.chance)) {
        const wage = raiseAsk(reason, p.wage, usualWage(squad, 'men_first', p.level, p.seasonAge), top);
        await recordRaise(tx, { universeId: u.id, clubId: c.id, playerId: p.id, on: u.day, reason, wageCentsMonth: String(wage) });
        done.raises++; if (reason !== 'loyal') { waiting++; pestered = true; }
      }
      if (!now.heat) continue;
      await recordUnrest(tx, { universeId: u.id, clubId: c.id, playerId: p.id, week: u.day, ...now });
      stages.set(p.id, now.stage);
      done.felt++; if (now.stage === 'wants_out') done.out++;
      // Quem pediu para sair e não tem a saída prometida nem está afastado pode forçar: treina mal ou fala à imprensa.
      if (now.stage !== 'wants_out' || flared || aside.has(key) || (exit && exit.until > u.day) || (fined?.worked && fined.days < DISCIPLINE.quiet) || bursts.some((b) => b.clubId === c.id && b.playerId === p.id)) continue;
      const rng = new Rng(`${u.seed}/outburst/${u.day}/${p.key}`);
      if (!rng.chance(OUTBURST.chance * (1.5 - patience(u.seed, year, p.key)) * (talked.has(`${team}/${p.id}`) ? .5 : 1))) continue;
      const kind = !spoke && !bursts.some((b) => b.playerId === p.id && b.kind === 'statement') && rng.chance(OUTBURST.statement) ? 'statement' as const : 'slack' as const;
      await recordOutburst(tx, { universeId: u.id, clubId: c.id, playerId: p.id, on: u.day, kind });
      spoke ||= kind === 'statement'; done.outbursts++; flared = true;
    }
    // Uma briga por vez: na semana seguinte a outra, ninguém se atreve.
    if (recent.some((q) => q.clubId === c.id)) continue;
    const fit = new Map(squads.get(team)!.map((x) => [x.playerId, x])), here = men.filter((p) => fit.has(p.id) && p.age >= 18 && !aside.has(`${c.id}/${p.id}`)), captain = morale.captain(team);
    const count = (s: string): number => [...stages.values()].filter((x) => x === s).length, mood = here.length ? morale.mood(team, here[0]!.id)! : null;
    const rng = new Rng(`${u.seed}/quarrel/${u.day}/${c.name}`);
    if (!mood || here.length < 2 || !rng.chance(quarrelChance(mood.team + mood.captain, count('wants_out'), count('complains'), captain?.leadership ?? 0))) continue;
    // Quem perde a calma mais fácil e quem está de moral baixa se envolve mais.
    const pick = (from: typeof here) => {
      const w = from.map((p) => (110 - fit.get(p.id)!.skills.composure) * (1 - .8 * morale.of(team, p.id)));
      let x = rng.unit() * w.reduce((a, b) => a + b, 0);
      return from[Math.max(0, w.findIndex((n) => (x -= n) < 0))]!;
    };
    const rebels = here.filter((p) => stages.get(p.id) === 'wants_out'), coach = rebels.length > 0 && rng.chance(.5), one = pick(coach ? rebels : here);
    await recordQuarrel(tx, { universeId: u.id, clubId: c.id, playerId: one.id, otherId: coach ? null : pick(here.filter((p) => p !== one)).id, on: u.day });
    done.quarrels++;
  }
  return done;
}

/** Quem a pessoa afastou, por equipe do profissional. Se o time ficaria sem gente para jogar, com um goleiro reserva e gente no banco, ninguém fica de fora. */
export async function benchedByClub(tx: Tx, squads: ReadonlyMap<string, readonly Candidate[]>, day: string): Promise<Map<string, ReadonlySet<string>>> {
  const teams = (await tx.query<{ id: string; club: string }>(`SELECT id, club_id club FROM clubs.team WHERE id = ANY($1::bigint[]) AND category = 'men_first' AND club_id IS NOT NULL`, [[...squads.keys()]])).rows;
  const aside = await sidelinedOn(tx, teams.map((t) => t.club), day), out = new Map<string, ReadonlySet<string>>();
  for (const t of teams) {
    const ids = new Set(aside.filter((a) => a.clubId === t.club).map((a) => a.playerId));
    if (!ids.size) continue;
    const left = squads.get(t.id)!.filter((c) => !ids.has(c.playerId));
    if (left.length >= 16 && left.some((c) => c.position === 'GK')) out.set(t.id, ids);
  }
  return out;
}
