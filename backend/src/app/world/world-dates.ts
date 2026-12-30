import { mix, some, sundays, y } from './continental-dates.ts';

/** Ligas de ano civil de fora da América do Sul. As do México e da Noruega seguem as rodadas publicadas; nas outras, começo, fim e pausa. */
export const WORLD_DATES: Readonly<Record<string, () => Record<string, string[]>>> = {
  'Liga MX': () => ({
    clausura: y('01-10', '01-17', '01-24', '01-31', '02-07', '02-13', '02-21', '02-28', '03-07', '03-14', '03-21', '04-04', '04-11', '04-18', '04-25', '05-02', '05-09'),
    clausura_quartas: y('05-12', '05-16'), clausura_semifinal: y('05-19', '05-23'), clausura_final: y('05-27', '05-30'),
    // Estimadas, com a final na semana em que foi a de 2026.
    apertura: sundays('07-04', '11-07'), apertura_quartas: y('11-18', '11-21'), apertura_semifinal: y('11-28', '12-02'), apertura_final: y('12-09', '12-12'),
  }),
  Eliteserien: () => ({ liga: y('03-13', '03-20', '04-04', '04-10', '04-17', '04-25', '05-02', '05-16', '05-22', '05-30', '06-05', '06-20', '06-23', '06-27', '07-18', '07-25', '08-01', '08-08', '08-15', '08-29',
    '09-05', '09-12', '09-19', '10-10', '10-17', '10-31', '11-07', '11-21', '11-28', '12-04') }),
  Allsvenskan: () => ({ liga: mix(sundays('04-04', '06-06'), sundays('07-04', '11-28'), y('10-27')) }),
  'K League 1': () => ({ liga: some(39, mix(sundays('02-28', '12-05'), y('04-21', '05-05', '07-21', '08-18', '10-27'))) }),
};
