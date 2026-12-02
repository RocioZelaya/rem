import { all, first, run, tx } from './index';
import type { Recipe, RecipeRow } from './types';
import { newId } from '@/lib/random';
import type { PhaseKey } from '@/theme/tokens';
import { t } from '@/i18n';

/** La fila guarda los ingredientes como JSON; afuera del repo siempre son una lista */
const toRecipe = (r: RecipeRow): Recipe => ({ ...r, ingredients: JSON.parse(r.ingredients) as string[] });

export const recipes = {
  byPhase: (phase: PhaseKey) =>
    all<RecipeRow>('SELECT * FROM recipes WHERE phase = ? ORDER BY favorite DESC, category, title', [phase]).map(toRecipe),
  get(id: string): Recipe | null {
    const r = first<RecipeRow>('SELECT * FROM recipes WHERE id = ?', [id]);
    return r ? toRecipe(r) : null;
  },
  save(r: Omit<Recipe, 'id' | 'source'> & { id?: string }) {
    if (r.id) {
      run('UPDATE recipes SET phase=?, category=?, title=?, ingredients=?, note=?, favorite=? WHERE id=?', [
        r.phase, r.category, r.title, JSON.stringify(r.ingredients), r.note, r.favorite, r.id,
      ]);
      return r.id;
    }
    const id = newId();
    run('INSERT INTO recipes (id,phase,category,title,ingredients,note,favorite,source) VALUES (?,?,?,?,?,?,?,?)', [
      id, r.phase, r.category, r.title, JSON.stringify(r.ingredients), r.note, r.favorite, 'user',
    ]);
    return id;
  },
  toggleFavorite: (id: string, fav: boolean) => run('UPDATE recipes SET favorite = ? WHERE id = ?', [fav ? 1 : 0, id]),
  remove: (id: string) => run('DELETE FROM recipes WHERE id = ?', [id]),
  /** Importa un JSON con forma { recipes: [{phase, category, title, ingredients[]}] } o un array directo */
  importJson(raw: string): number {
    const parsed = JSON.parse(raw);
    const list: unknown[] = Array.isArray(parsed) ? parsed : parsed?.recipes;
    if (!Array.isArray(list)) throw new Error(t('common.recipesFileInvalid'));
    const valid = ['menstrual', 'folicular', 'ovular', 'lutea'];
    let n = 0;
    tx(() => {
      for (const item of list) {
        const r = item as Partial<{ phase: string; category: string; title: string; ingredients: string[]; note: string }>;
        if (!r.title || !r.phase || !valid.includes(r.phase)) continue;
        if (first('SELECT id FROM recipes WHERE title = ? AND phase = ?', [r.title, r.phase])) continue;
        run('INSERT INTO recipes (id,phase,category,title,ingredients,note,favorite,source) VALUES (?,?,?,?,?,?,0,?)', [
          newId(), r.phase, r.category ?? 'Otras', r.title, JSON.stringify(r.ingredients ?? []), r.note ?? null, 'import',
        ]);
        n++;
      }
    });
    return n;
  },
};
