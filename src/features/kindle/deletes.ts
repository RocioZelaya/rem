/**
 * KIN-08: libros borrados desde rem (sin dependencias de SSH ni de la base, para poder probarlo).
 * Cada borrado deja una "lápida" en kv: mientras el archivo siga en el Kindle (pendiente) se reintenta al sincronizar,
 * y aunque ya no esté, las estadísticas de KOReader lo siguen nombrando: la lápida evita que la sincronización lo traiga
 * de nuevo, salvo que se vuelva a abrir en el Kindle después de borrarlo.
 */
import type { BookSummary, SidecarInfo } from './koreader';
import { isBookFile, type KindleFile } from './scan';

export interface Tombstone {
  /** ruta del libro en el Kindle; null si todavía no se sabe (se busca por md5 al sincronizar) */
  path: string | null;
  md5: string | null;
  /** título del Kindle (para reconocerlo en las estadísticas cuando no hay md5) */
  title: string | null;
  /** cuándo se borró (ms) */
  at: number;
  /** falta borrar el archivo en el Kindle */
  pending: boolean;
  /** tamaño del archivo en el último escaneo (los sin leer): si cambió, es otro archivo y no se borra */
  size?: number | null;
}

export const DELETES_KEY = 'kindle_deleted';
/** Tope de lápidas guardadas (las más viejas se olvidan) */
export const MAX_TOMBSTONES = 500;

export const readTombstones = (raw: unknown): Tombstone[] =>
  Array.isArray(raw)
    ? raw.filter(
        (x): x is Tombstone =>
          !!x && typeof x === 'object' && typeof (x as Tombstone).at === 'number' && ((x as Tombstone).path === null || typeof (x as Tombstone).path === 'string'),
      )
    : [];

/** Ya no sirve: sin md5 ni título no hay nada que esconder de las estadísticas */
export const useless = (t: Tombstone) => !t.pending && !t.md5 && !t.title;

const lower = (p: string) => p.normalize('NFC').toLowerCase();

/**
 * Se volvió a mandar un archivo con este nombre desde rem: las lápidas pendientes con ese nombre (en cualquier carpeta;
 * el Kindle no distingue mayúsculas) dejan de estarlo, para que la próxima sincronización no borre la copia nueva.
 */
export const forgetName = (list: Tombstone[], name: string): Tombstone[] =>
  list.flatMap((t) => {
    if (!(t.pending && t.path && lower(t.path.slice(t.path.lastIndexOf('/') + 1)) === lower(name))) return [t];
    const done = { ...t, pending: false };
    return useless(done) ? [] : [done];
  });

/** Agrega una lápida (reemplaza la de la misma ruta o md5) */
export function addTombstone(list: Tombstone[], t: Tombstone): Tombstone[] {
  const same = (x: Tombstone) => (!!t.path && x.path === t.path) || (!!t.md5 && x.md5 === t.md5);
  return [...list.filter((x) => !same(x)), t].slice(-MAX_TOMBSTONES);
}

/* ---------- seguridad: qué se puede borrar ---------- */

/** Ruta absoluta y prolija: sin "..", ".", "//", barra final ni caracteres de control */
const cleanAbs = (p: string) =>
  p.startsWith('/') && !p.endsWith('/') && !/[\0-\x1f]/.test(p) && p.split('/').slice(1).every((s) => s !== '' && s !== '.' && s !== '..');

/** `path` está adentro de `root` (no es la carpeta misma) */
const inside = (path: string, root: string) => path.startsWith(`${root.replace(/\/$/, '')}/`);

export interface DeleteTargets {
  /** el archivo del libro */
  file: string;
  /** su `.sdr` al lado del libro */
  sdr: string;
  /** su carpeta espejada en koreader/docsettings */
  mirror: string;
}

/**
 * Qué se borra para un libro: el archivo y sus `.sdr`. null si la ruta no es segura: tiene que ser un libro
 * (extensión de KIN-02) adentro de alguna de las carpetas con libros, sin "..", y nunca la carpeta misma.
 */
export function deleteTargets(path: string, roots: string[], docsettings: string): DeleteTargets | null {
  if (!cleanAbs(path)) return null;
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (!isBookFile(name)) return null;
  const okRoots = roots.map((r) => r.replace(/\/$/, '')).filter((r) => cleanAbs(r) && r.split('/').length >= 3);
  if (!okRoots.some((r) => inside(path, r))) return null;
  // KOReader saca solo la última extensión: "g.fb2.zip" → "g.fb2.sdr"
  const sdr = path.replace(/\.[^./]+$/, '.sdr');
  const ds = docsettings.replace(/\/$/, '');
  return { file: path, sdr, mirror: `${ds}${sdr}` };
}

/** Una ruta que se va a borrar adentro de una carpeta `.sdr`: tiene que seguir adentro (por si un nombre trae "/" o "..") */
export const safeChild = (dir: string, name: string) => {
  const n = name.replace(/\/$/, '');
  if (!n || n === '.' || n === '..' || n.includes('/') || /[\0-\x1f]/.test(n)) return null;
  return `${dir}/${n}`;
};

/* ---------- al sincronizar ---------- */

/** El archivo del escaneo es el mismo que se borró (si se sabe el tamaño, tiene que coincidir) */
const sameFile = (t: Tombstone, f: KindleFile) => t.size == null || f.size == null || t.size === f.size;

/**
 * Antes de borrar en el Kindle, con lo que trajo la sincronización:
 * - un libro abierto en el Kindle después de borrarlo volvió: su lápida se va (y no se borra nada)
 * - una pendiente sin ruta la toma del sidecar con su md5; si no aparece, deja de estar pendiente (no hay qué borrar)
 * - una pendiente cuyo archivo cambió de tamaño es otro archivo: no se borra
 * - las que ya no esconden nada se olvidan
 */
export function reconcile(list: Tombstone[], summaries: BookSummary[], sidecars: SidecarInfo[], files: KindleFile[] = []): Tombstone[] {
  const matches = (t: Tombstone, s: { md5: string | null; title: string | null }) => (t.md5 ? s.md5 === t.md5 : !!t.title && !s.md5 && s.title === t.title);
  return list.flatMap((t) => {
    const reread = summaries.some((s) => matches(t, s) && s.lastOpen != null && s.lastOpen * 1000 > t.at);
    if (reread) return [];
    let out = t;
    if (t.pending && !t.path) {
      const file = t.md5 ? sidecars.find((s) => s.md5 === t.md5 && s.file)?.file : null;
      out = file ? { ...t, path: file } : { ...t, pending: false };
    } else if (t.pending && t.path) {
      const now = files.find((f) => f.path === t.path);
      if (now && !sameFile(t, now)) out = { ...t, pending: false };
    }
    return useless(out) ? [] : [out];
  });
}

/**
 * Lo que trajo la sincronización, sin los libros borrados desde rem. Las estadísticas se esconden por md5 (o título,
 * sin md5) hasta que se vuelva a abrir; los archivos y sidecars por ruta solo mientras falta borrarlos
 * (después, un archivo nuevo en esa ruta es otro libro y aparece normal).
 */
export function withoutDeleted<D extends { summaries: BookSummary[]; sidecars: SidecarInfo[]; files: KindleFile[] }>(data: D, list: Tombstone[]): D {
  if (!list.length) return data;
  const md5s = new Set(list.flatMap((t) => (t.md5 ? [t.md5] : [])));
  const titles = new Set(list.flatMap((t) => (!t.md5 && t.title ? [t.title] : [])));
  const pending = list.filter((t) => t.pending && t.path);
  const hiddenPaths = new Set(data.files.filter((f) => pending.some((t) => t.path === f.path && sameFile(t, f))).map((f) => f.path));
  return {
    ...data,
    summaries: data.summaries.filter((s) => !(s.md5 ? md5s.has(s.md5) : titles.has(s.title))),
    sidecars: data.sidecars.filter((s) => !(s.md5 && md5s.has(s.md5)) && !(s.file && hiddenPaths.has(s.file))),
    files: data.files.filter((f) => !hiddenPaths.has(f.path)),
  };
}
