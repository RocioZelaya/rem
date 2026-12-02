/**
 * Lectura de los datos de KOReader (Kindle con jailbreak):
 * - statistics.sqlite3: tablas `book` y `page_stat_data` (plugin de estadísticas)
 * - <libro>.sdr/metadata.<ext>.lua: progreso, estado y reseña de cada libro
 */

export type BookStatus = 'reading' | 'complete' | 'abandoned';

export interface StatsBook {
  id: number;
  title: string;
  authors: string | null;
  pages: number | null;
  md5: string | null;
  last_open: number | null;
  total_read_time: number | null;
}

export interface PageStat {
  id_book: number;
  page: number;
  start_time: number;
  duration: number;
  total_pages: number;
}

export interface BookSummary {
  md5: string | null;
  title: string;
  authors: string | null;
  pages: number | null;
  /** 0..1 */
  progress: number;
  lastOpen: number | null;
  totalReadSec: number;
  /** segundos leídos por día local 'YYYY-MM-DD' */
  days: Record<string, number>;
}

const localDay = (unixSec: number) => {
  const d = new Date(unixSec * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Junta libros y páginas leídas en un resumen por libro (solo los que se abrieron alguna vez) */
export function summarizeStats(books: StatsBook[], pages: PageStat[]): BookSummary[] {
  const byBook = new Map<number, PageStat[]>();
  // get-or-create + push: copiar el arreglo en cada fila era cuadrático (50k+ filas congelaban la pantalla)
  for (const p of pages) {
    const list = byBook.get(p.id_book);
    if (list) list.push(p);
    else byBook.set(p.id_book, [p]);
  }

  return books
    .map((b) => {
      const ps = byBook.get(b.id) ?? [];
      const days: Record<string, number> = {};
      let maxRatio = 0;
      for (const p of ps) {
        days[localDay(p.start_time)] = (days[localDay(p.start_time)] ?? 0) + p.duration;
        const total = p.total_pages || b.pages || 0;
        if (total > 0) maxRatio = Math.max(maxRatio, p.page / total);
      }
      return {
        md5: b.md5,
        title: b.title,
        authors: b.authors || null,
        pages: b.pages,
        progress: Math.min(1, maxRatio),
        lastOpen: b.last_open,
        totalReadSec: b.total_read_time ?? ps.reduce((a, p) => a + p.duration, 0),
        days,
      };
    })
    .filter((s) => s.totalReadSec > 0 || Object.keys(s.days).length > 0)
    .reduce(mergeByMd5, [] as BookSummary[]);
}

/**
 * KOReader identifica un libro en sus estadísticas por título + autor + md5: después de editar el título (KIN-07)
 * arranca otra fila con el mismo md5. Se juntan en una (tiempo y días sumados), con el título de la primera
 * (la original del Kindle), para que no se pisen al importar.
 */
function mergeByMd5(acc: BookSummary[], s: BookSummary): BookSummary[] {
  const prev = s.md5 ? acc.find((a) => a.md5 === s.md5) : undefined;
  if (!prev) {
    acc.push(s);
    return acc;
  }
  for (const [d, sec] of Object.entries(s.days)) prev.days[d] = (prev.days[d] ?? 0) + sec;
  prev.totalReadSec += s.totalReadSec;
  prev.progress = Math.max(prev.progress, s.progress);
  prev.pages = s.pages ?? prev.pages;
  prev.lastOpen = Math.max(prev.lastOpen ?? 0, s.lastOpen ?? 0) || null;
  return acc;
}

/* ---------- metadata.*.lua ---------- */

export type LuaValue = string | number | boolean | null | LuaTable;
export interface LuaTable {
  [key: string]: LuaValue;
}

/**
 * Lector de tablas literales de Lua como las que escribe KOReader (`return { ["clave"] = valor, ... }`).
 * Soporta strings con escapes, números, booleanos, nil y tablas anidadas. Las listas quedan con claves "1", "2"…
 */
export function parseLuaTable(src: string): LuaTable {
  let i = 0;
  const ws = () => {
    for (;;) {
      while (i < src.length && /\s/.test(src[i])) i++;
      if (src.startsWith('--', i)) {
        while (i < src.length && src[i] !== '\n') i++;
      } else return;
    }
  };
  const fail = (msg: string): never => {
    // i18n-ok: diagnóstico interno, nunca llega a la pantalla (un sidecar ilegible se saltea)
    throw new Error(`metadata.lua: ${msg} en la posición ${i}`);
  };
  const str = (): string => {
    const q = src[i++];
    let out = '';
    while (i < src.length && src[i] !== q) {
      if (src[i] === '\\') {
        const c = src[++i];
        const map: Record<string, string> = { n: '\n', t: '\t', r: '\r', '\\': '\\', '"': '"', "'": "'", '\n': '\n' };
        if (/\d/.test(c)) {
          const m = src.slice(i).match(/^\d{1,3}/)![0];
          out += String.fromCharCode(Number(m));
          i += m.length;
          continue;
        }
        out += map[c] ?? c;
        i++;
      } else out += src[i++];
    }
    i++;
    return out;
  };
  const value = (): LuaValue => {
    ws();
    const c = src[i];
    if (c === '{') return table();
    if (c === '"' || c === "'") return str();
    const word = src.slice(i).match(/^[-+]?(\d+\.?\d*(e[-+]?\d+)?|\.\d+)|^(true|false|nil)/i);
    if (!word) return fail('valor inesperado'); // i18n-ok
    i += word[0].length;
    if (word[0] === 'true') return true;
    if (word[0] === 'false') return false;
    if (word[0] === 'nil') return null;
    return Number(word[0]);
  };
  const table = (): LuaTable => {
    i++; // {
    const out: LuaTable = {};
    let n = 1;
    for (;;) {
      ws();
      if (src[i] === '}') {
        i++;
        return out;
      }
      let key: string;
      if (src[i] === '[') {
        i++;
        ws();
        const k = value();
        ws();
        if (src[i] !== ']') fail('falta ]'); // i18n-ok
        i++;
        ws();
        if (src[i] !== '=') fail('falta ='); // i18n-ok
        i++;
        key = String(k);
        out[key] = value();
      } else {
        const ident = src.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*\s*=/);
        if (ident) {
          i += ident[0].length;
          key = ident[0].replace(/\s*=$/, '');
          out[key] = value();
        } else {
          out[String(n++)] = value();
        }
      }
      ws();
      if (src[i] === ',' || src[i] === ';') i++;
    }
  };
  ws();
  if (src.startsWith('return', i)) i += 6;
  ws();
  if (src[i] !== '{') fail('no empieza con una tabla'); // i18n-ok
  return table();
}

/** Un subrayado de KOReader (KIN-05) */
export interface Highlight {
  text: string;
  note: string | null;
  chapter: string | null;
  page: number | null;
  /** como lo escribe KOReader: "2026-10-12 21:33:10" */
  createdAt: string | null;
}

export interface SidecarInfo {
  md5: string | null;
  title: string | null;
  authors: string | null;
  progress: number | null;
  status: BookStatus | null;
  rating: number | null;
  note: string | null;
  /** subrayados del libro; [] si no tiene ninguno */
  highlights: Highlight[];
  /**
   * Ruta del libro en el Kindle (KIN-07): la que corresponde al `.sdr` donde se leyó o, si no se sabe
   * (hashdocsettings), el `doc_path` que guardó KOReader la última vez que lo abrió
   */
  file?: string | null;
}

const asTable = (v: LuaValue | undefined): LuaTable | null => (v && typeof v === 'object' ? v : null);
const asText = (v: LuaValue | undefined): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const asPage = (v: LuaValue | undefined): number | null => (typeof v === 'number' && v > 0 ? Math.round(v) : null);
/** Las listas de Lua quedan con claves "1", "2"…: en orden numérico */
const items = (t: LuaTable | null): [string, LuaTable][] =>
  t
    ? Object.entries(t)
        .filter((e): e is [string, LuaTable] => !!asTable(e[1]))
        .sort((a, b) => Number(a[0]) - Number(b[0]))
    : [];

/**
 * KOReader 2024.07+: `annotations` es una lista con subrayados y marcadores. Los marcadores de página
 * (sin `pos0` ni `drawer`) no son subrayados.
 */
function fromAnnotations(list: LuaTable): Highlight[] {
  const out: Highlight[] = [];
  for (const [, a] of items(list)) {
    const text = asText(a.text);
    if (!text || (a.pos0 == null && a.drawer == null)) continue;
    out.push({ text, note: asText(a.note), chapter: asText(a.chapter), page: asPage(a.pageno) ?? asPage(a.page), createdAt: asText(a.datetime) });
  }
  return out;
}

/** El texto automático de los marcadores viejos ("Page 12 2023-01-02 @ Capítulo 1"): no es una nota */
const AUTO_TEXT = /^(page|página|pág\.?|seite|pagina)\s+\d+.*\d{4}-\d{2}-\d{2}/i;

/**
 * Formato viejo: `highlight` = { [página] = { {text, chapter, datetime, pos0…}, … } } y las notas en
 * `bookmarks` (cada una con el mismo `datetime` que su subrayado; `notes` = el texto subrayado, `text` = la nota).
 */
function fromLegacy(highlight: LuaTable | null, bookmarks: LuaTable | null): Highlight[] {
  const notes = new Map<string, string>();
  for (const [, b] of items(bookmarks)) {
    const when = asText(b.datetime);
    const note = asText(b.text);
    if (when && note && note !== asText(b.notes) && !AUTO_TEXT.test(note)) notes.set(when, note);
  }
  const out: Highlight[] = [];
  for (const [page, list] of items(highlight))
    for (const [, h] of items(list)) {
      const text = asText(h.text);
      if (!text) continue;
      const when = asText(h.datetime);
      out.push({ text, note: when ? (notes.get(when) ?? null) : null, chapter: asText(h.chapter), page: asPage(Number(page)), createdAt: when });
    }
  return out;
}

/** Los subrayados de un sidecar, en el formato nuevo o el viejo; sin repetidos (mismo texto y página) */
export function readHighlights(t: LuaTable): Highlight[] {
  const annotations = asTable(t.annotations);
  // con `annotations` (KOReader 2024.07+) manda ese, aunque esté vacío: si no, volverían subrayados borrados del formato viejo
  const list = annotations ? fromAnnotations(annotations) : fromLegacy(asTable(t.highlight), asTable(t.bookmarks));
  const seen = new Set<string>();
  return list.filter((h) => {
    const k = `${h.page}|${h.text}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Lo que importa de un metadata.lua de KOReader */
export function readSidecar(src: string): SidecarInfo {
  const t = parseLuaTable(src);
  const summary = asTable(t.summary);
  const props = asTable(t.doc_props);
  const status = summary?.status;
  return {
    md5: typeof t.partial_md5_checksum === 'string' ? t.partial_md5_checksum : null,
    title: asText(props?.title),
    // KOReader separa varios autores con saltos de línea
    authors: asText(props?.authors)?.split(/\n/)[0].trim() || null,
    progress: typeof t.percent_finished === 'number' ? t.percent_finished : null,
    status: status === 'reading' || status === 'complete' || status === 'abandoned' ? status : null,
    rating: typeof summary?.rating === 'number' ? summary.rating : null,
    note: typeof summary?.note === 'string' && summary.note.trim() ? summary.note : null,
    highlights: readHighlights(t),
    file: asText(t.doc_path),
  };
}

/* ---------- escritura: custom_metadata.lua (KIN-07) ---------- */

const LUA_ESC: Record<string, string> = { '\\': '\\\\', '"': '\\"', '\n': '\\\n', '\r': '\\r', '\0': '\\0' };

/** Como `%q` de Lua: comillas dobles; barra, comillas, `\r` y `\0` escapados, y el salto como barra + salto real */
const luaString = (s: string) => `"${s.replace(/[\\"\n\r\0]/g, (c) => LUA_ESC[c])}"`;

const luaKey = (k: string) => (/^[1-9]\d*$/.test(k) ? `[${k}]` : `[${luaString(k)}]`);

/** Orden de KOReader (`orderedPairs`): números primero y en orden, después el texto */
const keyOrder = (a: string, b: string) => {
  const na = /^\d+$/.test(a);
  const nb = /^\d+$/.test(b);
  if (na && nb) return Number(a) - Number(b);
  if (na !== nb) return na ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
};

/**
 * Serializa como el `dump` de KOReader: `["clave"] = valor,` por renglón, 4 espacios por nivel,
 * claves ordenadas y coma también en la última. Lo lee `parseLuaTable` (y `dofile` en KOReader).
 */
export function toLua(v: LuaValue, level = 0): string {
  if (v === null) return 'nil';
  if (typeof v === 'string') return luaString(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '0';
  const keys = Object.keys(v)
    .filter((k) => v[k] !== null && v[k] !== undefined)
    .sort(keyOrder);
  if (!keys.length) return '{}';
  const pad = '    '.repeat(level + 1);
  return `{\n${keys.map((k) => `${pad}${luaKey(k)} = ${toLua(v[k], level + 1)},\n`).join('')}${'    '.repeat(level)}}`;
}

/**
 * `custom_metadata.lua` como lo escribe KOReader al editar la información del libro (filemanagerbookinfo.lua):
 * `custom_props` con lo cambiado y `doc_props` con la copia de los metadatos originales, en
 * `-- <ruta>\nreturn {…}` (util.writeToFile). Si ya había uno, se conservan sus otros campos (serie, idioma…) y sus `doc_props`.
 */
export function customMetadata(
  path: string,
  edit: { title: string; author: string | null },
  original: { existing?: LuaTable | null; docProps?: LuaTable | null },
): string {
  const old = original.existing ?? {};
  const custom: LuaTable = { ...(asTable(old.custom_props) ?? {}), title: edit.title };
  if (edit.author) custom.authors = edit.author;
  else delete custom.authors;
  const docProps = asTable(old.doc_props) ?? original.docProps ?? {};
  return `-- ${path}\nreturn ${toLua({ ...old, custom_props: custom, doc_props: docProps })}\n`;
}

/** Los `doc_props` de un metadata.*.lua (para guardarlos como los originales) */
export const docPropsOf = (src: string): LuaTable | null => asTable(parseLuaTable(src).doc_props);
