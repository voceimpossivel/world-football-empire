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

const KUWAIT: Published = {
  name: 'Copa do Emir do Kuwait', version: 2027, pools: { principais: 14, preliminar: 4 },
  stages: [tie('preliminar', [{ pool: 'preliminar' }]), tie('oitavas', [{ pool: 'principais' }, winners('preliminar')]), tie('quartas', [winners('oitavas')]), tie('semifinal', [winners('quartas')]), tie('final', [winners('semifinal')])],
  champion: winners('final'), conduct: { yellows: 2, bench: 9 },
  sources: ['https://en.wikipedia.org/w/index.php?oldid=1394279307'],
  simplified: ['participantes da edição de 2025-26, os mesmos todo ano', 'os quatro de menor reputação jogam a fase preliminar, porque a fonte não diz quem folga',
    'jogo único, mando sorteado, prorrogação, amarelos e banco não foram conferidos em fonte', 'o calendário é estimado'],
};

export const NATIONAL_CUPS: Readonly<Record<string, Published>> = { HKG: HONG_KONG, KUW: KUWAIT };

/** Copa com lista de participantes publicada (ids do catálogo). Sem lista, entra a primeira divisão inteira. */
export const NATIONAL_CUP_ENTRANTS: Readonly<Record<string, readonly string[]>> = {
  KUW: ['kuw-sporty', 'kuw-al-shamiya', 'kuw-al-jazeera', 'kuw-fahaheel', 'kuw-al-shabab', 'kuw-al-nasr', 'kuw-yarmouk', 'kuw-al-tadamon', 'kuw-al-jahra', 'kuw-kazma', 'kuw-khaitan', 'kuw-al-salmiya', 'kuw-sulaibikhat', 'kuw-qadsia', 'kuw-burgan', 'kuw-kuwait', 'kuw-al-arabi', 'kuw-al-sahel'],
};
