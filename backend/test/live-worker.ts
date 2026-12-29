// Servidor de partida que anuncia o que mostrou e o que confirmou. O teste o mata no meio.
import { randomUUID } from 'node:crypto';
import { connect } from '../src/platform/db.ts';
import { LiveMatches } from '../src/modules/matches/contract.ts';

const [user] = process.argv.slice(2) as [string];
const say = (s: string) => process.stdout.write(s + '\n');
const live = new LiveMatches(connect(process.env['WFE_DATABASE_URL']!), { speed: 25, leaseMs: 400, checkpointEvery: 500, log: (m) => say(`log ${m}`) });
live.start(50);
let n = 0, shown = -1;
setInterval(() => {
  for (const m of live.running.values()) {
    if (m.last && m.last.tick !== shown) { shown = m.last.tick; say(`shown ${shown} ${m.last.hash}`); }
    if (n++ % 4 === 0) {
      m.submit({ matchId: m.matchId, userId: user, side: 0, clientKey: randomUUID(), type: 1 + (n % 3), a: n % 101 })
        .then((a) => say(`ack ${a.seq}`), () => {});
    }
  }
}, 7);
