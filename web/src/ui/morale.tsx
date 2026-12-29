import { useUi } from '../app/context.tsx';

/** A API manda de -1 (abatido) a 1 (confiante), com zero no meio. Na tela, cinco faixas com nome: o número exato não ajuda a decidir. */
export const moraleBand = (m: number) => (m <= -.45 ? 'low' : m < -.15 ? 'down' : m <= .15 ? 'normal' : m < .45 ? 'up' : 'high');
const TURN = { low: 90, down: 45, normal: 0, up: -45, high: -90 } as const;

/** Seta de momento: aponta para cima, para o lado ou para baixo, então a cor nunca é a única pista. Sem texto ao lado, o nome da faixa vai para o leitor de tela. */
export function Morale({ value, bare = false }: { value: number; bare?: boolean }) {
  const { i18n: { t } } = useUi();
  const band = moraleBand(value);
  return <span className="morale" data-band={band} title={bare ? t(`morale.${band}`) : undefined}><svg viewBox="0 0 16 16" aria-hidden="true"><path transform={`rotate(${TURN[band]} 8 8)`} d="M2.500 8h10M8.500 3.500 13 8l-4.500 4.500" /></svg><span className={bare ? 'sr' : undefined}>{t(`morale.${band}`)}</span></span>;
}
