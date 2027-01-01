/**
 * Medida curta dos dirigentes contratáveis (sem banco e sem motor): quantas trocas por temporada, quanto a folha pesa na receita,
 * e o efeito real entre o pior e o melhor dirigente. Clubes da IA também têm dirigentes e trocam (para o mercado girar).
 * Uso: node bench/executives-lab.ts --clubs=1000 --seasons=10 --seed=1
 */
import { EXEC, draftOf, effectsOf, releaseFee, salaryFrom, signingFee, stepEvaluations, unitOf, type Evaluations, type Role, type Traits } from '../src/modules/executives/rules.ts';

// Referência de receita só para medir: faixas de teste, não são produto.
const REF_TEST = [76_000, 15_500, 3_000, 800];
const salaryOf = (tier: number, ev: Evaluations): number => salaryFrom(REF_TEST[tier - 1] ?? 800, ev);


const opt = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const clubs = Number(opt('clubs', '1000')), seasons = Number(opt('seasons', '10')), seed = opt('seed', '1');
const REVENUE = [60_000, 20_000, 5_000, 2_000] as const; // receita anual por faixa, em milhares (escolha do projeto)

interface Exec { name: string; role: Role; traits: Traits; ev: Evaluations; salary: number; monthsLeft: number }
const avg = (e: Evaluations): number => (e.finance + e.negotiation + e.youth + e.fans) / 4;
let nextId = 0;
const makeExec = (role: Role, salt: string, tier: number): Exec => {
  const name = `Dirigente ${Math.floor(unitOf(`${seed}|${salt}|n`) * 1e6)}-${++nextId}`;
  const { traits, ev } = draftOf(seed, role, name, EXEC.medianByTier[tier - 1] ?? 50);
  return { name, role, traits, ev, salary: salaryOf(tier, ev), monthsLeft: 12 * (2 + Math.floor(unitOf(`${name}|c`) * 3)) };
};

let hires = 0, fires = 0, maxPerClubSeason = 0, payrollShares: number[] = [], effectSpread: number[] = [];
const market: Exec[] = [];
const tierOf = (c: number): number => 1 + Math.floor(unitOf(`${seed}|tier|${c}`) * 4) % 4;
for (let i = 0; i < EXEC.marketSize; i++) market.push(makeExec(i % 2 ? 'director' : 'president', `mk${i}`, 2));

const clubsState = Array.from({ length: clubs }, (_, c) => {
  const tier = tierOf(c);
  return { tier, pres: makeExec('president', `p${c}`, tier), dir: makeExec('director', `d${c}`, tier) };
});

for (let s = 0; s < seasons; s++) {
  const perClub = new Array<number>(clubs).fill(0);
  for (let m = 0; m < 12; m++) {
    for (let c = 0; c < clubsState.length; c++) {
      const club = clubsState[c]!;
      for (const key of ['pres', 'dir'] as const) {
        const e = club[key];
        e.ev = stepEvaluations(e.ev);
        e.monthsLeft--;
        if (e.monthsLeft > 0) continue;
        // Contrato acabou: renova ou troca pelo melhor visível do mercado do mesmo cargo.
        const best = market.filter((x) => x.role === e.role).sort((a, b) => avg(b.ev) - avg(a.ev))[0];
        if (best && avg(best.ev) > avg(e.ev) + 5 && best.salary * 2 <= REVENUE[club!.tier - 1]! * 0.12) {
          market.splice(market.indexOf(best), 1);
          market.push(makeExec(e.role, `mk-${s}-${m}-${c}`, club.tier));
          club[key] = best; best.monthsLeft = 24; hires++; fires++; perClub[c] = (perClub[c] ?? 0) + 1;
        } else {
          e.monthsLeft = 12 * 2;
        }
      }
    }
    // Mercado gira: um dirigente novo a cada trimestre.
    if (m % 3 === 2) { market.shift(); market.push(makeExec(m % 2 ? 'director' : 'president', `g${s}-${m}`, 2)); }
  }
  maxPerClubSeason = Math.max(maxPerClubSeason, ...perClub);
  for (let c = 0; c < clubsState.length; c++) {
    const club = clubsState[c]!;
    const revenue = REVENUE[club!.tier - 1]!;
    payrollShares.push((club.pres.salary + club.dir.salary) / revenue);
    const f = effectsOf(club.dir.ev), p = effectsOf(club.pres.ev);
    effectSpread.push(Math.abs(f.sponsor - p.sponsor));
  }
}

const sorted = [...payrollShares].sort((a, b) => a - b);
const pct = (q: number): number => (sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0) * 100;
console.log(JSON.stringify({
  clubs, seasons,
  changesPerClubSeason: +(hires / clubs / seasons).toFixed(2),
  maxChangesOneClubOneSeason: maxPerClubSeason,
  payrollPctOfRevenue: { median: +pct(0.5).toFixed(2), p95: +pct(0.95).toFixed(2) },
  sponsorEffectSpreadPct: +(Math.max(...effectSpread) * 100).toFixed(2),
  exampleReleaseFee: releaseFee(clubsState[0]!.dir.salary, 12),
  exampleSigningFee: signingFee(clubsState[0]!.dir.salary),
}, null, 2));
