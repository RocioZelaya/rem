import seed from './plants.seed.json';
import { normalize, searchTerms } from '@/lib/text';

export type Season = 'verano' | 'otono' | 'invierno' | 'primavera';

export interface Species {
  id: string;
  name: string;
  aka: string[];
  scientific: string;
  cats: 'safe' | 'toxic';
  catsNote: string;
  light: Record<Season, string>;
  /** horas de sol directo que tolera o necesita por día */
  sunHours: { min: number; max: number };
  /** días entre riegos en cada estación (maceta de interior típica) */
  water: Record<Season, number>;
  outdoor: boolean;
}

/** Plantas comunes incluidas en rem (gatos según la lista de ASPCA) */
export const SPECIES = seed.plants as Species[];
// la fuente (seed.source) se muestra traducida: plants.catalogSource en src/i18n

const byId = new Map(SPECIES.map((s) => [s.id, s]));
export const speciesById = (id: string | null) => (id ? (byId.get(id) ?? null) : null);

/** Busca por nombre común, otros nombres o nombre científico (sin tildes, todas las palabras) */
export function searchSpecies(query: string): Species[] {
  const terms = searchTerms(query);
  if (!terms.length) return SPECIES;
  return SPECIES.filter((s) => {
    const hay = normalize([s.name, ...s.aka, s.scientific].join(' '));
    return terms.every((t) => hay.includes(t));
  });
}
