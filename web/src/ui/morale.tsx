import { useUi } from '../app/context.tsx';

/** A API manda de -1 (abatido) a 1 (confiante), com zero no meio. Na tela, cinco faixas com nome: o número exato não ajuda a decidir. */
export const moraleBand = (m: number) => (m <= -.45 ? 'low' : m < -.15 ? 'down' : m <= .15 ? 'normal' : m < .45 ? 'up' : 'high');
const MOUTH = { low: 'M4.500 12q3.500-4.500 7 0', down: 'M5 11.500q3-2 6 0', normal: 'M5 11h6', up: 'M5 10.250q3 2.250 6 0', high: 'M4.250 9.500q3.750 5 7.500 0' } as const;

/** Rosto do ânimo: a boca muda em cada faixa, então a cor nunca é a única pista. Uma seta ao lado da condição parecia dizer que o físico caía. Sem texto ao lado, o nome da faixa vai para o leitor de tela. */
export function Morale({ value, bare = false }: { value: number; bare?: boolean }) {
  const { i18n: { t } } = useUi();
  const band = moraleBand(value);
  return <span className="morale" data-band={band} title={bare ? t(`morale.${band}`) : undefined}><svg viewBox="0 0 16 16" aria-hidden="true"><path d={`M5.500 6v.5M10.500 6v.5${MOUTH[band]}`} /></svg><span className={bare ? 'sr' : undefined}>{t(`morale.${band}`)}</span></span>;
}
