import { msg, t } from '@/i18n';
import type { PhaseKey } from '@/theme/tokens';

export interface PhaseInfo {
  key: PhaseKey;
  name: string;
  days: string;
  note: string;
}

/** Nombre, días y nota de cada fase, en el idioma de la app (antes salían de recipes.seed.json → phases) */
export const phaseInfo = (key: PhaseKey): PhaseInfo => ({ key, ...msg().cycle.phases[key] });

/** Nombre corto de la fase ("lútea" / "luteal") */
export const phaseName = (key: PhaseKey) => t(`cycle.phaseNames.${key}`);

type Seed = 'lino' | 'calabaza' | 'girasol' | 'sésamo';

/**
 * Ciclo de semillas: en la primera mitad (menstrual y folicular) lino + calabaza;
 * en la segunda (ovulatoria y lútea) girasol + sésamo. Una cucharada de cada una por día.
 */
export function seedsFor(phase: PhaseKey): [Seed, Seed] {
  // i18n-ok: claves de las semillas (se traducen en seedsLabel)
  return phase === 'menstrual' || phase === 'folicular' ? ['lino', 'calabaza'] : ['girasol', 'sésamo'];
}

// i18n-ok: clave de la semilla
const seedName = (s: Seed) => t(`cycle.seeds.${s === 'sésamo' ? 'sesamo' : s}`);

export const seedsLabel = (phase: PhaseKey) => {
  const [a, b] = seedsFor(phase);
  return t('cycle.seeds.pair', { a: seedName(a), b: seedName(b) });
};
