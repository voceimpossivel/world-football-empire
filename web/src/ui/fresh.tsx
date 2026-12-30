import { Bar } from './kit.tsx';

/** Condição física, de 0 a 1: verde para quem está inteiro, âmbar para quem pede cuidado, vermelho para quem está no limite. O número ao lado diz o mesmo que a cor. */
export const freshBand = (v: number) => (v < .6 ? 'spent' : v < .75 ? 'tired' : 'fresh');
export const Fresh = ({ value }: { value: number }) => <span className="freshness" data-band={freshBand(value)}><Bar value={value * 100} /></span>;
