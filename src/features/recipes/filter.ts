import { t } from '@/i18n';
import { normalize } from '@/lib/text';


/** Filtro de recetas por ingrediente (sin tildes, sin mayúsculas, coincidencia parcial), tipo de comida y favoritas */

export interface FilterableRecipe {
  ingredients: string[];
  favorite: boolean | number;
  category?: string;
}

/** Orden de los tipos de comida que trae el recetario; los que agregue la usuaria van al final */
// i18n-ok: son los valores guardados en cada receta (el recetario semilla); se muestran con categoryLabel
const CATEGORY_ORDER = ['Desayunos', 'Sopas y cremas', 'Al horno / sartén', 'Tartas', 'Wraps', 'Ensaladas'];

/** Clave de i18n de cada tipo de comida del recetario, en el mismo orden */
const CATEGORY_KEYS = ['breakfast', 'soups', 'ovenPan', 'tarts', 'wraps', 'salads'] as const;

/** Cómo se ve un tipo de comida: los del recetario, traducidos; los que agregó ella, tal cual en minúscula */
export function categoryLabel(category: string): string {
  const i = CATEGORY_ORDER.indexOf(category);
  return i === -1 ? category.toLowerCase() : t(`cycle.recipes.categories.${CATEGORY_KEYS[i]}`);
}


/** Cada ingrediente elegido y cada palabra buscada tiene que aparecer en algún ingrediente */
export function filterRecipes<T extends FilterableRecipe>(
  list: T[],
  opts: { query?: string; selected?: string[]; onlyFavorites?: boolean; category?: string | null },
): T[] {
  const terms = [...(opts.selected ?? []), ...(opts.query ?? '').split(/[,\s]+/)].map(normalize).filter(Boolean);

  return list.filter((r) => {
    if (opts.onlyFavorites && !r.favorite) return false;
    if (opts.category && r.category !== opts.category) return false;
    const ings = r.ingredients.map(normalize);
    return terms.every((t) => ings.some((i) => i.includes(t)));
  });
}

/** Tipos de comida presentes en la lista, en el orden del recetario */
export function categories(list: FilterableRecipe[]): string[] {
  const found = [...new Set(list.map((r) => r.category).filter((c): c is string => !!c))];
  const rank = (c: string) => {
    const i = CATEGORY_ORDER.indexOf(c);
    return i === -1 ? CATEGORY_ORDER.length : i;
  };
  return found.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'es'));
}
