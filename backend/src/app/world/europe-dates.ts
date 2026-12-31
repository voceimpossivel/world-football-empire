const DAY = 86_400_000, time = (iso: string): number => Date.parse(`${iso}T00:00:00Z`), iso = (t: number): string => new Date(t).toISOString().slice(0, 10);
type Span = readonly [string, string];
/** Datas FIFA de 2026–27: as ligas param. Nos outros anos o jogo usa as mesmas semanas. */
const FIFA: readonly Span[] = [['2026-09-21', '2026-10-06'], ['2026-11-09', '2026-11-17'], ['2027-03-22', '2027-03-30']];
/** Pausa de fim de ano de quem a faz. */
const WINTER: Span = ['2026-12-22', '2027-01-04'];
/** Quando o mundo nasce: de uma temporada em andamento, só o que vem daqui em diante é jogado. */
const FOUNDED = '2027-01-10';

/** Primeira e última rodada anunciadas (fontes em europe.ts) e os dias do mata-mata depois delas. */
interface Season { from: string; to: string; /** Primeiro dia livre depois da fundação, quando não é o próprio dia dela. */ resume?: string; winter?: true; /** Pausa de inverno maior que a de fim de ano. */ pause?: Span; /** Datas das fases depois da primeira. */ knockout?: Record<string, string[]> }
const SPLIT_SCO = ['2027-04-17', '2027-04-24', '2027-05-01', '2027-05-08', '2027-05-15'], SPLIT_SUI = ['2027-05-02', '2027-05-09', '2027-05-16', '2027-05-23', '2027-05-30'];
const SPLIT_CZE = ['2027-05-01', '2027-05-08', '2027-05-15', '2027-05-22', '2027-05-29'], SPLIT_GRE = ['2027-04-03', '2027-04-10', '2027-04-17', '2027-04-24', '2027-05-08', '2027-05-15'];
const SPLIT_AUT = ['2027-03-13', '2027-03-20', '2027-04-03', '2027-04-10', '2027-04-17', '2027-04-21', '2027-04-25', '2027-05-02', '2027-05-09', '2027-05-16'];
const SPLIT_DEN = ['2027-03-20', '2027-04-03', '2027-04-10', '2027-04-17', '2027-04-21', '2027-04-25', '2027-05-02', '2027-05-09', '2027-05-16', '2027-05-23'];
const SPLIT_SRB = ['2027-04-10', '2027-04-17', '2027-04-24', '2027-05-01', '2027-05-08', '2027-05-15', '2027-05-22'];
const SPLIT_ROU = ['2027-03-20', '2027-04-03', '2027-04-10', '2027-04-17', '2027-04-24', '2027-05-01', '2027-05-08', '2027-05-15', '2027-05-22', '2027-05-29'];
const SPLIT_BUL = ['2027-04-24', '2027-05-01', '2027-05-08', '2027-05-15', '2027-05-22', '2027-05-29'], SPLIT_SVK = ['2027-03-06', '2027-03-13', '2027-03-20', '2027-04-03', '2027-04-10', '2027-04-17', '2027-04-24', '2027-05-01', '2027-05-08', '2027-05-15'];
const SPLIT_ISR = ['2027-04-03', '2027-04-10', '2027-04-17', '2027-04-21', '2027-04-24', '2027-05-01', '2027-05-05', '2027-05-08', '2027-05-15', '2027-05-22'];
const SPLIT_CYP = ['2027-03-21', '2027-04-04', '2027-04-11', '2027-04-18', '2027-04-21', '2027-04-25', '2027-05-02', '2027-05-09', '2027-05-16', '2027-05-23'];
const SPLIT_EGY = ['2027-03-09', '2027-03-13', '2027-03-17', '2027-03-20', '2027-04-03', '2027-04-07', '2027-04-11', '2027-04-17', '2027-04-21', '2027-04-25', '2027-05-01', '2027-05-08', '2027-05-15'];
const SPLIT_POR = ['2027-02-21', '2027-02-28', '2027-03-07', '2027-03-14', '2027-03-20', '2027-04-04', '2027-04-11', '2027-04-18', '2027-04-25', '2027-05-02', '2027-05-09', '2027-05-16', '2027-05-23', '2027-05-30'];
const LEAGUES: Readonly<Record<string, Season>> = {
  // Na Inglaterra, o fim de semana de 10 de janeiro é da terceira fase da FA Cup.
  'Premier League': { from: '2026-08-22', to: '2027-05-30', resume: '2027-01-16' },
  'EFL Championship': { resume: '2027-01-16', from: '2026-08-08', to: '2027-05-01', knockout: { eliminatoria: ['2027-05-08'], semifinal: ['2027-05-12', '2027-05-16'], final: ['2027-05-29'] } },
  // Os dias do mata-mata das duas são suposição, em volta dos da segunda divisão.
  'EFL League One': { from: '2026-08-08', to: '2027-05-08', knockout: { semifinal: ['2027-05-13', '2027-05-17'], final: ['2027-05-30'] } },
  'EFL League Two': { from: '2026-08-08', to: '2027-05-08', knockout: { semifinal: ['2027-05-14', '2027-05-18'], final: ['2027-05-31'] } },
  'Primera Federación': { from: '2026-08-30', to: '2027-05-23', winter: true, knockout: { semifinal: ['2027-05-30', '2027-06-06'], final: ['2027-06-13', '2027-06-20'] } },
  'La Liga': { from: '2026-08-15', to: '2027-05-30', winter: true },
  'Segunda División': { from: '2026-08-15', to: '2027-06-06', winter: true, knockout: { semifinal: ['2027-06-10', '2027-06-13'], final: ['2027-06-17', '2027-06-20'] } },
  'Serie A': { from: '2026-08-22', to: '2027-05-30' },
  'Serie B': { from: '2026-08-21', to: '2027-05-15', knockout: { playout: ['2027-05-20', '2027-05-26'], preliminar: ['2027-05-19'], semifinal: ['2027-05-23', '2027-05-27'], final: ['2027-05-31', '2027-06-04'] } },
  // Os dias do mata-mata são suposição.
  'Serie C': { from: '2026-08-21', to: '2027-04-25', knockout: { fase1: ['2027-05-02'], fase2: ['2027-05-05'], fase3: ['2027-05-09', '2027-05-12'], quartas: ['2027-05-16', '2027-05-19'], semifinal: ['2027-05-23', '2027-05-27'], final: ['2027-06-01', '2027-06-06'] } },
  Bundesliga: { from: '2026-08-28', to: '2027-05-22', winter: true },
  '3. Liga': { from: '2026-08-07', to: '2027-05-22', resume: '2027-01-15', pause: ['2026-12-21', '2027-01-14'] },
  '2. Bundesliga': { from: '2026-08-07', to: '2027-05-23', winter: true },
  // Na França, o fim de semana de 10 de janeiro é da copa.
  'Ligue 1': { from: '2026-08-21', to: '2027-05-29', resume: '2027-01-16', winter: true },
  'Ligue 2': { from: '2026-08-07', to: '2027-05-22', resume: '2027-01-16', winter: true, knockout: { playoff1: ['2027-05-25'], playoff2: ['2027-05-28'] } },
  'Ligue 3': { from: '2026-08-07', to: '2027-05-15', resume: '2027-01-16', winter: true, knockout: { semifinal: ['2027-05-19'], final: ['2027-05-23'] } },
  // Só o começo e o mês do fim são conhecidos: os dias da segunda fase são suposição.
  'Liga 3': { from: '2026-08-16', to: '2027-02-07', winter: true, knockout: { titulo: SPLIT_POR, permanencia: SPLIT_POR.slice(2, 12) } },
  'Primeira Liga': { from: '2026-08-07', to: '2027-05-16', winter: true },
  'Liga Portugal 2': { from: '2026-08-07', to: '2027-05-16', winter: true },
  Eredivisie: { from: '2026-08-07', to: '2027-05-23', winter: true },
  'Pro League da Bélgica': { from: '2026-08-07', to: '2027-05-23', resume: '2027-01-16', winter: true },
  'Süper Lig': { from: '2026-08-14', to: '2027-05-23', resume: '2027-01-16', winter: true },
  'Premiership da Escócia': { from: '2026-08-01', to: '2027-04-10', knockout: { titulo: SPLIT_SCO, permanencia: SPLIT_SCO } },
  'Bundesliga da Áustria': { from: '2026-07-31', to: '2027-03-06', resume: '2027-01-23', pause: ['2026-12-14', '2027-01-22'], knockout: { titulo: SPLIT_AUT, permanencia: SPLIT_AUT, vaga1: ['2027-05-20'], vaga2: ['2027-05-24', '2027-05-28'] } },
  'Super League da Suíça': { from: '2026-07-24', to: '2027-04-25', resume: '2027-01-16', pause: ['2026-12-21', '2027-01-15'], knockout: { titulo: SPLIT_SUI, permanencia: SPLIT_SUI } },
  'Super League da Grécia': { from: '2026-08-22', to: '2027-03-21', winter: true, knockout: { titulo: SPLIT_GRE, europa: SPLIT_GRE, permanencia: ['2027-04-03', '2027-04-10', '2027-04-17', '2027-04-21', '2027-04-24', '2027-05-05', '2027-05-08', '2027-05-15', '2027-05-19', '2027-05-23'] } },
  'Superliga da Dinamarca': { from: '2026-07-17', to: '2027-03-14', resume: '2027-02-12', pause: ['2026-12-08', '2027-02-11'], knockout: { titulo: SPLIT_DEN, permanencia: SPLIT_DEN, vaga1: ['2027-05-30'] } },
  'Primeira Liga da Tchéquia': { from: '2026-07-25', to: '2027-04-25', resume: '2027-01-30', pause: ['2026-12-21', '2027-01-29'], knockout: { titulo: SPLIT_CZE, permanencia: SPLIT_CZE } },
  Ekstraklasa: { from: '2026-07-24', to: '2027-05-22', resume: '2027-01-29', pause: ['2026-12-14', '2027-01-28'] },
  'HNL da Croácia': { from: '2026-07-31', to: '2027-05-22', resume: '2027-01-22', pause: ['2026-12-21', '2027-01-21'] },
  'NB I da Hungria': { from: '2026-07-24', to: '2027-05-23', resume: '2027-01-30', pause: ['2026-12-21', '2027-01-29'] },
  'Premier Liga da Ucrânia': { from: '2026-07-31', to: '2027-06-04', resume: '2027-02-26', pause: ['2026-12-14', '2027-02-25'] },
  'Superliga da Sérvia': { from: '2026-07-17', to: '2027-04-04', resume: '2027-02-06', pause: ['2026-12-11', '2027-02-05'], knockout: { titulo: SPLIT_SRB.slice(2), permanencia: SPLIT_SRB } },
  'Liga I da Romênia': { from: '2026-07-18', to: '2027-03-14', resume: '2027-01-16', pause: ['2026-12-21', '2027-01-15'], knockout: { titulo: SPLIT_ROU, permanencia: SPLIT_ROU.slice(0, 9), vaga1: ['2027-06-01'], vaga2: ['2027-06-05'] } },
  'Premier Liga da Rússia': { from: '2026-07-24', to: '2027-05-29', resume: '2027-02-27', pause: ['2026-12-07', '2027-02-26'] },
  'Primeira Liga da Bulgária': { from: '2026-07-17', to: '2027-04-17', resume: '2027-02-12', pause: ['2026-12-14', '2027-02-11'], knockout: { titulo: SPLIT_BUL, europa: SPLIT_BUL, permanencia: SPLIT_BUL.slice(1) } },
  // A volta e o começo da segunda fase são os anunciados.
  'Primeira Liga da Eslováquia': { from: '2026-07-25', to: '2027-02-27', resume: '2027-02-06', pause: ['2026-12-14', '2027-02-05'], knockout: { titulo: SPLIT_SVK, permanencia: SPLIT_SVK } },
  'PrvaLiga da Eslovênia': { from: '2026-07-17', to: '2027-05-22', resume: '2027-02-06', pause: ['2026-12-14', '2027-02-05'] },
  'Ligat ha’Al de Israel': { from: '2026-08-22', to: '2027-03-20', knockout: { titulo: SPLIT_ISR, permanencia: SPLIT_ISR.filter((d) => !['2027-04-03', '2027-04-21', '2027-05-05'].includes(d)) } },
  'Primeira Divisão de Chipre': { from: '2026-08-28', to: '2027-03-14', knockout: { titulo: SPLIT_CYP, permanencia: SPLIT_CYP.filter((d) => !['2027-03-21', '2027-04-04', '2027-04-21'].includes(d)) } },
  // Fora da Europa. No Golfo, a parada é a da Copa da Ásia.
  'J1 League do Japão': { from: '2026-08-07', to: '2027-06-06', resume: '2027-02-13', pause: ['2026-12-21', '2027-02-12'] },
  'Saudi Pro League': { from: '2026-08-13', to: '2027-05-29', resume: '2027-02-08', pause: ['2026-12-24', '2027-02-07'] },
  'Stars League do Catar': { from: '2026-08-20', to: '2027-05-08', resume: '2027-02-10', pause: ['2027-01-01', '2027-02-09'] },
  'Pro League dos Emirados': { from: '2026-08-14', to: '2027-05-22', resume: '2027-02-10', pause: ['2027-01-04', '2027-02-09'] },
  'A-League da Austrália': { from: '2026-10-16', to: '2027-05-09', knockout: { eliminatoria: ['2027-05-15'], semifinal: ['2027-05-22', '2027-05-29'], final: ['2027-06-05'] } },
  'Premier League do Egito': { from: '2026-08-21', to: '2027-02-20', knockout: { titulo: ['2027-03-20', '2027-04-03', '2027-04-17', '2027-05-01', '2027-05-15'], permanencia: SPLIT_EGY } },
  'Botola Pro do Marrocos': { from: '2026-09-24', to: '2027-06-05' },
  'Premiership da África do Sul': { from: '2026-08-01', to: '2027-05-22' },
  'Ligue 1 da Tunísia': { from: '2026-08-22', to: '2027-05-30', resume: '2027-02-02', pause: ['2027-01-04', '2027-02-01'] },
  'Ligue 1 da Argélia': { from: '2026-09-03', to: '2027-05-29', resume: '2027-01-28', pause: ['2027-01-01', '2027-01-27'] },
  'Pro League do Irã': { from: '2026-08-18', to: '2027-05-28', resume: '2027-02-12', pause: ['2026-12-28', '2027-02-11'] },
  'Super League da Índia': { from: '2026-10-10', to: '2027-04-17', knockout: { eliminatoria: ['2027-04-21'], semifinal: ['2027-04-25', '2027-05-01'], final: ['2027-05-08'] } },
  'Thai League 1': { from: '2026-09-04', to: '2027-05-30', resume: '2027-02-13', pause: ['2026-12-28', '2027-02-12'] },
  'Super League da Indonésia': { from: '2026-09-04', to: '2027-05-30', resume: '2027-02-13', pause: ['2026-12-28', '2027-02-12'] },
  // Segundas divisões de europe-lower.ts. Só o fim da escocesa, da turca, da austríaca e da polonesa foi achado em fonte.
  'Challenger Pro League': { from: '2026-08-07', to: '2027-05-02', resume: '2027-01-16', winter: true, knockout: { semifinal: ['2027-05-06', '2027-05-09'], final: ['2027-05-15', '2027-05-22'] } },
  '1. Lig da Turquia': { from: '2026-08-07', to: '2027-05-08', resume: '2027-01-16', winter: true, knockout: { eliminatoria: ['2027-05-13'], semifinal: ['2027-05-17', '2027-05-21'], final: ['2027-05-26'] } },
  'Championship da Escócia': { from: '2026-08-01', to: '2027-05-01', knockout: { preliminar: ['2027-05-05', '2027-05-08'], semifinal: ['2027-05-12', '2027-05-16'] } },
  '2. Liga da Áustria': { from: '2026-07-31', to: '2027-05-23', resume: '2027-02-19', pause: ['2026-12-07', '2027-02-18'] },
  'Challenge League da Suíça': { from: '2026-07-24', to: '2027-05-22', resume: '2027-01-22', pause: ['2026-12-14', '2027-01-21'] },
  'I liga da Polônia': { from: '2026-07-24', to: '2027-05-29', resume: '2027-02-12', pause: ['2026-12-07', '2027-02-11'], knockout: { semifinal: ['2027-06-02'], final: ['2027-06-06'] } },
  'J2 League do Japão': { from: '2026-08-08', to: '2027-05-22', resume: '2027-02-13', pause: ['2026-12-21', '2027-02-12'], knockout: { semifinal: ['2027-05-29'], final: ['2027-06-05'] } },
  'Prva Liga da Sérvia': { from: '2026-07-31', to: '2027-04-17', resume: '2027-02-20', pause: ['2026-12-11', '2027-02-19'], knockout: { titulo: ['2027-04-24', '2027-05-01', '2027-05-08', '2027-05-15', '2027-05-22'],
    permanencia: ['2027-04-24', '2027-04-28', '2027-05-01', '2027-05-05', '2027-05-08', '2027-05-12', '2027-05-15', '2027-05-22', '2027-05-29'] } },
  'Primeira Liga da Ucrânia': { from: '2026-07-31', to: '2027-05-29', resume: '2027-03-12', pause: ['2026-12-01', '2027-03-11'] },
  'Liga II da Romênia': { from: '2026-08-01', to: '2027-03-13', resume: '2027-02-20', pause: ['2026-12-07', '2027-02-19'], knockout: { titulo: ['2027-03-20', '2027-04-03', '2027-04-10', '2027-04-17', '2027-04-21', '2027-04-24', '2027-05-01', '2027-05-08', '2027-05-15', '2027-05-22'],
    permanencia: ['2027-04-03', '2027-04-10', '2027-04-17', '2027-04-24', '2027-05-01', '2027-05-08', '2027-05-15'] } },
  'Primeira Liga da Rússia': { from: '2026-07-11', to: '2027-05-29', resume: '2027-03-06', pause: ['2026-12-07', '2027-03-05'] },
  'Ligue 2 da Tunísia': { from: '2026-09-19', to: '2027-05-09', resume: '2027-01-23', pause: ['2026-12-23', '2027-01-22'], knockout: { semifinal: ['2027-05-16'], final: ['2027-05-22'] } },
  'Segunda Liga da Bulgária': { from: '2026-07-24', to: '2027-05-29', resume: '2027-02-20', pause: ['2026-12-14', '2027-02-19'] },
  'Thai League 2': { from: '2026-09-04', to: '2027-05-23', knockout: { semifinal: ['2027-05-29', '2027-06-02'], final: ['2027-06-06', '2027-06-12'] } },
  'Football League da Índia': { from: '2026-10-30', to: '2027-05-30' },
  'Eerste Divisie': { from: '2026-08-07', to: '2027-05-14', winter: true, knockout: { playoff1: ['2027-05-18', '2027-05-22'] } },
};
const PLAYOFFS: Readonly<Record<string, Record<string, string[]>>> = {
  // A final escocesa é a anunciada; a suíça foi anunciada para 1 e 4 de junho, um dia antes.
  'Repescagem da Premiership da Escócia': { final: ['2027-05-20', '2027-05-23'] },
  'Repescagem da Super League da Suíça': { final: ['2027-06-02', '2027-06-05'] },
  'Repescagem da Premier Liga da Ucrânia A': { final: ['2027-06-08', '2027-06-12'] },
  'Repescagem da Premier Liga da Ucrânia B': { final: ['2027-06-08', '2027-06-12'] },
  'Repescagem da Liga I da Romênia A': { final: ['2027-05-29', '2027-06-05'] },
  'Repescagem da Liga I da Romênia B': { final: ['2027-05-29', '2027-06-05'] },
  // As datas russas são as anunciadas.
  'Repescagem da Premier Liga da Rússia A': { final: ['2027-06-02', '2027-06-05'] },
  'Repescagem da Premier Liga da Rússia B': { final: ['2027-06-02', '2027-06-05'] },
  'Repescagem da Primeira Liga da Bulgária A': { final: ['2027-06-02', '2027-06-06'] },
  'Repescagem da Primeira Liga da Bulgária B': { final: ['2027-06-02', '2027-06-06'] },
  'Repescagem da Ligue 2': { final: ['2027-05-29', '2027-06-02'] },
  'Repescagem da Liga Portugal 2': { final: ['2027-06-05', '2027-06-12'] },
  'Repescagem da 2. Bundesliga': { final: ['2027-05-28', '2027-06-01'] },
  'Repescagem da Bundesliga': { final: ['2027-05-27', '2027-06-01'] },
  'Repescagem da Ligue 1': { final: ['2027-06-03', '2027-06-06'] },
  'Repescagem da Primeira Liga': { final: ['2027-05-29', '2027-06-06'] },
  'Play-offs da Eredivisie': { semifinal: ['2027-05-26', '2027-05-30'], final: ['2027-06-03', '2027-06-06'] },
};

/**
 * Copas nacionais, pelo nome e pela fase. As datas das fases que faltam são as anunciadas (fontes em europe-cups.ts), num dia só por fase; as das
 * primeiras fases, que o jogo só usa de 2027–28 em diante, são as semanas de costume.
 */
const CUPS: Readonly<Record<string, Record<string, string[]>>> = {
  'FA Cup': { fase3: ['2027-01-10'], fase4: ['2027-02-13'], fase5: ['2027-03-06'], quartas: ['2027-04-03'], semifinal: ['2027-04-24'], final: ['2027-05-22'] },
  'EFL Cup': { fase2: ['2026-08-26'], fase3: ['2026-09-16'], oitavas: ['2026-10-28'], quartas: ['2026-12-16'], semifinal: ['2027-01-13', '2027-02-03'], final: ['2027-03-21'] },
  'Copa del Rey': { preliminar: ['2026-10-28'], fase32: ['2026-12-16'], oitavas: ['2027-01-13'], quartas: ['2027-02-03'], semifinal: ['2027-02-10', '2027-03-03'], final: ['2027-04-24'] },
  'Coppa Italia': { fase1: ['2026-08-16'], fase2: ['2026-10-28'], oitavas: ['2027-01-13'], quartas: ['2027-02-03'], semifinal: ['2027-03-03', '2027-04-21'], final: ['2027-05-19'] },
  'Coupe de France': { preliminar: ['2026-12-19'], fase32: ['2027-01-10'], oitavas: ['2027-02-03'], quartas: ['2027-03-03'], semifinal: ['2027-04-21'], final: ['2027-05-15'] },
  'DFB-Pokal': { preliminar: ['2026-08-19'], fase32: ['2026-10-28'], oitavas: ['2026-12-02'], quartas: ['2027-02-03'], semifinal: ['2027-04-21'], final: ['2027-05-29'] },
  'Taça de Portugal': { preliminar: ['2026-10-18'], fase32: ['2026-11-21'], oitavas: ['2027-01-13'], quartas: ['2027-02-03'], semifinal: ['2027-05-22'], final: ['2027-05-30'] },
  'KNVB Beker': { preliminar: ['2026-10-28'], fase32: ['2026-12-16'], oitavas: ['2027-01-13'], quartas: ['2027-02-03'], semifinal: ['2027-03-03'], final: ['2027-04-18'] },
  'Copa da Bélgica': { preliminar: ['2026-10-28'], oitavas: ['2026-12-02'], quartas: ['2027-02-03'], semifinal: ['2027-03-03', '2027-04-21'], final: ['2027-05-09'] },
  'Copa da Turquia': { preliminar: ['2026-10-28'], fase32: ['2026-12-02'], oitavas: ['2027-01-13'], quartas: ['2027-02-10'], semifinal: ['2027-03-03', '2027-04-21'], final: ['2027-05-29'] },
  'Copa da Escócia': { fase32: ['2027-01-16'], oitavas: ['2027-02-06'], quartas: ['2027-03-06'], semifinal: ['2027-04-17'], final: ['2027-05-22'] },
  'ÖFB-Cup': { preliminar: ['2026-08-26'], oitavas: ['2026-10-28'], quartas: ['2027-02-10'], semifinal: ['2027-03-03'], final: ['2027-05-01'] },
  'Copa da Suíça': { preliminar: ['2026-09-23'], oitavas: ['2026-12-02'], quartas: ['2027-02-03'], semifinal: ['2027-05-01'], final: ['2027-06-06'] },
  'Copa da Grécia': { preliminar: ['2026-12-02'], quartas: ['2027-01-13'], semifinal: ['2027-02-03', '2027-02-10'], final: ['2027-05-22'] },
  'DBU Pokalen': { preliminar: ['2026-10-28'], quartas: ['2026-12-02'], semifinal: ['2027-02-14', '2027-03-03'], final: ['2027-05-06'] },
  'MOL Cup': { oitavas: ['2026-10-28'], quartas: ['2027-03-03'], semifinal: ['2027-04-21'], final: ['2027-05-19'] },
  'Copa da Polônia': { preliminar: ['2026-09-23'], fase32: ['2026-10-28'], oitavas: ['2026-12-02'], quartas: ['2027-03-03'], semifinal: ['2027-04-07'], final: ['2027-05-02'] },
  'Copa da Croácia': { preliminar: ['2026-12-02'], quartas: ['2027-03-03'], semifinal: ['2027-04-21'], final: ['2027-05-29'] },
  'Cupa României': { preliminar: ['2026-09-23'], fase32: ['2026-10-28'], oitavas: ['2026-12-02'], quartas: ['2027-03-03'], semifinal: ['2027-04-21'], final: ['2027-05-12'] },
  'Magyar Kupa': { preliminar: ['2026-10-28'], oitavas: ['2027-02-10'], quartas: ['2027-03-03'], semifinal: ['2027-04-21'], final: ['2027-05-08'] },
  'Copa da Ucrânia': { preliminar: ['2026-09-23'], oitavas: ['2026-10-28'], quartas: ['2027-03-03'], semifinal: ['2027-04-21'], final: ['2027-05-19'] },
  'Copa da Sérvia': { preliminar: ['2026-09-23'], oitavas: ['2027-02-17'], quartas: ['2027-03-03'], semifinal: ['2027-04-07'], final: ['2027-05-12'] },
  'Copa da Rússia': {
    liga: ['2027-03-03', '2027-03-17'], regioes: ['2027-03-17'], regioes_etapa2: ['2027-04-07'], liga_quartas: ['2027-04-07', '2027-04-21'], regioes_quartas: ['2027-04-21'], regioes_quartas2: ['2027-05-05'],
    liga_semifinal: ['2027-05-05', '2027-05-19'], regioes_semifinal: ['2027-05-19'], preliminar: ['2026-08-26'], fase32: ['2026-09-23'], oitavas: ['2026-10-28'], quartas: ['2027-03-17'], semifinal: ['2027-04-21'], final: ['2027-06-06'],
  },
  'Copa da Bulgária': { preliminar: ['2026-09-23'], oitavas: ['2026-10-28'], quartas: ['2027-03-03'], semifinal: ['2027-04-14', '2027-04-28'], final: ['2027-05-19'] },
  'Copa da Eslováquia': { preliminar: ['2027-02-10'], oitavas: ['2027-02-24'], quartas: ['2027-03-10'], semifinal: ['2027-04-07'], final: ['2027-05-01'] },
  'Copa da Eslovênia': { preliminar: ['2026-10-28'], quartas: ['2027-03-03'], semifinal: ['2027-04-14'], final: ['2027-05-12'] },
  'Copa do Estado de Israel': { preliminar: ['2026-12-16'], oitavas: ['2027-01-13'], quartas: ['2027-02-03'], semifinal: ['2027-04-28'], final: ['2027-05-26'] },
  'Copa de Chipre': { preliminar: ['2026-12-02'], oitavas: ['2027-01-20'], quartas: ['2027-02-10'], semifinal: ['2027-04-14', '2027-04-28'], final: ['2027-05-29'] },
  'Copa do Rei da Arábia Saudita': { preliminar: ['2026-08-18'], oitavas: ['2027-01-12'], quartas: ['2027-02-02'], semifinal: ['2027-05-05'], final: ['2027-06-02'] },
  'Copa do Egito': { preliminar: ['2026-11-18'], oitavas: ['2027-01-13'], quartas: ['2027-02-24'], semifinal: ['2027-04-28'], final: ['2027-05-22'] },
  'Copa da Argélia': { preliminar: ['2027-01-13'], fase64: ['2027-01-22'], fase32: ['2027-02-10'], oitavas: ['2027-03-03'], quartas: ['2027-04-07'], semifinal: ['2027-04-21'], final: ['2027-05-01'] },
};

/**
 * Torneios da Uefa em 2026–27, com as datas anunciadas (fontes em uefa.ts). A Uefa espalha cada rodada por dois ou três dias; o jogo usa um: quarta-feira na
 * Liga dos Campeões, quinta nas outras duas.
 */
const UEFA: Readonly<Record<string, Record<string, string[]>>> = {
  'Liga dos Campeões da UEFA': {
    liga: ['2026-09-09', '2026-10-14', '2026-10-21', '2026-11-04', '2026-11-25', '2026-12-09', '2027-01-20', '2027-01-27'],
    repescagem: ['2027-02-17', '2027-02-24'], oitavas: ['2027-03-10', '2027-03-17'], quartas: ['2027-04-07', '2027-04-14'], semifinal: ['2027-04-28', '2027-05-05'], final: ['2027-06-05'],
  },
  'Liga Europa da UEFA': {
    liga: ['2026-09-17', '2026-10-15', '2026-10-22', '2026-11-05', '2026-11-26', '2026-12-10', '2027-01-21', '2027-01-28'],
    repescagem: ['2027-02-18', '2027-02-25'], oitavas: ['2027-03-11', '2027-03-18'], quartas: ['2027-04-08', '2027-04-15'], semifinal: ['2027-04-29', '2027-05-06'], final: ['2027-05-26'],
  },
  'Liga Conferência da UEFA': {
    liga: ['2026-10-15', '2026-10-22', '2026-11-05', '2026-11-26', '2026-12-10', '2026-12-17'],
    repescagem: ['2027-02-18', '2027-02-25'], oitavas: ['2027-03-11', '2027-03-18'], quartas: ['2027-04-08', '2027-04-15'], semifinal: ['2027-04-29', '2027-05-06'], final: ['2027-06-02'],
  },
};

/** n dos dias dados, espalhados por igual, sempre com o último. */
const some = (n: number, days: readonly string[]): string[] => Array.from({ length: n }, (_, i) => days[n === 1 ? days.length - 1 : Math.round(i * (days.length - 1) / (n - 1))]!);

/** Uma rodada por fim de semana, contando para trás desde a última; o que não cabe vai para o meio da semana, espalhado. Não é a tabela real de jogos. */
function rounds(n: number, s: Season, from: string): string[] {
  const breaks = s.pause ? [...FIFA, s.pause] : s.winter ? [...FIFA, WINTER] : FIFA, free = (t: number): boolean => !breaks.some(([a, b]) => iso(t) >= a && iso(t) <= b), weekends: string[] = [], midweeks: string[] = [];
  for (let t = time(s.to); t >= time(from); t -= 7 * DAY) {
    if (free(t)) weekends.unshift(iso(t));
    // Quatro dias antes de uma rodada e três depois da anterior: quarta-feira, para quem joga aos domingos.
    if (free(t) && free(t - 4 * DAY) && t - 4 * DAY >= time(from)) midweeks.unshift(iso(t - 4 * DAY));
  }
  if (n <= weekends.length) return some(n, weekends);
  if (n - weekends.length > midweeks.length) throw new Error(`não cabem ${n} rodadas de ${from} a ${s.to}`);
  return [...weekends, ...some(n - weekends.length, midweeks)].sort();
}

/** Datas da temporada 2026–27 de uma liga ou de um mata-mata de acesso. whole: rodadas da primeira fase. remaining: rodadas que faltam, se ela já estava em andamento quando o mundo nasceu. */
export function europeanDates(name: string, whole: number, remaining?: number): Record<string, string[]> | null {
  const s = LEAGUES[name], uefa = UEFA[name];
  if (uefa) return remaining === undefined ? uefa : { ...uefa, liga: uefa['liga']!.slice(uefa['liga']!.length - remaining) };
  if (!s) return CUPS[name] ?? PLAYOFFS[name] ?? null;
  return { liga: remaining === undefined ? rounds(whole, s, s.from) : rounds(remaining, s, s.resume ?? FOUNDED), ...s.knockout };
}
