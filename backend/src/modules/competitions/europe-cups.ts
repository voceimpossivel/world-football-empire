import type { Published } from './regulations.ts';
import type { Conduct, KnockoutStage, Source } from './tournament.ts';

/**
 * Copas nacionais dos países em que a temporada atravessa o ano: os da Europa, Arábia Saudita, Egito e Argélia. Cada uma tem duas versões: `now`, só com as fases que faltavam em 30/12/2026, com os confrontos
 * reais já sorteados, e `next`, da temporada seguinte em diante, para os clubes que existem no jogo.
 */
const pool = (name: string): Source => ({ pool: name }), winners = (stage: string): Source => ({ stage, take: 'winners' }), losers = (stage: string): Source => ({ stage, take: 'losers' });
type More = Partial<Omit<KnockoutStage, 'key' | 'kind' | 'from' | 'extraTime'>>;
/** Sorteio livre, com mando sorteado; empate vai à prorrogação e aos pênaltis. */
const extra = (key: string, from: Source[], more: More = {}): KnockoutStage => ({ key, kind: 'knockout', from, legs: 1, tie: ['penalties'], extraTime: true, pairing: 'open', host: 'draw', ...more });
/** Empate vai direto aos pênaltis. */
const straight = (key: string, from: Source[], more: More = {}): KnockoutStage => ({ key, kind: 'knockout', from, legs: 1, tie: ['penalties'], pairing: 'open', host: 'draw', ...more });
/** Confrontos já sorteados: vizinhos na lista de inscritos, com o mandante primeiro. */
const DRAWN: More = { pairing: 'bracket', host: 'merit' };
const NEUTRAL: More = { neutral: true, pairing: 'bracket' };
const conduct = (yellows: number, bench: number, varFrom: string | null, clearBefore?: string): Conduct => ({ yellows, bench, ...(varFrom ? { varFrom } : {}), ...(clearBefore ? { clearBefore: [clearBefore] } : {}) });

const CARDS = 'o número de amarelos que suspende e a fase em que a contagem zera não foram conferidos em fonte', VAR = 'a fase em que o árbitro de vídeo começa não foi conferida em fonte';
const FILES = 'a lista de inscritos, o prazo dela e a proibição de jogar por dois clubes não são aplicados', PLACE = 'a vaga do campeão na Liga Conferência ainda não é dada';
const LOWER = 'só entram os clubes que existem no jogo: na vida real, clubes de divisões mais baixas disputam fases anteriores', HOST = 'o mando é sorteado, sem a preferência que o regulamento dá ao clube de divisão inferior';
const COMMON = [CARDS, FILES];

/** `before`: a da temporada seguinte num mundo criado antes de o país ter segunda divisão, com menos clubes. */
export interface EuropeanCup { code: string; now: Published; next: Published; before?: Published }
interface Texts { now?: string[]; next?: string[]; both?: string[] }
const cup = (code: string, name: string, sources: string[], rules: Conduct, now: Pick<Published, 'pools' | 'stages'>, next: Pick<Published, 'pools' | 'stages'>, t: Texts, before?: Pick<Published, 'pools' | 'stages'>): EuropeanCup => {
  const make = (version: number, body: Pick<Published, 'pools' | 'stages'>, more: string[]): Published => {
    // Regra que começa numa fase já passada vale desde a primeira que falta.
    const has = (k: string): boolean => body.stages.some((s) => s.key === k), { clearBefore, varFrom, ...rest } = rules, clear = clearBefore?.filter(has);
    return { name, version, ...body, champion: winners('final'), sources, simplified: [...more, ...(t.both ?? []), ...COMMON], conduct: { ...rest, ...(varFrom ? { varFrom: has(varFrom) ? varFrom : body.stages[0]!.key } : {}), ...(clear?.length ? { clearBefore: clear } : {}) } };
  };
  return { code, now: make(2027, now, t.now ?? []), next: make(2028, next, [LOWER, ...(t.next ?? [])]), ...(before ? { before: make(2028, before, [LOWER, ...(t.next ?? [])]) } : {}) };
};
/** A chave principal, de 32 se nada for dito: os mais fracos decidem as últimas vagas num jogo a mais. */
const entry = (clubs: number, size = 32): Record<string, number> => ({ principais: 2 * size - clubs, preliminar: 2 * (clubs - size) });
const BENCH = 'o número de reservas não foi conferido em fonte', BERTH = 'o campeão fica com a melhor vaga que o país tem abaixo da Liga dos Campeões';
const EARLY = [extra('preliminar', [pool('preliminar')]), extra('fase32', [pool('principais'), winners('preliminar')])];

const FA_LATE = [extra('fase4', [winners('fase3')]), extra('fase5', [winners('fase4')]), extra('quartas', [winners('fase5')]), extra('semifinal', [winners('quartas')], { neutral: true }), extra('final', [winners('semifinal')], NEUTRAL)];
const LEAGUE_CUP_LATE = (from: Source, drawn: More = {}): KnockoutStage[] => [extra('semifinal', [from], { legs: 2, ...drawn }), extra('final', [winners('semifinal')], NEUTRAL)];

const FRENCH_LATE = [straight('oitavas', [winners('fase32')]), straight('quartas', [winners('oitavas')]), straight('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)];

export const EUROPE_CUPS: readonly EuropeanCup[] = [
  cup('ENG', 'FA Cup', ['https://www.thefa.com/competitions/thefacup/round-dates', 'https://footballtvguide.co.uk/features/fa-cup-third-round-draw-2026-27', 'https://www.vavel.com/en/football/2026/11/29/1279864-fa-cup-and-carabao-cup-rules-no-replays-extra-time-penalties-explained.html'],
    conduct(2, 9, 'fase5', 'quartas'),
    { pools: { fase3: 64 }, stages: [extra('fase3', [pool('fase3')], DRAWN), ...FA_LATE] }, { pools: { fase3: 64 }, stages: [extra('fase3', [pool('fase3')]), ...FA_LATE] }, {}),
  cup('ENG', 'EFL Cup', ['https://www.skysports.com/football/news/13624995/carabao-cup-semi-final-draw-everton-play-man-city-liverpool-draw-crystal-palace-in-last-four', 'https://www.vavel.com/en/football/2026/11/29/1279864-fa-cup-and-carabao-cup-rules-no-replays-extra-time-penalties-explained.html'],
    conduct(2, 9, 'semifinal', 'semifinal'),
    { pools: { semifinal: 4 }, stages: LEAGUE_CUP_LATE(pool('semifinal'), DRAWN) },
    { pools: { fase2: 64 }, stages: [straight('fase2', [pool('fase2')]), straight('fase3', [winners('fase2')]), straight('oitavas', [winners('fase3')]), straight('quartas', [winners('oitavas')]), ...LEAGUE_CUP_LATE(winners('quartas'))] },
    { next: ['todos entram na segunda fase: na vida real quem joga torneio europeu entra na terceira'], both: [PLACE] }),
  cup('ESP', 'Copa del Rey', ['https://www.democrata.es/deportes/sorteo-copa-rey-2026-2027-emparejamientos-octavos-final', 'https://rfef.es/es/noticias/la-temporada-202627-ya-tiene-establecidas-sus-fechas-clave'],
    conduct(3, 12, 'oitavas', 'semifinal'),
    { pools: { oitavas: 16 }, stages: [extra('oitavas', [pool('oitavas')], DRAWN), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')], { legs: 2 }), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(43), stages: [...EARLY, extra('oitavas', [winners('fase32')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')], { legs: 2 }), extra('final', [winners('semifinal')], NEUTRAL)] },
    { now: ['as oitavas foram em 5 a 7 de janeiro, antes de o mundo começar: aqui são uma semana depois'], both: [HOST] }),
  cup('ITA', 'Coppa Italia', ['https://www.sisal.it/scommesse-matchpoint/blog/fuori-campo/coppa-italia-2026-27-date-tabellone-calendario-finale', 'https://sport.sky.it/calcio/coppa-italia/calendario-risultati'],
    conduct(2, 12, 'oitavas', 'semifinal'),
    // A ordem dos caminhos põe cada confronto das quartas no lugar: melhor contra pior, com o mandante na metade de cima, e a chave das semifinais.
    { pools: { oitavas_mandante: 2, quartas: 4, oitavas: 4, quartas_visitante: 1 }, stages: [
      straight('oitavas', [pool('oitavas_mandante'), pool('oitavas')], DRAWN), straight('quartas', [pool('quartas'), pool('quartas_visitante'), winners('oitavas')], { pairing: 'ranked', host: 'merit' }),
      extra('semifinal', [winners('quartas')], { legs: 2, pairing: 'bracket' }), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: { cabecas: 8, clubes: 32 }, stages: [
      straight('fase1', [pool('clubes')], { pairing: 'seeded', host: 'merit' }), straight('fase2', [winners('fase1')], { pairing: 'seeded', host: 'merit' }),
      straight('oitavas', [pool('cabecas'), winners('fase2')], { pairing: 'seeded', host: 'merit' }), straight('quartas', [winners('oitavas')], { pairing: 'ranked', host: 'merit' }),
      extra('semifinal', [winners('quartas')], { legs: 2 }), extra('final', [winners('semifinal')], NEUTRAL)] },
    { now: ['as oitavas que faltavam são todas no mesmo dia: Atalanta e Udinese jogariam em 26 de janeiro', 'o mando do jogo de volta da semifinal é sorteado'], next: ['quem enfrenta quem é sorteado entre fortes e fracos: na vida real a chave é fixa'], both: [VAR] }),
  // Empate vai direto aos pênaltis até a semifinal; só a final tem prorrogação.
  cup('FRA', 'Coupe de France', ['https://media.fff.fr/uploads/documents/reglement-de-la-coupe-de-france-20262027.pdf', 'https://tv-direct.fr/actualites/coupe-de-france-16es-finale-dates-chaines-tv'], conduct(3, 9, 'quartas'),
    { pools: { fase32: 32 }, stages: [straight('fase32', [pool('fase32')], DRAWN), ...FRENCH_LATE] },
    { pools: entry(47), stages: [straight('preliminar', [pool('preliminar')]), straight('fase32', [pool('principais'), winners('preliminar')]), ...FRENCH_LATE] },
    { now: ['a fase de 32 é toda no dia 10 de janeiro: na vida real foi em dois dias'], both: ['o mando é sorteado: na vida real recebe quem sai primeiro, ou quem joga duas divisões ou mais abaixo', VAR] }),
  cup('GER', 'DFB-Pokal', ['https://www.dfb.de/', 'https://en.wikipedia.org/wiki/2026%E2%80%9327_DFB-Pokal'], conduct(5, 9, 'oitavas'),
    { pools: { quartas: 8 }, stages: [extra('quartas', [pool('quartas')], DRAWN), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(36), stages: [...EARLY, extra('oitavas', [winners('fase32')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { now: ['as quartas são todas no mesmo dia: na vida real são em duas semanas'], next: [HOST] }),
  cup('POR', 'Taça de Portugal', ['https://observador.pt/', 'https://www.abola.pt/noticias/o-que-muda-nas-meias-finais-da-taca-de-portugal-entenda-o-novo-formato-2026122115461575137'], conduct(5, 9, 'quartas'),
    { pools: { quartas: 5, oitavas: 6 }, stages: [
      extra('oitavas', [pool('oitavas')], DRAWN), extra('quartas', [pool('quartas'), winners('oitavas')], { pairing: 'ranked', host: 'merit' }),
      extra('semifinal', [winners('quartas')], { neutral: true, pairing: 'bracket' }), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(34), stages: [...EARLY, extra('oitavas', [winners('fase32')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')], { neutral: true }), extra('final', [winners('semifinal')], NEUTRAL)] },
    { now: ['três jogos das oitavas foram marcados para até 3 de janeiro, antes de o mundo começar: aqui são no dia 13'], both: ['a prorrogação não foi conferida em fonte', VAR] }),
  cup('NED', 'KNVB Beker', ['https://www.knvb.nl/downloads/bestand/30192', 'https://www.fcupdate.nl/voetbalnieuws/2026/12/knvb-beker-achtste-finales-ajax-feyenoord-speelschema'], conduct(2, 12, 'quartas', 'semifinal'),
    { pools: { oitavas: 16 }, stages: [extra('oitavas', [pool('oitavas')], DRAWN), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(36), stages: [...EARLY, extra('oitavas', [winners('fase32')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { both: [VAR] }),

  // Países de que o jogo disputa uma ou duas divisões. Depois de 2027, só jogam os clubes que existem no jogo.
  cup('BEL', 'Copa da Bélgica', ['https://sporza.be/nl/2026/12/06/met-amper-drie-teams-uit-de-linkerkolom-en-een-amateurclub-volg-straks-de-loting-voor-de-kwartfinales-van-de-croky-cup~1796542597385/', 'https://www.proleague.be/nieuws/de-acht-kwartfinalisten-zijn-bekend-ontdek-hier-hun-pad-naar-de-finale'],
    conduct(3, 9, 'semifinal'),
    { pools: { quartas: 8 }, stages: [extra('quartas', [pool('quartas')], DRAWN), extra('semifinal', [winners('quartas')], { legs: 2, pairing: 'bracket' }), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(30, 16), stages: [extra('preliminar', [pool('preliminar')]), extra('oitavas', [pool('principais'), winners('preliminar')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')], { legs: 2 }), extra('final', [winners('semifinal')], NEUTRAL)] },
    { now: ['só o mês da final foi anunciado: o dia é suposição'], both: [BENCH, VAR, BERTH] }),
  cup('TUR', 'Copa da Turquia', ['https://www.cumhuriyet.com.tr/spor/kura-cekimi-yapildi-turkiye-kupasi-nda-son-16-eslesmeleri-belli-oldu-2568038', 'https://www.kocaeligazetesi.com.tr/haber/29399334/fenerbahce-kocaelispor-maci-ne-zaman-turkiye-kupasinda-eslesmeler-belli-oldu'],
    conduct(3, 9, 'semifinal'),
    { pools: { oitavas: 16 }, stages: [extra('oitavas', [pool('oitavas')], DRAWN), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')], { legs: 2 }), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(38, 32), stages: [extra('preliminar', [pool('preliminar')]), extra('fase32', [pool('principais'), winners('preliminar')]), extra('oitavas', [winners('fase32')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')], { legs: 2 }), extra('final', [winners('semifinal')], NEUTRAL)] },
    { now: ['das quartas em diante os confrontos são sorteados: a chave não foi lida'], both: ['a prorrogação não foi conferida em fonte', BENCH, VAR, BERTH] }),
  cup('SCO', 'Copa da Escócia', ['https://en.wikipedia.org/wiki/2026–27_Scottish_Cup'],
    conduct(3, 9, 'semifinal'),
    { pools: { fase32: 32 }, stages: [extra('fase32', [pool('fase32')], DRAWN), extra('oitavas', [winners('fase32')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')], { neutral: true }), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: { principais: 32 }, stages: [extra('fase32', [pool('principais')]), extra('oitavas', [winners('fase32')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')], { neutral: true }), extra('final', [winners('semifinal')], NEUTRAL)] },
    { both: [BENCH, VAR, BERTH] }),
  cup('AUT', 'ÖFB-Cup', ['https://www.oefb.at/cup/News/Viertelfinal-Paarungen-im-UNIQA-OeFB-Cup-ausgelost'],
    conduct(3, 9, 'semifinal'),
    { pools: { quartas: 8 }, stages: [extra('quartas', [pool('quartas')], DRAWN), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(25, 16), stages: [extra('preliminar', [pool('preliminar')]), extra('oitavas', [pool('principais'), winners('preliminar')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { both: ['a prorrogação não foi conferida em fonte', BENCH, VAR, BERTH] }),
  cup('SUI', 'Copa da Suíça', ['https://www.schweizercup.ch/schweizer-cup/schweizer-cup-maenner-viertelfinal-paarungen-ausgelost-0.aspx', 'https://www.srf.ch/sport/resultcenter/results/football/cup'],
    conduct(3, 9, 'semifinal'),
    { pools: { quartas: 8 }, stages: [extra('quartas', [pool('quartas')], DRAWN), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(23, 16), stages: [extra('preliminar', [pool('preliminar')]), extra('oitavas', [pool('principais'), winners('preliminar')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { both: ['a prorrogação não foi conferida em fonte', HOST, BENCH, VAR, BERTH] }),
  cup('GRE', 'Copa da Grécia', ['https://tvxs.gr/news/athlitika/kypello-elladas-stoys-8-aris-asteras-tripolis-kalamata-kai-paok-ta-zeygaria-ton-proimitelikon/'],
    conduct(3, 9, 'semifinal'),
    { pools: { quartas: 8 }, stages: [straight('quartas', [pool('quartas')], DRAWN), straight('semifinal', [winners('quartas')], { legs: 2, pairing: 'bracket' }), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(14, 8), stages: [straight('preliminar', [pool('preliminar')]), straight('quartas', [pool('principais'), winners('preliminar')]), straight('semifinal', [winners('quartas')], { legs: 2 }), extra('final', [winners('semifinal')], NEUTRAL)] },
    { now: ['quem joga em casa primeiro na semifinal é sorteado'], both: [BENCH, VAR, BERTH] }),
  cup('DEN', 'DBU Pokalen', ['https://pokalturneringen.com/runder/semifinaler/', 'https://sportherning.dk/artikel/4bc48b50-bb5a-41cd-a0fb-5b30f5b3acd7'],
    conduct(3, 9, 'semifinal'),
    { pools: { semifinal: 4 }, stages: [extra('semifinal', [pool('semifinal')], { ...DRAWN, legs: 2 }), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(12, 8), stages: [extra('preliminar', [pool('preliminar')]), extra('quartas', [pool('principais'), winners('preliminar')]), extra('semifinal', [winners('quartas')], { legs: 2 }), extra('final', [winners('semifinal')], NEUTRAL)] },
    { both: ['a prorrogação não foi conferida em fonte', BENCH, VAR, BERTH] }),
  cup('CZE', 'MOL Cup', ['https://www.livesport.cz/zpravy/fotbal-mol-cup-los-ctvrtfinale-2026-2027/nkOyqGg2/', 'https://www.eurofotbal.cz/clanky/los-ctvrtfinale-mol-cupu-slavia-se-utka-s-artisem-banik-privita-slovan-855569/', 'https://en.wikipedia.org/wiki/2026–27_Czech_Cup'],
    conduct(3, 9, 'semifinal'),
    { pools: { quartas: 8 }, stages: [extra('quartas', [pool('quartas')], DRAWN), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: { principais: 16 }, stages: [extra('oitavas', [pool('principais')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { now: ['só o mês da final foi anunciado: o dia é suposição'], both: ['a prorrogação não foi conferida em fonte', BENCH, VAR, BERTH] }),
  cup('POL', 'Copa da Polônia', ['https://www.pzpn.pl/federacja/aktualnosci/2026-12-10/rozlosowano-pary-cwiercfinalowe-sts-pucharu-polski'],
    conduct(3, 9, 'semifinal'),
    { pools: { quartas: 8 }, stages: [extra('quartas', [pool('quartas')], DRAWN), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(39, 32), stages: [extra('preliminar', [pool('preliminar')]), extra('fase32', [pool('principais'), winners('preliminar')]), extra('oitavas', [winners('fase32')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { now: ['a data da semifinal é suposição'], both: ['a prorrogação não foi conferida em fonte', HOST, BENCH, VAR, BERTH] }),
  cup('CRO', 'Copa da Croácia', ['https://www.icv.hr/2026/12/izvuceni-parovi-cetvrtfinala-supersport-hrvatskog-nogometnog-kupa/'],
    conduct(3, 9, 'semifinal'),
    { pools: { quartas: 8 }, stages: [extra('quartas', [pool('quartas')], DRAWN), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(13, 8), stages: [extra('preliminar', [pool('preliminar')]), extra('quartas', [pool('principais'), winners('preliminar')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { both: ['a prorrogação não foi conferida em fonte', BENCH, VAR, BERTH] }),
  cup('ROU', 'Cupa României', ['https://www.replicaonline.ro/cupa-romaniei-universitatea-craiova-si-fc-voluntari-completeaza-tabloul-sferturilor-dinamo-eliminata-676099', 'https://www.prosport.ro/cupa-romaniei/adversari-fcsb-universitatea-craiova-rapid-sferturi-cupa-romaniei-tablou-finala-calendar-premii-in-bani-20581380'],
    conduct(3, 9, 'semifinal'),
    { pools: { quartas: 8 }, stages: [extra('quartas', [pool('quartas')], DRAWN), extra('semifinal', [winners('quartas')], { pairing: 'bracket' }), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(38, 32), stages: [extra('preliminar', [pool('preliminar')]), extra('fase32', [pool('principais'), winners('preliminar')]), extra('oitavas', [winners('fase32')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { both: ['a prorrogação não foi conferida em fonte', BENCH, VAR, BERTH] }),
  cup('HUN', 'Magyar Kupa', ['https://www.nemzetisport.hu/labdarugo-nb-i/2026/10/ket-nb-i-es-parharc-a-nyolcaddontoben-a-ferencvaros-ismet-harmadosztalyu-csapatot-kapott-a-kupaban'],
    conduct(3, 9, 'semifinal'),
    { pools: { oitavas: 16 }, stages: [extra('oitavas', [pool('oitavas')], DRAWN), extra('quartas', [winners('oitavas')], { pairing: 'bracket' }), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(19, 16), stages: [extra('preliminar', [pool('preliminar')]), extra('oitavas', [pool('principais'), winners('preliminar')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { now: ['das quartas, só o confronto entre Ajka ou Debrecen e Pécs ou Ferencváros foi lido: os outros são suposição'], both: [BENCH, VAR, BERTH] }),
  cup('UKR', 'Copa da Ucrânia', ['https://sport.nv.ua/ukr/football/kubok-ukrajini-z-futbolu-rezultati-zherebkuvannya-chvertfinalu-sezonu-2026-27-50668240.html'],
    conduct(3, 9, 'semifinal'),
    { pools: { quartas: 8 }, stages: [extra('quartas', [pool('quartas')], DRAWN), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(30, 16), stages: [extra('preliminar', [pool('preliminar')]), extra('oitavas', [pool('principais'), winners('preliminar')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { both: ['a prorrogação não foi conferida em fonte', BENCH, VAR, BERTH] }),
  cup('SRB', 'Copa da Sérvia', ['https://www.b92.net/sport/fudbal/srpski-fudbal/290200/sedam-od-osam-superligasa-u-cetvrtfinalu-kupa-srbije-zreb-nema-ogranicenja/vest'],
    conduct(3, 9, 'semifinal'),
    { pools: { quartas: 7, oitavas: 2 }, stages: [extra('oitavas', [pool('oitavas')], DRAWN), extra('quartas', [pool('quartas'), winners('oitavas')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(30, 16), stages: [extra('preliminar', [pool('preliminar')]), extra('oitavas', [pool('principais'), winners('preliminar')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { now: ['Zemun x Radnički Niš, adiado para a primavera europeia sem dia marcado, é em 17 de fevereiro', 'a semifinal, marcada para 2 de abril, é no dia 7, depois da última rodada da liga'], both: ['a prorrogação não foi conferida em fonte', BENCH, VAR, BERTH] }),
  cup('RUS', 'Copa da Rússia', ['https://en.wikipedia.org/wiki/2026–27_Russian_Cup'],
    conduct(3, 9, 'liga'),
    { pools: { liga: 8, regioes: 8 }, stages: [
      // Dois caminhos: quem cai no da liga, em ida e volta, ainda tem o das regiões, em jogo único. O melhor do grupo decide em casa.
      extra('liga', [pool('liga')], { ...DRAWN, legs: 2, beside: true }), extra('regioes', [pool('regioes')], { ...DRAWN, beside: true }),
      extra('regioes_etapa2', [winners('regioes'), losers('liga')], { pairing: 'duos', beside: true }), extra('liga_quartas', [winners('liga')], { legs: 2, beside: true }),
      extra('regioes_quartas', [winners('regioes_etapa2')], { beside: true }), extra('regioes_quartas2', [winners('regioes_quartas'), losers('liga_quartas')], { pairing: 'duos', beside: true }),
      extra('liga_semifinal', [winners('liga_quartas')], { legs: 2, beside: true }), extra('regioes_semifinal', [winners('regioes_quartas2')], { beside: true }),
      extra('final', [winners('liga_semifinal'), winners('regioes_semifinal')], NEUTRAL)] },
    { pools: entry(35), stages: [...EARLY, extra('oitavas', [winners('fase32')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { now: ['quem perde no caminho da liga cai para o das regiões: é a regra das edições anteriores, não conferida nesta', 'depois das oitavas os confrontos são sorteados'], next: ['mata-mata simples: na vida real há fase de grupos e dois caminhos'], both: ['a prorrogação não foi conferida em fonte', BENCH, VAR] },
    { pools: entry(20, 16), stages: [extra('preliminar', [pool('preliminar')]), extra('oitavas', [pool('principais'), winners('preliminar')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] }),
  cup('BUL', 'Copa da Bulgária', ['https://www.poluvreme.bg/futbol/kupa-na-balgariya-chetvartfinalite-sa-na-2-i-3-mart-2027-koy-sreshtu-kogo-igrae/', 'https://www.bta.bg/bg/news/sport/1267330-tsska-si-osiguri-sreshta-s-cherno-more-na-chetvartfinalite-za-kupata-na-balgariy'],
    conduct(3, 9, 'semifinal'),
    { pools: { quartas: 8 }, stages: [extra('quartas', [pool('quartas')], DRAWN), extra('semifinal', [winners('quartas')], { legs: 2 }), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(30, 16), stages: [extra('preliminar', [pool('preliminar')]), extra('oitavas', [pool('principais'), winners('preliminar')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')], { legs: 2 }), extra('final', [winners('semifinal')], NEUTRAL)] },
    { now: ['as datas da semifinal e da final são suposição'], both: ['a semifinal em ida e volta é a regra da edição anterior', 'a prorrogação não foi conferida em fonte', BENCH, VAR, BERTH] },
    { pools: entry(14, 8), stages: [extra('preliminar', [pool('preliminar')]), extra('quartas', [pool('principais'), winners('preliminar')]), extra('semifinal', [winners('quartas')], { legs: 2 }), extra('final', [winners('semifinal')], NEUTRAL)] }),
  cup('SVK', 'Copa da Eslováquia', ['https://futbalsfz.sk/slovnaft-cup-pozname-stvrtfinalove-dvojice-dohravka-pohronia-so-slovanom-ma-novy-termin/', 'https://www.teraz.sk/sport/slovan-moze-prist-do-skalice-obhajc/1014696-clanok.html'],
    conduct(3, 9, 'semifinal'),
    { pools: { quartas: 7, oitavas: 1, preliminar: 2 }, stages: [extra('preliminar', [pool('preliminar')], DRAWN), extra('oitavas', [pool('oitavas'), winners('preliminar')], { host: 'merit' }), extra('quartas', [pool('quartas'), winners('oitavas')], { pairing: 'ranked', host: 'merit' }), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(14, 8), stages: [extra('preliminar', [pool('preliminar')]), extra('quartas', [pool('principais'), winners('preliminar')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { now: ['o dia do jogo do Šamorín e a data da semifinal são suposição'], both: ['a semifinal em jogo único não foi conferida em fonte', 'a prorrogação não foi conferida em fonte', BENCH, VAR, BERTH] }),
  cup('SVN', 'Copa da Eslovênia', ['https://planetnogomet.si/novice/pokal-pivovarna-union-4-finale-26/'],
    conduct(3, 9, 'semifinal'),
    { pools: { quartas: 8 }, stages: [extra('quartas', [pool('quartas')], DRAWN), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(14, 8), stages: [extra('preliminar', [pool('preliminar')]), extra('quartas', [pool('principais'), winners('preliminar')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { now: ['as datas da semifinal e da final são suposição'], both: ['a prorrogação não foi conferida em fonte', BENCH, VAR, BERTH] }),
  cup('ISR', 'Copa do Estado de Israel', ['https://en.wikipedia.org/wiki/2026–27_Israel_State_Cup'],
    conduct(3, 9, 'semifinal'),
    { pools: { oitavas: 16 }, stages: [extra('oitavas', [pool('oitavas')], DRAWN), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(20, 16), stages: [extra('preliminar', [pool('preliminar')]), extra('oitavas', [pool('principais'), winners('preliminar')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { now: ['as datas das quartas em diante são suposição'], both: ['a prorrogação não foi conferida em fonte', BENCH, VAR, BERTH] }),
  cup('CYP', 'Copa de Chipre', ['https://en.wikipedia.org/wiki/2026–27_Cypriot_Cup'],
    conduct(3, 9, 'semifinal'),
    { pools: { quartas: 2, oitavas: 12 }, stages: [extra('oitavas', [pool('oitavas')], DRAWN), extra('quartas', [pool('quartas'), winners('oitavas')]), extra('semifinal', [winners('quartas')], { legs: 2 }), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(14, 8), stages: [extra('preliminar', [pool('preliminar')]), extra('quartas', [pool('principais'), winners('preliminar')]), extra('semifinal', [winners('quartas')], { legs: 2 }), extra('final', [winners('semifinal')], NEUTRAL)] },
    { now: ['Omonia x Olympiakos, de 6 de janeiro, antes de o mundo começar, é com os outros no dia 20', 'o mando das oitavas segue a ordem da fonte, que não diz quem recebe', 'as datas das quartas em diante são suposição'], both: [BENCH, VAR, BERTH] }),
  cup('KSA', 'Copa do Rei da Arábia Saudita', ['https://sabq.org/article/ax3wsze', 'https://aawsat.com/node/5279450'],
    conduct(3, 9, 'oitavas'),
    { pools: { oitavas: 16 }, stages: [extra('oitavas', [pool('oitavas')], DRAWN), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(23, 16), stages: [extra('preliminar', [pool('preliminar')]), extra('oitavas', [pool('principais'), winners('preliminar')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { now: ['a data da final ainda não foi anunciada: o dia é suposição'], both: ['a prorrogação não foi conferida em fonte', BENCH, VAR] }),
  cup('EGY', 'Copa do Egito', ['https://en.wikipedia.org/wiki/2026–27_Egypt_Cup'],
    conduct(3, 9, null),
    { pools: { quartas: 5, oitavas: 6 }, stages: [extra('oitavas', [pool('oitavas')], DRAWN), extra('quartas', [pool('quartas'), winners('oitavas')], { pairing: 'ranked' }), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: entry(20, 16), stages: [extra('preliminar', [pool('preliminar')]), extra('oitavas', [pool('principais'), winners('preliminar')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { now: ['três jogos das oitavas, marcados para até 10 de janeiro, são no dia 13', 'as datas das quartas em diante são suposição'], both: [BENCH] }),
  cup('ALG', 'Copa da Argélia', ['https://en.wikipedia.org/wiki/2026–27_Algerian_Cup'],
    conduct(3, 9, null),
    { pools: { fase64: 64 }, stages: [extra('fase64', [pool('fase64')], DRAWN), extra('fase32', [winners('fase64')], { pairing: 'bracket' }), extra('oitavas', [winners('fase32')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { pools: { principais: 64 }, stages: [extra('fase64', [pool('principais')]), extra('fase32', [winners('fase64')]), extra('oitavas', [winners('fase32')]), extra('quartas', [winners('oitavas')]), extra('semifinal', [winners('quartas')]), extra('final', [winners('semifinal')], NEUTRAL)] },
    { now: ['a primeira fase é toda em 22 de janeiro: na vida real vai do dia 14 a 5 de fevereiro', 'as datas da fase de 32 à semifinal são suposição'], both: ['a prorrogação não foi conferida em fonte', 'se há árbitro de vídeo não foi conferido em fonte: no jogo não há', BENCH] }),
];
