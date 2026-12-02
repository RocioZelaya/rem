import { EXT_RE, titleFromFile } from './scan';

/**
 * Nombre que sirve en el teléfono, en un URI y en el Kindle: sin separadores ni caracteres reservados.
 * `#` y `%` también: en un URI cortan la ruta (`#` pasa a ser el "hash") o se confunden con un escape.
 */
export const safeFileName = (name: string) => name.replace(/[\\/:*?"<>|#%]/g, '_');

/** Ruta local sin "file://" para la librería de SFTP; decodifica cada escape (`decodeURI` dejaba `%23` = `#`) */
export const plainPath = (uri: string) => {
  const p = uri.replace(/^file:\/\//, '');
  try {
    return decodeURIComponent(p);
  } catch {
    return p;
  }
};

/* ---------- KIN-06: nombres limpios "Título - Autor.epub" ---------- */

/** Largo máximo del nombre sin la extensión (el Kindle y KOReader cortan los muy largos en la lista) */
export const MAX_NAME = 100;

/** Lo que agregan los sitios de descarga y no es parte del título ni del autor */
const JUNK_WORDS = /anna'?s archive|z-?lib(rary)?(\.org)?|libgen|lib\.rus|epublibre|ebook ?(gratis|free)|\bwww\.|\.com\b|\bisbn\b/i;
/** ISBN de 10 o 13 dígitos (con o sin guiones), hashes md5/sha y el código de Amazon */
const JUNK_TOKENS = /\b(97[89][-\s]?)?(\d[-\s]?){9}[\dXx]\b|\b[a-f0-9]{32,64}\b|\bB0[A-Z0-9]{8}\b/g;

const tidy = (s: string) =>
  s
    .normalize('NFC')
    .replace(/[\s_]+/g, ' ')
    .trim();

/** Saca grupos entre paréntesis o corchetes con basura de descarga ("(z-lib.org)", "[Anna's Archive]") y los tokens sueltos */
const dropJunk = (s: string) =>
  tidy(
    s
      .replace(/[([{][^)\]}]*[)\]}]/g, (g) => (JUNK_WORDS.test(g) || /^[([{]\s*(epub|pdf|mobi|azw3?|ebook|retail)\s*[)\]}]$/i.test(g) ? ' ' : g))
      .replace(JUNK_TOKENS, ' ')
      // nombres de sitios sueltos, sin paréntesis ("z-library.sk, 1lib.sk", "libgen.rs")
      .replace(/\b(z[-\s]?lib(rary)?|1lib|libgen)([.\s](sk|org|is|rs|se|li|ec|gs|io))?\b/gi, ' ')
      .replace(/(\s*,\s*)+$/, '')
      .replace(/\s*,(\s*,)+/g, ',')
      .replace(/\s+[-–]+\s*$/, '')
      .replace(/^\s*[-–]+\s+/, ''),
  ).replace(/\s*\(\s*\)|\s*\[\s*\]/g, '');

/** Sin los caracteres que el Kindle (FAT32) o un URI no aceptan; ":" de un subtítulo pasa a " -" */
const noForbidden = (s: string) =>
  tidy(
    s
      .replace(/\s*:\s*/g, ' - ')
      .replace(/[\\/*?"<>|#%]/g, ' ')
      // nada de puntos o espacios al final (Windows/FAT los come)
      .replace(/[.\s]+$/, '')
      // ni al principio: un nombre que empieza con "." queda oculto en el Kindle
      .replace(/^[.\s]+/, ''),
  );

/**
 * El primer autor, como "Nombre Apellido": separa por ";", "&", " and " y saltos de línea (no por " y ":
 * "José Ortega y Gasset") y da vuelta "Apellido, Nombre" (el formato de Anna's Archive y Calibre).
 */
export function firstAuthor(authors: string | null | undefined): string | null {
  if (!authors) return null;
  let a = dropJunk(authors.split(/\s*(?:;|&|\n|\s+and\s+)\s*/i)[0] ?? '');
  const comma = a.split(/\s*,\s*/).filter(Boolean);
  // "García Márquez, Gabriel" → "Gabriel García Márquez"; "A, B, C" es una lista → la primera
  // "Neil Gaiman, Terry Pratchett" son dos autores (dos nombres completos), no "Apellido, Nombre"
  const words = (x: string) => x.split(/\s+/).filter(Boolean).length;
  if (comma.length === 2 && words(comma[0]) >= 2 && words(comma[1]) >= 2) a = comma[0];
  else if (comma.length === 2) a = `${comma[1]} ${comma[0]}`;
  else if (comma.length > 2) a = comma[0];
  a = noForbidden(a);
  return a || null;
}

/** Corta en el último espacio antes de `max` (sin dejar media palabra) */
const cut = (s: string, max: number) => {
  if (s.length <= max) return s;
  const head = s.slice(0, max);
  const sp = head.lastIndexOf(' ');
  return (sp > max * 0.5 ? head.slice(0, sp) : head).replace(/[\s,;.\-–]+$/, '');
};

/**
 * "Título - Autor.epub": prolijo, sin basura de descarga, con el primer autor, sin caracteres prohibidos
 * (tampoco `#` ni `%`), con acentos y hasta `MAX_NAME` caracteres antes de la extensión.
 * Devuelve null si no queda título.
 */
export function cleanName(title: string, author: string | null | undefined, ext: string): string | null {
  const ttl = noForbidden(dropJunk(title));
  if (!ttl) return null;
  let who = firstAuthor(author);
  // el autor ya está en el título ("Fourth Wing - Rebecca Yarros"): no se repite
  if (who && ttl.toLowerCase().endsWith(` - ${who.toLowerCase()}`)) who = null;
  const e = ext.replace(/^\./, '').toLowerCase();
  const suffix = who ? ` - ${who}` : '';
  if (suffix.length > MAX_NAME / 2) return `${cut(ttl, MAX_NAME)}.${e}`;
  return `${cut(ttl, MAX_NAME - suffix.length)}${suffix}.${e}`;
}

/** "x.epub" → "epub"; "x.fb2.zip" → "fb2.zip"; "x.kfx-zip" → "kfx-zip" */
export const extOf = (name: string) => name.match(EXT_RE)?.[0].slice(1) ?? '';

/**
 * Título y autor sacados del nombre del archivo: "Título - Autor.epub", lo de Anna's Archive
 * ("Título -- Autor -- editorial -- …"), o "Título (Autor) (z-lib.org).epub".
 */
export function parseFileName(name: string): { title: string; author: string | null } {
  const base = dropJunk(titleFromFile(name));
  const parts = base.split(/\s+[-–]\s+/);
  if (parts.length === 2 && parts[0] && parts[1]) return { title: parts[0], author: parts[1] };
  // "Título (Nombre Apellido)": el último paréntesis con 2–4 palabras que empiezan con mayúscula
  const m = base.match(/^(.+?)\s*\(([^()]+)\)$/);
  if (m && /^(\p{Lu}[\p{L}.'’-]*\s+){1,3}\p{Lu}[\p{L}.'’-]*$/u.test(m[2].trim())) return { title: m[1], author: m[2].trim() };
  return { title: base, author: null };
}

/**
 * El nombre limpio para un archivo: con el título y autor que se sepan (metadatos del libro) o los del nombre.
 * Si no se puede armar nada mejor, el nombre de siempre sin caracteres prohibidos.
 */
export function kindleName(fileName: string, meta?: NameMeta): string {
  const ext = extOf(fileName);
  // KIN-07: lo que escribió ella va tal cual (solo sin caracteres prohibidos ni largo de más)
  if (meta?.exact && ext && meta.title?.trim()) return exactName(meta.title, meta.author, ext) ?? safeFileName(fileName);
  const fromFile = parseFileName(fileName);
  const title = meta?.title?.trim() || fromFile.title;
  const author = meta?.author?.trim() || fromFile.author;
  return (ext && cleanName(title, author, ext)) || safeFileName(fileName);
}

/**
 * KIN-07: "Título - Autor.ext" con lo que escribió ella, sin limpiar basura ni dar vuelta el autor:
 * solo sin caracteres prohibidos y hasta `MAX_NAME` caracteres. null si no queda título.
 */
export function exactName(title: string, author: string | null | undefined, ext: string): string | null {
  const ttl = noForbidden(title);
  if (!ttl) return null;
  const who = author ? noForbidden(author.split('\n')[0]) : '';
  const e = ext.replace(/^\./, '').toLowerCase();
  const suffix = who ? ` - ${who}` : '';
  if (suffix.length > MAX_NAME / 2) return `${cut(ttl, MAX_NAME)}.${e}`;
  return `${cut(ttl, MAX_NAME - suffix.length)}${suffix}.${e}`;
}

/** Título y autor para el nombre; `exact`: los escribió ella (KIN-07) y van tal cual */
export interface NameMeta {
  title?: string | null;
  author?: string | null;
  exact?: boolean;
}

/** Autores que KOReader o las descargas ponen cuando no hay dato */
const NO_AUTHOR = /^(n\/?a|unknown|desconocid[oa]|anonymous|an[oó]nimo|-+)$/i;

/**
 * Título y autor prolijos para mostrar en lecturas (KIN-06): un título que es un nombre de archivo
 * ("El_verano_en_que…") pasa a palabras sin basura de descarga, "Becker, Ernest" a "Ernest Becker" y "N/A" no se muestra.
 */
export function displayBook(title: string, authors: string | null | undefined): { title: string; author: string | null } {
  const looksLikeFile = /_/.test(title) && (title.match(/_/g)?.length ?? 0) >= (title.match(/ /g)?.length ?? 0);
  const t = (looksLikeFile ? parseFileName(title).title : dropJunk(title)) || title;
  const a = authors && !NO_AUTHOR.test(authors.trim()) ? firstAuthor(authors) : null;
  return { title: t, author: a };
}

/** KIN-07: lo que editó ella se muestra tal cual; si no, prolijo (KIN-06) */
export function shownBook(b: { title: string; authors: string | null; title_custom?: string | null; author_custom?: string | null }) {
  if (b.title_custom) return { title: b.title_custom, author: b.author_custom || null };
  return displayBook(b.title, b.authors);
}

/* ---------- KIN-06: renombrar lo que ya está en el Kindle ---------- */

/** "x.epub" → "x.sdr" (KOReader saca solo la última extensión: "g.fb2.zip" → "g.fb2.sdr") */
export const sdrOf = (path: string) => path.replace(/\.[^./]+$/, '.sdr');
export const dirOf = (path: string) => path.slice(0, path.lastIndexOf('/'));
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

export interface RenameMove {
  from: string;
  to: string;
}

export interface RenameOp {
  /** ruta actual del libro */
  path: string;
  before: string;
  after: string;
  /** primero las carpetas .sdr (junto al libro y en docsettings), al final el libro */
  moves: RenameMove[];
}

export interface RenamePlan {
  ops: RenameOp[];
  /** los que cambiarían pero chocan con otro archivo (o con otro renombre) */
  skipped: { path: string; before: string; after: string }[];
}

/**
 * Qué renombrar: cada libro cuyo nombre limpio es distinto (no solo en mayúsculas), con su `.sdr` al lado
 * y su espejo en `koreader/docsettings` si existen, para que KOReader no pierda progreso ni subrayados.
 * El Kindle no distingue mayúsculas (FAT32): un destino que ya existe, o que dos libros comparten, se saltea.
 */
export function planRenames(
  files: { path: string; name: string }[],
  sdrs: Iterable<string>,
  docsettings: string,
  meta: (path: string) => NameMeta | undefined = () => undefined,
  /** KIN-07: planear solo este libro (los demás igual cuentan para los choques) */
  only?: string,
): RenamePlan {
  const ds = docsettings.replace(/\/$/, '');
  const taken = new Set<string>();
  const key = (p: string) => p.normalize('NFC').toLowerCase();
  for (const f of files) taken.add(key(f.path));
  const sdrSet = new Set<string>();
  for (const s of sdrs) {
    sdrSet.add(s);
    taken.add(key(s));
  }

  // cuántos libros comparten cada .sdr: si son varios, moverlo dejaría a los otros sin progreso
  const owners = new Map<string, number>();
  for (const f of files) owners.set(key(sdrOf(f.path)), (owners.get(key(sdrOf(f.path))) ?? 0) + 1);

  const ops: RenameOp[] = [];
  const skipped: RenamePlan['skipped'] = [];
  for (const f of files) {
    if (only !== undefined && f.path !== only) continue;
    const after = kindleName(f.name, meta(f.path));
    if (key(after) === key(f.name)) continue;
    if ((owners.get(key(sdrOf(f.path))) ?? 0) > 1) {
      skipped.push({ path: f.path, before: f.name, after });
      continue;
    }
    const to = `${dirOf(f.path)}/${after}`;
    const moves: RenameMove[] = [];
    const sdr = sdrOf(f.path);
    const sdrTo = sdrOf(to);
    if (sdrSet.has(sdr)) moves.push({ from: sdr, to: sdrTo });
    if (sdrSet.has(`${ds}${sdr}`)) moves.push({ from: `${ds}${sdr}`, to: `${ds}${sdrTo}` });
    moves.push({ from: f.path, to });
    // el .sdr destino puede chocar aunque el libro no (otro formato del mismo libro: "x.pdf" y "x.epub" comparten "x.sdr")
    // (si el libro no tiene .sdr y ya hay uno con el nombre nuevo, es de otro libro: al abrirlo se mezclarían)
    const clash = [...moves.map((m) => m.to), sdrTo, `${ds}${sdrTo}`].some((p) => taken.has(key(p)));
    if (clash) {
      skipped.push({ path: f.path, before: f.name, after });
      continue;
    }
    for (const m of moves) {
      taken.delete(key(m.from));
      taken.add(key(m.to));
    }
    // aunque no tenga .sdr todavía, el nombre queda reservado (si lo abre, KOReader lo crea con ese nombre)
    taken.add(key(sdrTo));
    ops.push({ path: f.path, before: f.name, after: nameOf(to), moves });
  }
  return { ops, skipped };
}

/* ---------- KIN-12: mover libros a otra carpeta ---------- */

/** Una entrada de una carpeta del Kindle (sin barra final) */
export interface FolderEntry {
  name: string;
  isDirectory: boolean;
}

export type MoveSkip = 'same' | 'missing' | 'shared' | 'clash';

/**
 * Carpeta destino válida para mover: absoluta y prolija (sin "..", ".", "//" ni caracteres de control), adentro de alguna
 * de las carpetas con libros (o una de ellas) y nunca adentro de un `.sdr` ni de una carpeta oculta.
 */
export function safeFolder(folder: string, roots: string[]): boolean {
  if (!folder.startsWith('/') || folder.endsWith('/') || /[\0-\x1f]/.test(folder)) return false;
  const parts = folder.split('/').slice(1);
  if (parts.some((s) => s === '' || s === '.' || s === '..' || s.startsWith('.') || s.toLowerCase().endsWith('.sdr'))) return false;
  return roots
    .map((r) => r.replace(/\/$/, ''))
    .filter((r) => r.split('/').length >= 3)
    .some((r) => folder === r || folder.startsWith(`${r}/`));
}

/**
 * Qué mover para llevar estos libros a `target`: cada uno con su `.sdr` al lado y su espejo en `koreader/docsettings`
 * (primero los `.sdr`, al final el libro), con los nombres de siempre. `list(carpeta)` da lo que hay en cada carpeta
 * (null si no se pudo leer). Se saltean los que ya están ahí, los que no aparecen, los que comparten su `.sdr` con otro
 * formato del mismo libro y los que chocan con algo en el destino (o con otro de la tanda), sin distinguir mayúsculas.
 */
export function planMoves(
  paths: string[],
  target: string,
  list: (folder: string) => FolderEntry[] | null,
  docsettings: string,
): { ops: RenameOp[]; skipped: { path: string; reason: MoveSkip }[] } {
  const ds = docsettings.replace(/\/$/, '');
  const dest = target.replace(/\/$/, '');
  const key = (s: string) => s.normalize('NFC').toLowerCase();
  // lo que ya ocupa el destino (y su espejo), más lo que va reservando la tanda
  const taken = new Set((list(dest) ?? []).map((e) => key(e.name)));
  const takenMirror = new Set((list(`${ds}${dest}`) ?? []).map((e) => key(e.name)));
  const ops: RenameOp[] = [];
  const skipped: { path: string; reason: MoveSkip }[] = [];
  for (const path of paths) {
    const folder = dirOf(path);
    const name = nameOf(path);
    const sdrName = nameOf(sdrOf(path));
    if (key(folder) === key(dest)) {
      skipped.push({ path, reason: 'same' });
      continue;
    }
    const here = list(folder);
    if (!here?.some((e) => !e.isDirectory && e.name === name)) {
      skipped.push({ path, reason: 'missing' });
      continue;
    }
    // "Dune.epub" y "Dune.pdf" comparten "Dune.sdr": moverlo dejaría al otro sin progreso
    const shared = here.some((e) => !e.isDirectory && e.name !== name && key(nameOf(sdrOf(`${folder}/${e.name}`))) === key(sdrName));
    if (shared) {
      skipped.push({ path, reason: 'shared' });
      continue;
    }
    const sdr = here.find((e) => e.isDirectory && key(e.name) === key(sdrName));
    const mirror = (list(`${ds}${folder}`) ?? []).find((e) => e.isDirectory && key(e.name) === key(sdrName));
    // si ya hay un .sdr con ese nombre en el destino es de otro libro: al abrirlo se mezclarían
    if (taken.has(key(name)) || taken.has(key(sdrName)) || takenMirror.has(key(sdrName))) {
      skipped.push({ path, reason: 'clash' });
      continue;
    }
    const to = `${dest}/${name}`;
    const moves: RenameMove[] = [];
    if (sdr) moves.push({ from: `${folder}/${sdr.name}`, to: `${dest}/${sdrName}` });
    if (mirror) moves.push({ from: `${ds}${folder}/${mirror.name}`, to: `${ds}${dest}/${sdrName}` });
    moves.push({ from: path, to });
    taken.add(key(name));
    taken.add(key(sdrName));
    takenMirror.add(key(sdrName));
    ops.push({ path, before: name, after: name, moves });
  }
  return { ops, skipped };
}
