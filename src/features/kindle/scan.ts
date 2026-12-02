/**
 * Recorrido de las carpetas del Kindle (sin dependencias de SSH, para poder probarlo):
 * junta los archivos de libros y las carpetas .sdr donde KOReader guarda el progreso.
 */
import { t } from '@/i18n';
import type { AmazonEntry } from './amazon';
import type { BookSummary, SidecarInfo } from './koreader';

/** Extensiones de libros: las que abre KOReader y las del lector de Amazon (azw4 = print replica, prc, kfx-zip, pobi) */
export const BOOK_EXTENSIONS = ['epub', 'pdf', 'mobi', 'azw', 'azw3', 'azw4', 'prc', 'kfx', 'kfx-zip', 'pobi', 'cbz', 'cbr', 'cbt', 'fb2', 'djvu', 'djv', 'txt', 'rtf', 'doc', 'docx', 'chm', 'xps', 'html', 'htm'];

const BOOK_RE = new RegExp(`\\.(${BOOK_EXTENSIONS.join('|')})(\\.zip)?$`, 'i');

/** Lo que el Kindle guarda en documents y no son libros (logs de cuelgues, recortes) */
const NOT_BOOKS = /^KPPMainApp|_crash_|^My Clippings\.txt$/i;
/** Carpetas de sistema del Kindle con diccionarios */
const SKIP_DIRS = new Set(['dictionaries']);

export const isBookFile = (name: string) => BOOK_RE.test(name) && !name.startsWith('.') && !NOT_BOOKS.test(name);

export interface LsEntry {
  filename: string;
  isDirectory: boolean;
  fileSize?: number;
}

export type Ls = (path: string) => Promise<LsEntry[]>;

/** Un libro encontrado en el Kindle */
export interface KindleFile {
  path: string;
  name: string;
  /** carpeta que lo contiene, relativa a /mnt/us ("documents/rem", "koreader/Books/novelas") */
  folder: string;
  size: number | null;
}

export interface ScanResult {
  files: KindleFile[];
  sdrs: string[];
  /** true si se cortó por el tope */
  truncated: boolean;
  /** true si una subcarpeta que se vio no se pudo listar */
  failed: boolean;
}

export const LIMITS = { depth: 10, dirs: 600, files: 3000, sdrs: 1500 };

const clean = (name: string) => name.replace(/\/$/, '');
const join = (dir: string, name: string) => `${dir.replace(/\/$/, '')}/${clean(name)}`;
export const dirOf = (path: string) => path.slice(0, path.lastIndexOf('/')) || '/';

/** "/mnt/us/koreader/Books/novelas" → "koreader/Books/novelas" (se guarda en la base: 'raíz' no se traduce) */
const ROOT = 'raíz'; // i18n-ok
export const relFolder = (path: string) => path.replace(/^\/mnt\/us\/?/, '') || ROOT;
/** Para mostrar: "koreader › Books › novelas" */
export const prettyFolder = (path: string) => {
  const rel = relFolder(path);
  return rel === ROOT ? t('kindle.root') : rel.split('/').join(' › ');
};

/** Recorre las raíces sin profundidad fija (con un tope sano), saltando ocultas y sin entrar a los .sdr */
export async function scanKindle(ls: Ls, roots: string[], limits = LIMITS): Promise<ScanResult> {
  const files: KindleFile[] = [];
  const sdrs: string[] = [];
  const seen = new Set<string>();
  let dirs = 0;
  let truncated = false;
  let failed = false;

  const walk = async (dir: string, depth: number) => {
    if (seen.has(dir)) return;
    seen.add(dir);
    if (depth > limits.depth || dirs >= limits.dirs) {
      truncated = true;
      return;
    }
    dirs++;
    let entries: LsEntry[];
    try {
      entries = await ls(dir);
    } catch {
      // la carpeta no existe o no se puede leer; una subcarpeta que se vio y no se pudo listar deja el escaneo incompleto
      if (depth > 0) failed = true;
      return;
    }
    const sub: string[] = [];
    for (const e of entries) {
      const name = clean(e.filename);
      if (!name || name.startsWith('.')) continue;
      const path = join(dir, name);
      if (e.isDirectory) {
        if (name.endsWith('.sdr')) {
          if (sdrs.length < limits.sdrs) sdrs.push(path);
          else truncated = true;
        } else if (!SKIP_DIRS.has(name.toLowerCase())) sub.push(path);
      } else if (isBookFile(name)) {
        if (files.length < limits.files) files.push({ path, name, folder: relFolder(dir), size: e.fileSize ?? null });
        else truncated = true;
      }
    }
    for (const s of sub) await walk(s, depth + 1);
  };

  for (const r of roots) await walk(r.replace(/\/$/, ''), 0);
  return { files, sdrs, truncated, failed };
}

/**
 * La carpeta .sdr de un libro: al lado del archivo ("x.epub" → "x.sdr"), o espejada en
 * koreader/docsettings (KOReader › Configuración › Documento › "guardar en docsettings").
 */
export function sdrCandidates(bookPath: string, docsettings: string): string[] {
  // KOReader saca solo la última extensión: "g.fb2.zip" → "g.fb2.sdr"
  const sdr = bookPath.replace(/\.[^./]+$/, '.sdr');
  return [sdr, `${docsettings.replace(/\/$/, '')}${sdr}`];
}

/** Título comparable: sin extensión, sin mayúsculas, acentos ni signos */
export const normTitle = (s: string) =>
  stripName(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** La extensión de un libro ("x.epub", "x.fb2.zip", "x.kfx-zip") */
export const EXT_RE = /\.([a-z0-9]{2,4}|kfx-zip)(\.zip)?$/i;

/** Sin extensión ni el código que Amazon agrega a sus descargas ("Siddharta_BHIEUASZ…JAI.kfx", "…_B00NM4BJ4W.azw") */
const stripName = (name: string) => name.replace(EXT_RE, '').replace(/_([A-Z0-9]{32}|B0[A-Z0-9]{8})$/, '');

/** Nombre lindo para un archivo: "Klara_y_el_sol.epub" → "Klara y el sol" */
export const titleFromFile = (name: string) => {
  const t = stripName(name).replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
  // "Título -- Autor -- editorial -- isbn -- hash -- Anna's Archive": alcanza con título y autor
  const parts = t.split(' -- ');
  return parts.length > 2 ? parts.slice(0, 2).join(' - ') : t;
};

/** Formas de comparar un archivo con un título leído: el nombre entero y lo de antes de " - " ("Fourth Wing - Rebecca Yarros") */
export const titleKeys = (name: string) => {
  const t = titleFromFile(name);
  return [t, t.split(/\s+-{1,2}\s+/)[0]].map(normTitle).filter(Boolean);
};

/**
 * Los libros nunca abiertos: sin sidecar (.sdr con metadata) y que no coinciden por título
 * con ninguno leído (los títulos vienen de las estadísticas y de los sidecars).
 */
export function unreadFiles(
  files: KindleFile[],
  openedSdrs: Set<string>,
  readTitles: string[],
  docsettings: string,
  /** rutas de libros que ya están en la biblioteca (p. ej. leídos en el lector de Amazon, KIN-02) */
  readPaths: Set<string> = new Set(),
): KindleFile[] {
  const titles = new Set(readTitles.map(normTitle).filter(Boolean));
  const opened = (f: KindleFile) => readPaths.has(f.path) || sdrCandidates(f.path, docsettings).some((s) => openedSdrs.has(s));
  // una copia abierta en otra carpeta cuenta como leída
  for (const f of files) if (opened(f)) titleKeys(f.name).forEach((k) => titles.add(k));
  const out: KindleFile[] = [];
  const dup = new Set<string>();
  for (const f of files) {
    if (opened(f)) continue;
    const keys = titleKeys(f.name);
    if (keys.some((k) => titles.has(k))) continue;
    // el mismo libro en dos carpetas (o en dos formatos) se muestra una vez
    if (dup.has(keys[0])) continue;
    dup.add(keys[0]);
    out.push(f);
  }
  return out.sort((a, b) => a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name));
}

export interface ReadingData {
  summaries: BookSummary[];
  sidecars: SidecarInfo[];
  /** libros encontrados en las carpetas (KIN-02) */
  files: KindleFile[];
  /** .sdr con metadata: los libros que se abrieron alguna vez */
  openedSdrs: string[];
  /** KIN-02: libros del lector de Amazon (cc.db); [] si no se pudo leer */
  amazon?: AmazonEntry[];
  truncated: boolean;
}

/**
 * Junta dos listas de `.sdr` alternándolas (sin repetir) y corta en `max`: si una (p. ej. docsettings con 400+)
 * llena el tope, la otra (los `.sdr` junto a los libros) igual entra y esos libros no quedan en "sin leer".
 */
export function interleaveSdrs(a: string[], b: string[], max: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; out.length < max && (i < a.length || i < b.length); i++)
    for (const s of [a[i], b[i]]) {
      if (s === undefined || seen.has(s) || out.length >= max) continue;
      seen.add(s);
      out.push(s);
    }
  return out;
}
