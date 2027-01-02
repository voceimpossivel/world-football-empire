/**
 * O vestiário medido em temporadas jogadas: quantos reclamam, pedem para sair e brigam em clubes de pessoa que ninguém administra, o pior caso.
 * Uso: node bench/unrest-lab.ts [--worlds=2] [--seasons=1] [--seed=11] [--clubs=8] [--people=6] [--real]
 * Sem --real, os placares vêm do motor simplificado dos testes: rápido, e basta para minutos, propostas e salários, que são o que move a queixa.
 */
import { fileURLToPath } from 'node:url';
import type { TestContext } from 'node:test';
const opt = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
if (!process.argv.includes('--real')) process.env['WFE_MATCH_RUNNER'] = fileURLToPath(new URL('../test/fake-engine.mjs', import.meta.url));
const { smallUniverse } = await import('../src/app/universe/generate.ts'), { advanceDay } = await import('../src/app/world/clock.ts'), { foundUniverse } = await import('../src/app/world/found.ts');
const room = await import('../src/app/dressing-room.ts');
const { connect, migrate } = await import('../src/platform/db.ts'), { cluster } = await import('../test/cluster.ts');

const worlds = Number(opt('worlds', '2')), seasons = Number(opt('seasons', '1')), seed = Number(opt('seed', '11')), people = Number(opt('people', '6'));
// --press: alguém aperta todo botão que aparece, toda semana. Se isso resolvesse tudo, os botões estariam fortes demais.
const press = process.argv.includes('--press');
const config = { ...smallUniverse, countries: 1, confederations: 1, clubsPerDivision: Number(opt('clubs', '8')), squads: { men_first: 24, men_u20: 20, men_u17: 20 } };
const cleanups: (() => unknown)[] = [];
const server = await cluster({ after: (f: () => unknown) => { cleanups.unshift(f); } } as unknown as TestContext), db = connect(server.url);
try {
  await migrate(db);
  await db.query('ALTER SYSTEM SET synchronous_commit = off'); await db.query('SELECT pg_reload_conf()');
  const began = performance.now();
  const us = await Promise.all(Array.from({ length: worlds }, async (_, w) => {
    const u = (await foundUniverse(db, config, seed + w)).universeId;
    await db.query(`UPDATE clubs.club SET control = 'human' WHERE id IN (SELECT id FROM (SELECT id, row_number() OVER (ORDER BY reputation DESC, name) n, count(*) OVER () c FROM clubs.club WHERE universe_id = $1) x WHERE (n - 1) % greatest(1, c / $2) = 0 LIMIT $2)`, [u, people]);
    const year = Number((await db.query<{ y: string }>('SELECT left(current_day::text, 4) y FROM world.universe WHERE id = $1', [u])).rows[0]!.y);
    const bosses: [string, string][] = [];
    const raise = process.argv.includes('--raise');
    if (press || raise) for (const [i, c] of (await db.query<{ id: string }>(`SELECT id FROM clubs.club WHERE universe_id = $1 AND control = 'human' ORDER BY name`, [u])).rows.entries()) {
      const who = (await db.query<{ id: string }>(`INSERT INTO identity.app_user (handle) VALUES ($1) RETURNING id`, [`medida-${w}-${i}`])).rows[0]!.id;
      await db.query(`INSERT INTO permissions.club_role (user_id, club_id, role) VALUES ($1,$2,'owner')`, [who, c.id]);
      bosses.push([who, c.id]);
    }
    const WIN = process.argv.includes('--window') && w === 0 && bosses.length > 0;
    // Clube do meio: o de reputação mais perto de 60, um clube médio de pessoa.
    const mid = WIN ? (await db.query<{ u: string; c: string; r: number }>(`SELECT c.id c, c.id::text u, c.reputation::int r FROM clubs.club c WHERE c.id = ANY($1::bigint[]) ORDER BY abs(c.reputation - 60), c.id LIMIT 1`, [bosses.map((b) => b[1])])).rows[0] : undefined;
    const bossOf = mid ? bosses.find((b) => b[1] === mid.c) : undefined;
    let probed = false;
    const probe = async (): Promise<void> => {
      const { transferTargets, proposeTransfer } = await import('../src/app/transfers.ts');
      const who = bossOf![0], club = mid!.c, mine = mid!.r;
      const looks: unknown[] = [], stars: unknown[] = [];
      for (const position of ['GK', 'CB', 'LB', 'RB', 'DM', 'CM', 'AM', 'LW', 'RW', 'ST'] as const) {
        const page = await transferTargets(db, who, club, { position } as never);
        for (const p of page.players) {
          if (p.why === 'ambition' || p.listed) looks.push({ nome: p.name, idade: p.age, posicao: p.position, nivel: p.level, clube: p.club.name, motivo: p.why, a_venda: p.listed, por_que_a_venda: p.listedWhy, pedida: p.guideWageCentsMonth, taxa: p.guideFeeCents, interesse: p.interest });
          const rep = (await db.query<{ r: number }>('SELECT reputation::int r FROM clubs.club WHERE id = $1', [p.club.id])).rows[0]!.r;
          if (p.level.high >= 80 && rep > mine + 5 && !stars.some((x) => (x as { posicao: string }).posicao === p.position) && stars.length < 5) {
            let resposta: unknown;
            try { const view = await proposeTransfer(db, who, club, { playerId: p.id, feeCents: p.guideFeeCents, wageCentsMonth: p.guideWageCentsMonth, seasons: 3, category: 'men_first' } as never); resposta = { estado: view.state, atleta: view.athlete }; }
            catch (e) { resposta = { erro: String((e as Error).message).slice(0, 120) }; }
            stars.push({ nome: p.name, idade: p.age, posicao: p.position, nivel: p.level, clube: p.club.name, reputacao_clube: rep, reputacao_meu: mine, interesse: p.interest, motivo: p.why, cabe_na_folha: p.fitsPayroll, pedida: p.guideWageCentsMonth, taxa: p.guideFeeCents, proposta: resposta });
          }
        }
      }
      console.log('ESTRELAS ' + JSON.stringify(stars));
      console.log('JANELA ' + JSON.stringify(looks));
    };
    // Renovação: três atletas de contrato quase no fim, um com interesse de clube maior; a resposta e o que mudaria.
    const RENEW = process.argv.includes('--renew') && w === 0 && bosses.length > 0;
    const renewMid = RENEW ? bosses[0]![1] : '';
    const renewWho = RENEW ? bosses[0]![0] : '';
    let renewed = false;
    const renewIds: string[] = [];
    const renewProbe = async (): Promise<void> => {
      const { clubContracts, renewContract } = await import('../src/app/contracts.ts');
      let club = renewMid, who = renewWho;
      for (const [b, cl] of bosses) { const t = await clubContracts(db, b, cl) as unknown as { contracts: { suitors: unknown[]; endsOn: string; renewal: unknown }[] }; if (t.contracts.some((c) => c.suitors.length > 0 && c.renewal !== null && c.endsOn <= `${year + 1}-04-01`)) { club = cl; who = b; break; } }
      const cc = await clubContracts(db, who, club) as unknown as { contracts: { contractId: string; player: { id: string; name: string }; endsOn: string; wageCentsMonth: string; renewal: { wageCentsMonth: string; seasons: number } | null; will: string | null; willReason: string | null; suitors: { name: string }[] }[] };
      const soon = cc.contracts.filter((c) => c.renewal !== null && c.endsOn <= `${year + 1}-04-01`);
      const pick = [soon.find((c) => c.suitors.length > 0), soon.find((c) => c.will === 'stays' && c !== undefined), soon.find((c) => c.will !== 'stays' && c.will !== null)].filter((x): x is NonNullable<typeof x> => !!x && x !== undefined);
      const uniq = [...new Map(pick.map((c) => [c.contractId, c])).values()].slice(0, 3);
      const out: unknown[] = [];
      for (const c of uniq) {
        renewIds.push(c.player.id);
        const why = { nome: c.player.name, termina: c.endsOn, salario_atual: c.wageCentsMonth, pedida_min: c.renewal!.wageCentsMonth, temporadas: c.renewal!.seasons, disposicao: c.will, motivo_disposicao: c.willReason, interesse_de: c.suitors.map((x) => x.name) };
        let resposta: unknown;
        const abaixo = String(Math.floor(Number(c.renewal!.wageCentsMonth) * 0.8));
        try { const r = await renewContract(db, who, club, c.player.id, { contractId: c.contractId, wageCentsMonth: abaixo, seasons: c.renewal!.seasons } as never); resposta = { oferta: abaixo, ...r }; }
        catch (e) { resposta = { erro: String((e as Error).message).slice(0, 120) }; }
        out.push({ ...why, clube: club, resposta, player_id: c.player.id });
      }
      console.log('RENOVA ' + JSON.stringify(out));
    };
    for (let closed = ''; closed !== `${year + seasons - 1}-12-31`;) {
      closed = (await advanceDay(db, u, { parallel: 1 })).closedDay;
      if (RENEW && !renewed && closed >= `${year}-04-01`) { renewed = true; await renewProbe(); }
      if (WIN && !probed && bossOf) { const { transferTargets } = await import('../src/app/transfers.ts'); if ((await transferTargets(db, bossOf[0], mid!.c, { position: 'ST' } as never)).window) { probed = true; await probe(); } }
      if (new Date(`${closed}T00:00:00Z`).getUTCDay() !== 1) continue;
      if (false) console.error('dia', closed, 'pedidos', (await db.query(`SELECT r.club_id, r.player_id, r.made_on::text, u.stage, u.week::text FROM squad.raise_request r LEFT JOIN squad.unrest u ON u.club_id=r.club_id AND u.player_id=r.player_id WHERE r.universe_id=$1 LIMIT 5`, [u])).rows.length, bosses.length);
      for (const [who, club] of bosses) {
        const view = await room.dressingRoom(db, who, club);
        if (press) for (const p of view.players) if (p.canPromise) await room.promiseGames(db, who, club, p.player.id).catch(() => {});
        for (const r of (await db.query<{ pid: string }>(`SELECT DISTINCT r.player_id pid FROM squad.raise_request r JOIN squad.unrest u ON u.club_id = r.club_id AND u.player_id = r.player_id AND u.week = (SELECT max(week) FROM squad.unrest WHERE club_id = r.club_id) WHERE r.club_id = $1 AND u.stage IN ('complains','wants_out') AND r.made_on > $2::date - 60`, [club, closed])).rows)
          await room.promiseRaiseFor(db, who, club, r.pid, 60).catch((e: unknown) => { if (process.env.WFE_DBG) console.error("promessa:", String((e as Error).message).slice(0, 160)); });
        if (press) for (const o of view.outbursts) if (o.fineCents) await room.fineOutburst(db, who, club, o.player.id, o.on, o.fineCents).catch(() => {});
      }
    }
    if (RENEW && renewIds.length) {
      const fim = (await db.query<{ d: string }>('SELECT current_day::text d FROM world.universe WHERE id = $1', [u])).rows[0]!.d;
      const depois = (await db.query(`SELECT pl.full_name nome, c.club_id clube, lower(c.period)::text desde, upper(c.period)::text ate, (SELECT count(*)::int FROM transfers.negotiation n WHERE n.player_id = pl.id AND n.state = 'open') negociacoes_abertas FROM players.player pl LEFT JOIN contracts.contract c ON c.player_id = pl.id AND c.universe_id = $1 AND c.period @> $3::date WHERE pl.id = ANY($2::bigint[])`, [u, renewIds, fim])).rows;
      console.log('SAIDA ' + JSON.stringify({ fim, depois }));
    }
    return u;
  }));
  const rows = async (sql: string) => (await db.query<Record<string, unknown>>(sql, [us])).rows;
  console.log(JSON.stringify({
    segundos: Math.round((performance.now() - began) / 1000), clubes: worlds * people, temporadas: seasons,
    "por mês, em média por clube": await rows(`WITH h AS (SELECT id FROM clubs.club WHERE universe_id = ANY($1) AND control = 'human'), w AS (SELECT DISTINCT week FROM squad.unrest WHERE universe_id = ANY($1))
      SELECT to_char(w.week, 'YYYY-MM') "mês", round(avg(x.any), 1)::float8 "com queixa", round(avg(x.c), 2)::float8 reclamam, round(avg(x.o), 2)::float8 "querem sair", max(x.o)::int "máx" FROM w CROSS JOIN h
      CROSS JOIN LATERAL (SELECT count(*) "any", count(*) FILTER (WHERE stage = 'complains') c, count(*) FILTER (WHERE stage = 'wants_out') o FROM squad.unrest r WHERE r.club_id = h.id AND r.week = w.week) x GROUP BY 1 ORDER BY 1`),
    "motivo principal": await rows(`SELECT stage, coalesce(causes[1], '-') motivo, count(DISTINCT (club_id, player_id))::int atletas FROM squad.unrest WHERE universe_id = ANY($1) AND stage <> 'calm' GROUP BY 1, 2 ORDER BY 1, 3 DESC`),
    "à venda na IA, por país (no fim)": await rows(`WITH last AS (SELECT DISTINCT ON (l.club_id, l.player_id) l.club_id, l.player_id, l.listed FROM transfers.listing l JOIN clubs.club c ON c.id = l.club_id WHERE l.universe_id = ANY($1) AND c.control = 'ai' ORDER BY l.club_id, l.player_id, l.id DESC)
      SELECT k.name pais, count(*) FILTER (WHERE last.listed)::int listados, count(DISTINCT c.id)::int clubes FROM clubs.club c JOIN world.country k ON k.id = c.country_id LEFT JOIN last ON last.club_id = c.id WHERE c.universe_id = ANY($1) AND c.control = 'ai' GROUP BY 1 ORDER BY 2 DESC LIMIT 8`),
    "transferências entre clubes da IA": await rows(`SELECT count(*)::int transferencias FROM transfers.transfer t JOIN clubs.club a ON a.id = t.from_club_id JOIN clubs.club b ON b.id = t.to_club_id WHERE t.universe_id = ANY($1) AND a.control = 'ai' AND b.control = 'ai'`),
    "promessas de aumento feitas": await rows(`SELECT count(*)::int promessas, count(DISTINCT (club_id, player_id))::int atletas FROM squad.raise_promise WHERE universe_id = ANY($1)`),
    "por clube": await rows(`SELECT c.reputation::int fama, (SELECT count(DISTINCT player_id) FROM squad.unrest r WHERE r.club_id = c.id AND stage <> 'calm')::int reclamaram, (SELECT count(DISTINCT player_id) FROM squad.unrest r WHERE r.club_id = c.id AND stage = 'wants_out')::int "pediram para sair",
      (SELECT count(*) FROM squad.quarrel q WHERE q.club_id = c.id AND other_id IS NOT NULL)::int "brigas entre atletas", (SELECT count(*) FROM squad.quarrel q WHERE q.club_id = c.id AND other_id IS NULL)::int "com o treinador" ,
      (SELECT count(*)::int FROM squad.outburst b WHERE b.club_id = c.id AND kind = 'slack') "treinos ruins", (SELECT count(*)::int FROM squad.outburst b WHERE b.club_id = c.id AND kind = 'statement') "declarações",
      (SELECT count(*)::int FROM squad.raise_request p WHERE p.club_id = c.id) "pedidos de aumento", (SELECT count(*)::int FROM squad.raise_request p WHERE p.club_id = c.id AND reason = 'loyal') "para ficar" FROM clubs.club c WHERE c.universe_id = ANY($1) AND control = 'human' ORDER BY 1 DESC`),
  }, null, 0).replaceAll('},{', '},\n {').replaceAll('],"', '],\n"'));
} finally { await db.end(); for (const c of cleanups) await c(); }
