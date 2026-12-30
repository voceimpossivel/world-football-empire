const DAY = 86_400_000, time = (iso: string): number => Date.parse(`${iso}T00:00:00Z`), iso = (t: number): string => new Date(t).toISOString().slice(0, 10);
/** Datas FIFA de 2027: as ligas param. */
const FIFA = [['2027-03-22', '2027-03-30'], ['2027-06-07', '2027-06-15'], ['2027-09-20', '2027-10-05'], ['2027-11-08', '2027-11-16']] as const;
export const y = (...days: string[]): string[] => days.map((d) => `2027-${d}`);
/** Os domingos de um intervalo, sem as datas FIFA. */
export const sundays = (a: string, b: string): string[] => {
  const out: string[] = [];
  for (let t = time(`2027-${a}`); t <= time(`2027-${b}`); t += DAY) if (new Date(t).getUTCDay() === 0 && !FIFA.some(([x, z]) => iso(t) >= x && iso(t) <= z)) out.push(iso(t));
  return out;
};
/** n dos dias dados, espalhados por igual. */
export const some = (n: number, days: readonly string[]): string[] => Array.from({ length: n }, (_, i) => days[Math.round(i * (days.length - 1) / (n - 1))]!);
export const mix = (...lists: string[][]): string[] => lists.flat().sort();

/**
 * Ligas dos outros países da Conmebol. Começo e fim seguem o que cada liga anunciou; as rodadas são aos domingos, com quartas-feiras que a
 * Libertadores não usa quando faltam domingos. Não é a tabela real.
 */
const LEAGUES: Readonly<Record<string, () => Record<string, string[]>>> = {
  'Primera División': () => ({
    apertura: sundays('01-24', '05-09'), apertura_oitavas: y('05-16'), apertura_quartas: y('05-23'), apertura_semifinal: y('05-30'), apertura_final: y('06-06'),
    clausura: sundays('07-04', '10-17'), clausura_oitavas: y('11-21'), clausura_quartas: y('11-28'), clausura_semifinal: y('12-05'), clausura_final: y('12-12'),
  }),
  'Liga AUF': () => ({ apertura: sundays('03-21', '07-11'), clausura: some(15, sundays('07-18', '11-07')), semifinal: y('11-21'), final: y('11-28', '12-05') }),
  'Copa de la Liga AUF': () => ({ grupos: sundays('01-24', '03-07'), final: y('03-14') }),
  'Liga de Primera': () => ({ liga: some(30, sundays('01-31', '12-05')) }),
  'Liga DIMAYOR': () => ({
    apertura: mix(sundays('01-24', '05-02'), y('01-27', '02-03', '03-17', '03-31', '04-21')), apertura_quadrangular: y('05-09', '05-12', '05-16', '05-23', '05-30', '06-02'), apertura_final: y('06-06', '06-17'),
    clausura: mix(sundays('07-11', '10-31'), y('07-14', '08-04', '08-25', '09-01')), clausura_quadrangular: y('11-03', '11-07', '11-18', '11-21', '11-25', '11-28'), clausura_final: y('12-05', '12-12'),
  }),
  'LigaPro Serie A': () => ({
    liga: some(30, sundays('01-31', '10-17')), permanencia: y('10-24', '10-31', '11-07', '11-18', '11-21', '11-28'), repescagem: y('10-24'), quartas: y('10-31', '11-07'), semifinal: y('11-21', '11-28'), final: y('12-05', '12-12'),
  }),
  'Liga 1': () => ({ apertura: sundays('01-24', '05-23'), clausura: sundays('06-20', '10-24'), semifinal: y('10-31', '11-07'), final: y('11-21', '11-28') }),
  'Primera Nacional': () => ({
    zonas: mix(sundays('02-14', '10-17'), some(34 - sundays('02-14', '10-17').length, y('02-24', '03-10', '04-14', '05-05', '05-19', '07-14', '08-04', '08-25'))), final: y('10-24'), reducido_oitavas: y('10-24'),
    reducido_quartas: y('10-31', '11-07'), reducido_semifinal: y('11-18', '11-25'), reducido_final: y('12-05'),
  }),
  'Liga de Ascenso': () => ({ liga: some(30, sundays('02-21', '10-31')), liguilla_quartas: y('11-03', '11-07'), liguilla_semifinal: y('11-18', '11-21'), liguilla_final: y('11-25', '11-28') }),
  'División Intermedia': () => ({ liga: mix(sundays('04-04', '10-31'), y('04-21', '08-25')) }),
  'Segunda División AUF': () => ({ competencia: sundays('03-07', '04-25'), liga: mix(sundays('05-02', '11-07'), y('08-25')), semifinal: y('11-18', '11-21'), final: y('11-28', '12-05') }),
  'LigaPro Serie B': () => ({ liga: mix(sundays('03-21', '08-08'), y('04-21', '05-19', '07-14')), acesso: sundays('08-15', '10-31'), queda: sundays('08-15', '10-31') }),
  'Torneo DIMAYOR': () => ({
    apertura: some(15, sundays('01-31', '05-16')), apertura_quadrangular: y('05-19', '05-23', '05-26', '05-30', '06-02', '06-06'), apertura_final: y('06-17', '06-20'),
    clausura: mix(sundays('07-11', '10-17'), y('07-14', '08-25')), clausura_quadrangular: y('10-20', '10-24', '10-27', '10-31', '11-03', '11-07'), clausura_final: y('11-18', '11-21'), final: y('11-25', '11-28'), repescagem: y('12-02', '12-05'),
  }),
  'Liga 2': () => ({ regional: some(18, sundays('03-14', '08-22')), grupos: y('09-05', '09-12', '09-19', '10-10', '10-17', '10-24'), semifinal: y('10-31', '11-07'), repescagem: y('11-14'), final: y('11-14'), acesso: y('11-21') }),
  'Copa de Primera': () => ({ apertura: mix(sundays('01-31', '06-27'), y('03-17', '04-21')), clausura: mix(sundays('07-11', '12-12'), y('08-25', '11-03')) }),
  'Torneio por grupos da Bolívia': () => ({ grupos: sundays('01-31', '05-09'), quartas: y('05-16', '05-23'), semifinal: y('05-30', '06-03'), final: y('06-06', '06-17') }),
  'División Profesional': () => ({ liga: mix(sundays('06-20', '12-12'), y('07-07', '07-14', '08-04', '08-25', '09-01', '10-27', '11-03')) }),
  'Liga FUTVE': () => ({
    apertura: sundays('01-24', '04-25'), apertura_quartas: y('05-02', '05-09'), apertura_semifinal: y('05-16', '05-23'), apertura_final: y('05-30', '06-06'),
    clausura: sundays('06-27', '09-19'), clausura_quartas: y('10-10', '10-17'), clausura_semifinal: y('10-24', '10-31'), clausura_final: y('11-07', '11-18'), final: y('11-28', '12-05'),
  }),
};
const AFC_TWO_KNOCKOUT = {
  oitavas_oeste: y('02-10', '02-17'), oitavas_leste: y('02-11', '02-18'), quartas_oeste: y('03-03', '03-17'), quartas_leste: y('03-11', '03-18'),
  semifinal_oeste: y('04-06', '04-13'), semifinal_leste: y('04-07', '04-14'), final: y('05-15'),
};
const CAF_KNOCKOUT = { quartas: y('02-27', '03-06'), semifinal: y('04-10', '04-17'), final: y('05-15', '05-22') };
const CAF_CUP_KNOCKOUT = { quartas: y('02-28', '03-07'), semifinal: y('04-11', '04-18'), final: y('05-09', '05-16') };
const AFC_KNOCKOUT = { oitavas_oeste: y('03-09', '03-16'), oitavas_leste: y('03-10', '03-17'), quartas: y('04-24'), semifinal: y('04-28'), final: y('05-01') };
/** Libertadores às quartas e Sul-Americana às quintas. As datas do meio da fase de grupos são suposição: só começo e fim foram achados. */
export const CONMEBOL_DATES: Readonly<Record<string, () => Record<string, string[]>>> = {
  ...LEAGUES,
  'Copa Libertadores': () => ({
    fase1: y('02-03', '02-10'), fase2: y('02-17', '02-24'), fase3: y('03-03', '03-10'), grupos: y('04-07', '04-14', '04-28', '05-05', '05-19', '05-26'),
    oitavas: y('08-11', '08-18'), quartas: y('09-08', '09-15'), semifinal: y('10-13', '10-20'), final: y('11-27'),
  }),
  'Recopa Sul-Americana': () => ({ final: y('02-18', '02-25') }),
  // Uma data por jogo de cada fase: na vida real a primeira fase vai de 2 a 25 de fevereiro, e as outras duram de dois a três dias.
  'Copa dos Campeões da Concacaf': () => ({ fase1: y('02-17', '02-24'), oitavas: y('03-10', '03-17'), quartas: y('04-07', '04-14'), semifinal: y('04-28', '05-05'), final: y('06-05') }),
  // Fim da temporada 2026–27: na vida real cada rodada ocupa dois dias, as oitavas vão de 1 a 17 de março e as finais de 23 de abril a 1º de maio.
  'Liga dos Campeões da AFC 2027': () => ({ oeste: y('02-09', '02-15'), leste: y('02-10', '02-16'), ...AFC_KNOCKOUT }),
  // Os grupos acabaram em dezembro. Na vida real cada fase do mata-mata ocupa dois dias em cada região.
  'Segunda Liga dos Campeões da AFC 2027': () => ({ oeste: [], leste: [], ...AFC_TWO_KNOCKOUT }),
  'Segunda Liga dos Campeões da AFC': () => ({
    oeste: ['09-16', '10-14', '10-28', '11-04', '11-25', '12-09'].map((d) => `2026-${d}`), leste: ['09-17', '10-15', '10-29', '11-05', '11-26', '12-03'].map((d) => `2026-${d}`), ...AFC_TWO_KNOCKOUT,
  }),
  // As semanas da de 2026: a FIFA ainda não marcou a de 2027.
  'Copa Intercontinental da FIFA': () => ({ pacifico_previa: y('08-25'), pacifico: y('09-18'), derbi: y('12-08'), challenger: y('12-11'), final: y('12-15') }),
  // Cada rodada ocupa três dias na vida real; a quarta, de 8 a 10 de janeiro, fica no dia em que o mundo abre. A final está anunciada entre 9 e 31 de maio.
  'Liga dos Campeões da CAF 2027': () => ({ grupos: y('01-10', '01-16', '01-23'), ...CAF_KNOCKOUT }),
  'Liga dos Campeões da CAF': () => ({ grupos: ['2026-11-28', '2026-12-05', '2026-12-19', ...y('01-09', '01-16', '01-23')], ...CAF_KNOCKOUT }),
  // Os mesmos fins de semana, com o mata-mata um dia depois do da Liga dos Campeões. O dia da final não está anunciado: uma semana antes da outra.
  'Copa da Confederação da CAF 2027': () => ({ grupos: y('01-10', '01-17', '01-24'), ...CAF_CUP_KNOCKOUT }),
  'Copa da Confederação da CAF': () => ({ grupos: ['2026-11-29', '2026-12-06', '2026-12-20', ...y('01-10', '01-17', '01-24')], ...CAF_CUP_KNOCKOUT }),
  // As seguintes repetem as semanas da de 2026–27.
  'Liga dos Campeões da AFC': () => ({
    oeste: [...['09-15', '10-13', '10-27', '11-03', '11-24', '12-08'].map((d) => `2026-${d}`), ...y('02-09', '02-16')], leste: [...['09-16', '10-14', '10-28', '11-04', '11-25', '12-02'].map((d) => `2026-${d}`), ...y('02-10', '02-17')], ...AFC_KNOCKOUT,
  }),
  'Copa Sul-Americana': () => ({
    fase1: y('02-24', '03-03'), grupos: y('04-08', '04-15', '04-29', '05-06', '05-20', '05-27'), playoff: y('07-22', '07-29'),
    oitavas: y('08-12', '08-19'), quartas: y('09-09', '09-16'), semifinal: y('10-14', '10-21'), final: y('11-20'),
  }),
};
