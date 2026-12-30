import { readFileSync } from 'node:fs';

/** Centro de treinamento real. Campo nulo: a fonte não diz; nunca é estimado. Limites: docs/ESTADIOS_REAIS.md. */
export interface TrainingCentre {
  /** Id do clube no catálogo. Um clube pode ter mais de um centro. */ club: string;
  name: string; city: string | null;
  use: 'professional' | 'youth' | 'both' | null;
  /** Campos de tamanho oficial. */ pitches: number | null;
  opened: number | null; source: string;
}
export const TRAINING_CENTRES = JSON.parse(readFileSync(new URL('./training-centres.json', import.meta.url), 'utf8')) as { readOn: string; centres: TrainingCentre[] };

export const centresOf = (club: string): TrainingCentre[] => TRAINING_CENTRES.centres.filter((c) => c.club === club);
