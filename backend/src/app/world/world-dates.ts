import { mix, some, sundays, y } from './continental-dates.ts';

const days = (list: string): string[] => list.trim().split(/\s+/);
/** Os sábados da MLS de julho a abril, fora das datas FIFA e da pausa de inverno, e cinco quartas-feiras. Como nas outras, escritas para 2026–27. */
const MLS_ROUNDS = days(`2026-07-25 2026-08-01 2026-08-08 2026-08-15 2026-08-19 2026-08-22 2026-08-29 2026-09-05 2026-09-12 2026-09-16 2026-09-19 2026-10-10 2026-10-17 2026-10-21 2026-10-24 2026-10-31 2026-11-07
  2026-11-21 2026-11-28 2026-12-05 2026-12-12 2027-02-06 2027-02-13 2027-02-20 2027-02-24 2027-02-27 2027-03-06 2027-03-10 2027-03-13 2027-03-20 2027-04-03 2027-04-10 2027-04-17 2027-04-24`);
/** Ligas de ano civil de fora da América do Sul. As do México e da Noruega seguem as rodadas publicadas; nas outras, começo, fim e pausa. */
export const WORLD_DATES: Readonly<Record<string, () => Record<string, string[]>>> = {
  // Começo, fim das conferências e semana da final são os anunciados. O calendário inteiro só vale de 2027–28 em diante.
  'Major League Soccer': () => ({ conferencias: y('02-20', '02-27', '03-06', '03-10', '03-13', '03-17', '03-20', '04-03', '04-10', '04-14', '04-17', '04-21', '04-24', '05-01', '05-08'),
    oitavas: y('05-12'), quartas: y('05-16'), semifinal: y('05-22'), final: y('05-30') }),
  'Major League Soccer 2028': () => ({ divisoes: MLS_ROUNDS.slice(0, 5), geral: MLS_ROUNDS.slice(5, 29), divisoes_final: MLS_ROUNDS.slice(29), oitavas: y('05-01', '05-05'), quartas: y('05-09', '05-13'), semifinal: y('05-19'), final: y('05-29') }),
  'Liga MX': () => ({
    clausura: y('01-10', '01-17', '01-24', '01-31', '02-07', '02-13', '02-21', '02-28', '03-07', '03-14', '03-21', '04-04', '04-11', '04-18', '04-25', '05-02', '05-09'),
    clausura_quartas: y('05-12', '05-16'), clausura_semifinal: y('05-19', '05-23'), clausura_final: y('05-27', '05-30'),
    // Estimadas, com a final na semana em que foi a de 2026.
    apertura: sundays('07-04', '11-07'), apertura_quartas: y('11-18', '11-21'), apertura_semifinal: y('11-28', '12-02'), apertura_final: y('12-09', '12-12'),
  }),
  // As do Clausura são as publicadas, um dia por rodada; as do Apertura, estimadas.
  'Liga de Expansión MX': () => ({
    clausura: y('01-16', '01-23', '01-30', '02-06', '02-13', '02-20', '02-27', '03-06', '03-13', '03-20', '03-27', '04-03', '04-10', '04-17', '04-24'),
    clausura_quartas: y('04-28', '05-01'), clausura_semifinal: y('05-05', '05-09'), clausura_final: y('05-15', '05-22'),
    apertura: sundays('07-11', '10-31'), apertura_quartas: y('11-07', '11-13'), apertura_semifinal: y('11-20', '11-24'), apertura_final: y('11-28', '12-04'),
  }),
  Eliteserien: () => ({ liga: y('03-13', '03-20', '04-04', '04-10', '04-17', '04-25', '05-02', '05-16', '05-22', '05-30', '06-05', '06-20', '06-23', '06-27', '07-18', '07-25', '08-01', '08-08', '08-15', '08-29',
    '09-05', '09-12', '09-19', '10-10', '10-17', '10-31', '11-07', '11-21', '11-28', '12-04') }),
  Allsvenskan: () => ({ liga: mix(sundays('04-04', '06-06'), sundays('07-04', '11-28'), y('10-27')) }),
  // Começo, fim e pausa de verão anunciados; as rodadas do meio são estimadas. O mata-mata fica depois da data FIFA de novembro.
  'OBOS-ligaen': () => ({ liga: some(30, mix(sundays('04-04', '06-27'), sundays('07-18', '11-07'), y('04-21', '05-12', '06-23', '08-25'))), playoff1: y('11-20'), playoff2: y('11-24'), playoff3: y('11-28') }),
  'Repescagem da Eliteserien': () => ({ final: y('12-08', '12-12') }),
  Superettan: () => ({ liga: some(30, mix(sundays('04-04', '06-27'), sundays('07-18', '11-07'), y('04-21', '05-12', '06-23', '08-25'))), playoff: y('11-20', '11-27') }),
  'Repescagem da Allsvenskan': () => ({ final: y('12-02', '12-05') }),
  // Começo e fim anunciados na China, na Irlanda, no Cazaquistão e na Finlândia; nas outras, as semanas de 2026.
  'Super League da China': () => ({ liga: some(30, sundays('02-28', '10-24')) }),
  'Premier Division da Irlanda': () => ({ liga: some(36, mix(sundays('02-07', '10-31'), y('04-21', '05-19', '08-18'))) }),
  'First Division da Irlanda': () => ({ liga: some(36, mix(sundays('02-07', '10-17'), y('04-21', '05-19', '08-18'))), semifinal: y('10-21', '10-24'), final: y('10-29') }),
  'Repescagem da Premier Division da Irlanda': () => ({ final: y('11-05') }),
  'Ykkösliiga': () => ({ liga: some(27, mix(sundays('04-04', '10-24'), y('04-21', '05-19', '08-18'))) }),
  'Repescagem da Jalkapalloliiga': () => ({ final: y('11-18', '11-21') }),
  Esiliiga: () => ({ liga: some(36, mix(sundays('03-07', '11-07'), y('04-21', '05-19', '07-21', '08-18'))) }),
  'Repescagem da Meistriliiga': () => ({ final: y('11-18', '11-21') }),
  'Premier Liga do Cazaquistão': () => ({ liga: some(30, sundays('03-07', '10-31')) }),
  Jalkapalloliiga: () => ({ liga: some(22, mix(sundays('04-04', '08-29'), y('04-21', '05-19', '08-18'))),
    titulo: y('09-05', '09-12', '09-15', '09-19', '10-10', '10-13', '10-17', '10-20', '10-24', '11-07'), permanencia: y('09-12', '09-19', '10-10', '10-17', '10-24') }),
  'Besta deild': () => ({ liga: some(22, mix(sundays('04-11', '09-05'), y('05-19', '08-18'))), titulo: y('09-12', '09-19', '10-10', '10-17', '10-24'), permanencia: y('09-12', '09-19', '10-10', '10-17', '10-24') }),
  '1. deild da Islândia': () => ({ liga: some(22, mix(sundays('05-02', '09-05'), y('05-19', '06-02', '06-16', '06-23', '07-07', '07-21', '08-04', '08-18'))), semifinal: y('09-09', '09-13'), final: y('09-18') }),
  Meistriliiga: () => ({ liga: mix(sundays('03-07', '11-07'), y('04-21', '05-19', '07-21', '08-18')) }),
  'Virslīga': () => ({ liga: mix(sundays('03-07', '11-07'), y('04-21', '05-19', '07-21', '08-18')) }),
  'Erovnuli Liga': () => ({ liga: some(36, mix(sundays('02-28', '12-05'), y('04-21', '08-18'))) }),
  'Erovnuli Liga 2': () => ({ liga: some(36, mix(sundays('02-28', '12-05'), y('04-21', '08-18'))) }),
  'Repescagem da Erovnuli Liga A': () => ({ final: y('12-09', '12-13') }),
  'Repescagem da Erovnuli Liga B': () => ({ final: y('12-09', '12-13') }),
  'Premier Liga de Belarus': () => ({ liga: some(30, sundays('03-21', '11-28')) }),
  'Premier Liga das Ilhas Faroé': () => ({ liga: some(27, sundays('03-07', '10-31')) }),
  '1. deild das Ilhas Faroé': () => ({ liga: some(27, sundays('03-07', '10-31')) }),
  'Canadian Premier League': () => ({ liga: some(28, mix(sundays('04-04', '10-10'), y('05-19', '06-23', '07-21', '08-18'))), semifinal: y('10-17', '10-24'), final: y('10-31') }),
  'K League 2': () => ({ liga: some(30, sundays('02-28', '11-28')) }),
  'Repescagem da K League 1': () => ({ final: y('12-09', '12-12') }),
  'K League 1': () => ({ liga: some(39, mix(sundays('02-28', '12-05'), y('04-21', '05-05', '07-21', '08-18', '10-27'))) }),
};
