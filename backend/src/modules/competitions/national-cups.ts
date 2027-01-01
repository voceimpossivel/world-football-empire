import type { Published } from './regulations.ts';
import type { KnockoutStage, Source } from './tournament.ts';

/** Copas nacionais dos países ligados um a um, quando quem entra na vida real é o mesmo que o jogo tem. */
const winners = (stage: string): Source => ({ stage, take: 'winners' });
const tie = (key: string, from: Source[]): KnockoutStage => ({ key, kind: 'knockout', from, legs: 1, tie: ['penalties'], extraTime: true, pairing: 'open', host: 'draw' });

const HONG_KONG: Published = {
  name: 'FA Cup de Hong Kong', version: 2027, pools: { principais: 5, preliminar: 6 },
  stages: [tie('preliminar', [{ pool: 'preliminar' }]), tie('quartas', [{ pool: 'principais' }, winners('preliminar')]), tie('semifinal', [winners('quartas')]), tie('final', [winners('semifinal')])],
  champion: winners('final'), conduct: { yellows: 2, bench: 9 },
  sources: ['https://en.wikipedia.org/w/index.php?oldid=1393114730'],
  simplified: ['os cinco de maior reputação entram direto nas quartas, porque a fonte não diz quem folga na primeira fase', 'o mando é sorteado, e a prorrogação, os amarelos e o banco não foram conferidos em fonte',
    'o calendário é estimado', 'a vaga do campeão na AFC Challenge League não é dada'],
};

export const NATIONAL_CUPS: Readonly<Record<string, Published>> = { HKG: HONG_KONG };
