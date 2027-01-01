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

/** Empate vai direto aos pênaltis, como diz a fonte. */
const straight = (key: string, from: Source[]): KnockoutStage => ({ key, kind: 'knockout', from, legs: 1, tie: ['penalties'], pairing: 'open', host: 'draw' });
const QATAR: Published = {
  name: 'Copa do Emir do Catar', version: 2027, pools: { principais: 12, preliminar: 8 },
  stages: [straight('preliminar', [{ pool: 'preliminar' }]), straight('oitavas', [{ pool: 'principais' }, winners('preliminar')]), straight('quartas', [winners('oitavas')]), straight('semifinal', [winners('quartas')]), straight('final', [winners('semifinal')])],
  champion: winners('final'), conduct: { yellows: 2, bench: 9 },
  sources: ['https://en.wikipedia.org/w/index.php?oldid=1393115073', 'https://en.wikipedia.org/w/index.php?oldid=1393128440'],
  simplified: ['participantes da edição de 2026, os mesmos todo ano', 'os oito de menor reputação jogam a fase preliminar, porque a fonte diz que a copa vai das oitavas em diante e não diz quem joga antes',
    'o mando é sorteado, e os amarelos e o banco não foram conferidos em fonte', 'o calendário é estimado'],
};

const ANDORRA: Published = {
  name: 'Copa Constitució de Andorra', version: 2027, pools: { principais: 2, preliminar: 12 },
  stages: [straight('preliminar', [{ pool: 'preliminar' }]), straight('quartas', [{ pool: 'principais' }, winners('preliminar')]), straight('semifinal', [winners('quartas')]), straight('final', [winners('semifinal')])],
  champion: winners('final'), conduct: { yellows: 2, bench: 9 },
  sources: ['https://en.wikipedia.org/wiki/2026_Copa_Constituci%C3%B3'],
  simplified: ['participantes e folgas da edição de 2026, os mesmos todo ano', 'jogo único, deduzido de o quadro mostrar um placar por confronto', 'empate vai direto aos pênaltis, sem prorrogação',
    'o mando é sorteado, e os amarelos e o banco não foram conferidos em fonte', 'o calendário é estimado'],
};

export const NATIONAL_CUPS: Readonly<Record<string, Published>> = { HKG: HONG_KONG, KUW: KUWAIT, QAT: QATAR, AND: ANDORRA };

/** Copa com lista de participantes publicada (ids do catálogo). Sem lista, entra a primeira divisão inteira. */
export const NATIONAL_CUP_ENTRANTS: Readonly<Record<string, readonly string[]>> = {
  QAT: ['qat-al-waab', 'qat-lusail', 'qat-al-kharaitiyat', 'qat-al-bidda', 'qat-al-markhiya', 'qat-al-mesaimeer', 'qat-al-sailiya', 'qat-muaither', 'qat-al-duhail', 'qat-al-wakrah', 'qat-al-shamal', 'qat-qatar-sc', 'qat-al-shahaniya', 'qat-al-arabi', 'qat-al-gharafa', 'qat-al-sadd', 'qat-al-rayyan', 'qat-al-khor', 'qat-al-ahli', 'qat-umm-salal'],
  AND: ['and-fc-santa-coloma', 'and-sporting-club-d-escaldes', 'and-ue-santa-coloma', 'and-ce-principat', 'and-inter-club-d-escaldes', 'and-fs-la-massana', 'and-ce-carroi', 'and-ce-casa-de-portugal', 'and-penya-encarnada', 'and-fc-ranger-s', 'and-city-escaldes', 'and-ordino', 'and-atletic-club-d-escaldes', 'and-esperanca'],
  KUW: ['kuw-sporty', 'kuw-al-shamiya', 'kuw-al-jazeera', 'kuw-fahaheel', 'kuw-al-shabab', 'kuw-al-nasr', 'kuw-yarmouk', 'kuw-al-tadamon', 'kuw-al-jahra', 'kuw-kazma', 'kuw-khaitan', 'kuw-al-salmiya', 'kuw-sulaibikhat', 'kuw-qadsia', 'kuw-burgan', 'kuw-kuwait', 'kuw-al-arabi', 'kuw-al-sahel'],
};
