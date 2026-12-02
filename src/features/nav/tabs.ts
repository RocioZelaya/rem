import { getKvJson, setKv, useQuery } from '@/db';
import type { IconName } from '@/components/Icon';
import { t, type Messages } from '@/i18n';

/** Secciones del nav bar. La agenda está siempre; el resto se puede ocultar y reordenar. */
export interface TabDef {
  name: string;
  title: string;
  icon: IconName;
  locked?: boolean;
}

/** `name` es la ruta (y lo que se guarda); el título se traduce al leerlo */
const tab = (name: string, key: keyof Messages['money']['tabs'], icon: IconName, locked?: boolean): TabDef => ({
  name,
  get title() {
    return t(`money.tabs.${key}`);
  },
  icon,
  ...(locked ? { locked } : {}),
});

const TAB_DEFS: TabDef[] = [
  tab('index', 'index', 'calendar', true),
  tab('fases', 'fases', 'moon'),
  tab('brainrot', 'brainrot', 'heart'),
  tab('notas', 'notas', 'note'),
  tab('girl-math', 'girlMath', 'coins'),
  tab('kindle', 'kindle', 'book'),
];

const KEY = 'visible_tabs';
const DEFAULT_VISIBLE = TAB_DEFS.map((t) => t.name);

export interface TabPrefs {
  /** Orden de todas las secciones */
  order: string[];
  /** Secciones que se muestran */
  visible: string[];
}

/**
 * Completa con secciones nuevas que todavía no estaban guardadas y garantiza la agenda primero.
 * Una sección que no estaba en el orden guardado es nueva: aparece visible (después se puede ocultar).
 */
export function normalizePrefs(saved: Partial<TabPrefs> | null): TabPrefs {
  const known = new Set(TAB_DEFS.map((t) => t.name));
  const order = [...(saved?.order ?? []).filter((n) => known.has(n))];
  const added = TAB_DEFS.map((t) => t.name).filter((n) => !order.includes(n));
  order.push(...added);
  const withoutIndex = order.filter((n) => n !== 'index');
  const visible = new Set([...(saved?.visible ?? DEFAULT_VISIBLE).filter((n) => known.has(n)), ...(saved ? added : [])]);
  visible.add('index');
  return { order: ['index', ...withoutIndex], visible: ['index', ...withoutIndex].filter((n) => visible.has(n)) };
}

export const getTabPrefs = () => normalizePrefs(getKvJson<Partial<TabPrefs> | null>(KEY, null));
export const saveTabPrefs = (p: TabPrefs) => setKv(KEY, JSON.stringify(normalizePrefs(p)));
export const useTabPrefs = () => useQuery(getTabPrefs);
export const tabDef = (name: string) => TAB_DEFS.find((t) => t.name === name);

/**
 * Deslizar a los costados (NAV-07). `dir` 1 = siguiente (deslizar hacia la izquierda), -1 = anterior.
 * Sección visible vecina en el orden de la barra; null en los bordes (no da la vuelta) o si la actual no se ve.
 */
export function nextSection(visible: readonly string[], current: string, dir: 1 | -1): string | null {
  const i = visible.indexOf(current);
  if (i < 0) return null;
  return visible[i + dir] ?? null;
}

/** Chip vecino del elegido; null en el borde (ahí el deslizamiento sigue a la sección vecina) */
export function nextChip<T>(values: readonly T[], current: T, dir: 1 | -1): T | null {
  const i = values.indexOf(current);
  if (i < 0) return null;
  const n = i + dir;
  return n >= 0 && n < values.length ? values[n] : null;
}
