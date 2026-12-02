/**
 * KIN-09/KIN-10: buscar, filtrar por carpeta y ordenar lo que se ve en lecturas (sin dependencias, para poder probarlo).
 * Cada estantería pasa sus filas por `entryOfBook` / `entryOfFile` y después por `applyFilters`.
 */
import { shownBook } from './names';
import { dirOf, relFolder, titleFromFile } from './scan';

export type SortKey = 'default' | 'recent' | 'rating' | 'title' | 'author' | 'progress';

export interface KindleFilters {
  /** texto buscado en título o autor (sin tildes, parcial) */
  q: string;
  /** carpeta del Kindle relativa a /mnt/us ("koreader/Books/filosofia"), con sus subcarpetas; null = todas */
  folder: string | null;
  sort: SortKey;
}

export const DEFAULT_FILTERS: KindleFilters = { q: '', folder: null, sort: 'default' };

/**
 * Versión de lo guardado: antes de la 2 el orden por defecto era "recent" (último leído) y se guardaba así;
 * lo de antes con "recent" pasa al orden por defecto nuevo. Desde la 2, "recent" es una elección.
 */
export const FILTERS_VERSION = 2;

/** Clave en kv donde se recuerdan */
export const FILTERS_KEY = 'kindle_filters';

/** Lo que hace falta de cada fila para filtrar y ordenar */
export interface FilterEntry {
  title: string;
  author: string | null;
  folder: string | null;
  rating: number | null;
  progress: number | null;
  lastOpen: number | null;
  /** lo está leyendo (va primero en el orden por defecto) */
  reading: boolean;
  /** tiene reseña: texto o estrellas (va después de lo que está leyendo) */
  reviewed: boolean;
}

export const entryOfBook = (b: {
  title: string;
  authors: string | null;
  title_custom?: string | null;
  author_custom?: string | null;
  file_path: string | null;
  review_rating: number | null;
  review_text?: string | null;
  status?: string;
  progress: number;
  last_open: number | null;
}): FilterEntry => {
  const shown = shownBook(b);
  return {
    title: shown.title,
    author: shown.author,
    folder: b.file_path ? relFolder(dirOf(b.file_path)) : null,
    rating: b.review_rating,
    progress: b.progress,
    lastOpen: b.last_open,
    reading: b.status === 'reading',
    reviewed: !!b.review_rating || !!b.review_text?.trim(),
  };
};

export const entryOfFile = (f: { path: string; name: string; folder: string }, edited?: { path: string; title: string; author: string | null } | null): FilterEntry => ({
  title: edited && edited.path === f.path ? edited.title : titleFromFile(f.name),
  author: edited && edited.path === f.path ? edited.author : null,
  folder: f.folder,
  rating: null,
  progress: null,
  lastOpen: null,
  reading: false,
  reviewed: false,
});

/** Sin tildes ni mayúsculas, espacios colapsados */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Hay algo distinto de lo de siempre (búsqueda, carpeta u orden) */
export const filtersActive = (f: KindleFilters) => !!f.q.trim() || f.folder != null || f.sort !== DEFAULT_FILTERS.sort;

export const SORT_KEYS: SortKey[] = ['default', 'recent', 'rating', 'title', 'author', 'progress'];
/** En "sin leer" no hay reseña ni progreso ni última lectura ("recent" ahí es por carpeta) */
export const UNREAD_SORT_KEYS: SortKey[] = ['default', 'recent', 'title', 'author'];

/** Lo guardado en kv, sano aunque venga roto o de otra versión */
export function readFilters(raw: unknown): KindleFilters {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof KindleFilters | 'v', unknown>>;
  // lo guardado antes del orden por defecto nuevo traía "recent" porque era el de siempre
  const old = r.v !== FILTERS_VERSION && r.sort === 'recent';
  return {
    q: typeof r.q === 'string' ? r.q : '',
    folder: typeof r.folder === 'string' && r.folder ? r.folder : null,
    sort: !old && SORT_KEYS.includes(r.sort as SortKey) ? (r.sort as SortKey) : DEFAULT_FILTERS.sort,
  };
}

/** Lo que se guarda en kv (con la versión, ver FILTERS_VERSION) */
export const storedFilters = (f: KindleFilters) => JSON.stringify({ ...f, v: FILTERS_VERSION });

/** Carpetas presentes en estas filas, ordenadas */
export const foldersOf = (entries: FilterEntry[]) =>
  [...new Set(entries.flatMap((e) => (e.folder ? [e.folder] : [])))].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));

const byText = (a: string | null, b: string | null) => {
  // sin dato, al final
  if (!a) return b ? 1 : 0;
  if (!b) return -1;
  return a.localeCompare(b, 'es', { sensitivity: 'base', numeric: true });
};
/** De mayor a menor, sin dato al final */
const byDesc = (a: number | null, b: number | null) => (a == null ? (b == null ? 0 : 1) : b == null ? -1 : b - a);

/** La carpeta está en `folder` o adentro (por tramos de la ruta: "filo" no incluye "filosofia") */
export const inFolder = (path: string | null, folder: string) => !!path && (path === folder || path.startsWith(`${folder}/`));

/**
 * Filtra y ordena. "default": primero lo que está leyendo, después lo que tiene reseña, después por título.
 * "recent" deja el orden en que vienen (la base ya los trae por última lectura; los sin leer, por carpeta).
 * El orden es estable: los empates quedan como venían.
 */
export function applyFilters<T>(items: T[], entryOf: (x: T) => FilterEntry, f: KindleFilters): T[] {
  const q = fold(f.q);
  const rows = items.map((item, i) => ({ item, i, e: entryOf(item) }));
  const kept = rows.filter(({ e }) => {
    if (f.folder != null && !inFolder(e.folder, f.folder)) return false;
    if (!q) return true;
    return fold(e.title).includes(q) || (!!e.author && fold(e.author).includes(q));
  });
  const cmp = (a: FilterEntry, b: FilterEntry): number => {
    switch (f.sort) {
      case 'rating':
        return byDesc(a.rating, b.rating) || byDesc(a.lastOpen, b.lastOpen);
      case 'progress':
        return byDesc(a.progress, b.progress);
      case 'title':
        return byText(a.title, b.title);
      case 'author':
        return byText(a.author, b.author) || byText(a.title, b.title);
      case 'recent':
        return 0;
      default:
        return Number(b.reading) - Number(a.reading) || Number(b.reviewed) - Number(a.reviewed) || byText(a.title, b.title);
    }
  };
  return kept.sort((a, b) => cmp(a.e, b.e) || a.i - b.i).map((r) => r.item);
}

/** Raíces de ajustes ("/mnt/us/koreader/Books") relativas a /mnt/us, de la más larga a la más corta */
const relRoots = (roots: string[]) =>
  roots
    .map((r) => r.replace(/^\/mnt\/us\/?/, '').replace(/\/$/, ''))
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

/**
 * Nombre corto de una carpeta para los chips: relativa a su carpeta con libros ("ficcion › sagas");
 * la carpeta con libros misma, con su último nombre ("Books"). `roots` como en ajustes ("/mnt/us/koreader/Books").
 */
export function folderLabel(folder: string, roots: string[]): string {
  // la más larga que lo contenga ("koreader/Books" antes que "koreader")
  const root = relRoots(roots).find((r) => folder === r || folder.startsWith(`${r}/`));
  const rest = root ? folder.slice(root.length).replace(/^\//, '') : folder;
  const parts = (rest || (root ?? folder)).split('/');
  return (rest ? parts : parts.slice(-1)).join(' › ');
}

/**
 * KIN-09: la categoría grande de una carpeta: el primer nivel debajo de su carpeta con libros
 * ("koreader/Books/filosofia/estoicos" → "koreader/Books/filosofia"). La carpeta con libros misma, o una afuera de todas, no tiene.
 */
export function categoryOf(folder: string, roots: string[]): string | null {
  const root = relRoots(roots).find((r) => folder.startsWith(`${r}/`));
  if (!root) return null;
  const first = folder.slice(root.length + 1).split('/')[0];
  return first ? `${root}/${first}` : null;
}

/** Las categorías grandes presentes en estas carpetas, ordenadas por nombre corto */
export function categoriesOf(folders: (string | null)[], roots: string[]): string[] {
  const cats = new Set<string>();
  for (const f of folders) {
    const c = f ? categoryOf(f, roots) : null;
    if (c) cats.add(c);
  }
  const label = (c: string) => folderLabel(c, roots);
  return [...cats].sort((a, b) => label(a).localeCompare(label(b), 'es', { sensitivity: 'base', numeric: true }) || a.localeCompare(b));
}

export interface FolderNode {
  /** ruta relativa a /mnt/us */
  path: string;
  /** último tramo ("estoicos") */
  name: string;
  /** libros adentro, contando los de sus subcarpetas */
  count: number;
}

/**
 * KIN-10: lo que se ve dentro de una carpeta: sus subcarpetas (con cuántos libros tienen, contando las de adentro)
 * y las filas que están directamente en ella (en el orden en que vienen).
 */
export function folderView<T>(items: T[], folderOf: (x: T) => string | null, at: string): { subfolders: FolderNode[]; direct: T[] } {
  const subs = new Map<string, number>();
  const direct: T[] = [];
  for (const x of items) {
    const f = folderOf(x);
    if (f === at) direct.push(x);
    else if (f && inFolder(f, at)) {
      const name = f.slice(at.length + 1).split('/')[0];
      subs.set(name, (subs.get(name) ?? 0) + 1);
    }
  }
  const subfolders = [...subs]
    .map(([name, count]) => ({ path: `${at}/${name}`, name, count }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base', numeric: true }));
  return { subfolders, direct };
}

/** KIN-10: las migas desde la categoría hasta donde estás ("filosofia › estoicos"), cada tramo con su ruta */
export function crumbsOf(category: string, at: string, roots: string[]): { path: string; label: string }[] {
  const out = [{ path: category, label: folderLabel(category, roots) }];
  if (at === category || !inFolder(at, category)) return out;
  let path = category;
  for (const part of at.slice(category.length + 1).split('/')) {
    path = `${path}/${part}`;
    out.push({ path, label: part });
  }
  return out;
}

/** KIN-10: un nivel arriba; desde la categoría, null (sale del modo carpeta) */
export const folderUp = (category: string, at: string): string | null =>
  at === category || !inFolder(at, category) ? null : at.slice(0, at.lastIndexOf('/'));

/** KIN-11: la letra para la burbuja del scroll rápido (sin tildes; "Ñ" queda; "#" para números o signos) */
export function initialOf(s: string | null | undefined): string {
  const c = (s ?? '').trim().charAt(0).toUpperCase();
  if (!c) return '·';
  if (c === 'Ñ') return c;
  const plain = c.normalize('NFD').replace(/[̀-ͯ]/g, '');
  return /[A-Z]/.test(plain) ? plain : '#';
}
