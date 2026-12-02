/**
 * KIN-02: lo que leyó en el lector original de Amazon (antes de usar KOReader), sin dependencias de SSH ni de la base.
 * - `/var/local/cc.db` (SQLite del lector de Amazon), tabla `Entries`: un renglón por libro, con su ruta (`p_location`),
 *   título (`p_titles_0_nominal`), autor (`j_credits`, JSON), porcentaje (`p_percentFinished`, 0–100), estado viejo
 *   (`p_readState`: 2 = leído) y último acceso (`p_lastAccess`, en segundos).
 * - `/mnt/us/system/fmcache/fmcache.db`, tabla `records`: el "marcar como leído" moderno queda ahí como evento
 *   `mar_content_readstate_update_success` con `read_state` ("READ"/"UNREAD") y `updated_asin` (= `p_cdeKey`).
 *   Es un buffer que se vacía al subir a la nube: sirve si todavía está, si no manda cc.db.
 */

export interface AmazonEntry {
  /** ruta del archivo en el Kindle */
  path: string;
  title: string | null;
  author: string | null;
  /** 0..1; null si nunca se abrió */
  progress: number | null;
  /** terminado en el lector de Amazon (100 %, estado "leído" o "marcar como leído") */
  finished: boolean;
  /** último acceso (segundos unix) */
  lastOpen: number | null;
  cdeKey: string | null;
}

type Row = Record<string, unknown>;

/** Desde cuánto progreso un libro de Amazon cuenta como "leyendo" (abrir una muestra o la tapa no) */
export const AMAZON_MIN_PROGRESS = 0.02;
/** 100.0 en cc.db puede ser un 99,6 redondeado */
const FINISHED = 0.995;
/** `p_readState` viejo: 2 = leído */
const READ_STATE_READ = 2;

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** El primer autor de `j_credits` (`[{"name":{"display":"Kazuo Ishiguro",…}}]`) */
export function creditsAuthor(raw: unknown): string | null {
  const src = text(raw);
  if (!src) return null;
  try {
    const list = JSON.parse(src) as unknown;
    const first = Array.isArray(list) ? (list[0] as { name?: { display?: unknown } | string } | undefined) : undefined;
    const name = first?.name;
    return text(typeof name === 'string' ? name : name?.display);
  } catch {
    return null;
  }
}

/**
 * "Marcar como leído" de fmcache.db: por libro (cdeKey), el último estado que dejó (true = leído, false = no leído).
 * No se sabe en qué columna va el JSON del evento: se busca en todas las de texto, renglón por renglón (en orden).
 */
export function readStateMarks(rows: Row[]): Map<string, boolean> {
  const out = new Map<string, boolean>();
  for (const r of rows)
    for (const v of Object.values(r)) {
      if (typeof v !== 'string' || !v.includes('read_state')) continue;
      const start = v.indexOf('{');
      const end = v.lastIndexOf('}');
      if (start < 0 || end <= start) continue;
      try {
        const o = JSON.parse(v.slice(start, end + 1)) as Record<string, unknown>;
        const state = text(o.read_state)?.toUpperCase();
        const asin = text(o.updated_asin) ?? text(o.asin) ?? text(o.cde_key);
        if (asin && (state === 'READ' || state === 'UNREAD')) out.set(asin, state === 'READ');
      } catch {
        // otro evento, u otro formato: se ignora
      }
    }
  return out;
}

/**
 * Los libros de cc.db que están en el Kindle (con archivo en /mnt/us; no los de la nube, colecciones ni series, ni los
 * diccionarios). `marks`: lo de "marcar como leído" (fmcache.db), que manda sobre lo demás.
 */
export function amazonEntries(rows: Row[], marks: Map<string, boolean> = new Map()): AmazonEntry[] {
  const out: AmazonEntry[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const type = text(r.p_type);
    if (type && type !== 'Entry:Item') continue;
    if (num(r.p_isArchived) === 1) continue;
    const path = text(r.p_location);
    if (!path || !path.startsWith('/mnt/us/') || /\/dictionaries\//i.test(path) || seen.has(path)) continue;
    seen.add(path);
    const pct = num(r.p_percentFinished);
    const progress = pct == null ? null : Math.max(0, Math.min(1, pct / 100));
    const cdeKey = text(r.p_cdeKey);
    const mark = cdeKey ? marks.get(cdeKey) : undefined;
    const finished = mark ?? ((progress != null && progress >= FINISHED) || num(r.p_readState) === READ_STATE_READ);
    let lastOpen = num(r.p_lastAccess);
    if (lastOpen != null && lastOpen > 1e12) lastOpen = Math.round(lastOpen / 1000);
    out.push({
      path,
      title: text(r.p_titles_0_nominal),
      author: creditsAuthor(r.j_credits) ?? text(r.p_credits_0_name_collation),
      progress,
      finished,
      lastOpen: lastOpen && lastOpen > 0 ? lastOpen : null,
      cdeKey,
    });
  }
  return out;
}

/** Los que importan para la biblioteca: terminados, o empezados de verdad */
export const amazonRead = (list: AmazonEntry[]) => list.filter((e) => e.finished || (e.progress ?? 0) >= AMAZON_MIN_PROGRESS);
