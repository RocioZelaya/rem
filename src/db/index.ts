import { useEffect, useReducer, useRef } from 'react';
import seed from '@/data/recipes.seed.json';
import { newId } from '@/lib/random';
import { openDriver, type Param, type SqlDriver } from './driver';

/** Conexión abierta por initDb(); el resto de la app espera a que termine antes de montarse */
let db: SqlDriver;

/** Exportadas solo para probar las migraciones en los tests */
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, notes TEXT,
    date TEXT NOT NULL, time TEXT, duration_min INTEGER,
    kind TEXT NOT NULL DEFAULT 'evento', created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS events_date ON events(date);

  CREATE TABLE IF NOT EXISTS medications (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS medication_log (
    med_id TEXT NOT NULL, date TEXT NOT NULL, taken_at INTEGER NOT NULL,
    PRIMARY KEY (med_id, date)
  );

  CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '', phase TEXT, paper_style TEXT NOT NULL,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS checklist_items (
    id TEXT PRIMARY KEY, note_id TEXT NOT NULL, text TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS recipes (
    id TEXT PRIMARY KEY, phase TEXT NOT NULL, category TEXT NOT NULL,
    title TEXT NOT NULL, ingredients TEXT NOT NULL, note TEXT,
    favorite INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS cycle_periods (
    id TEXT PRIMARY KEY, start_date TEXT NOT NULL, end_date TEXT,
    source TEXT NOT NULL, hc_key TEXT UNIQUE
  );

  CREATE TABLE IF NOT EXISTS social_reels (
    id TEXT PRIMARY KEY, conversation_id TEXT, sender_name TEXT,
    title TEXT, url TEXT, sent_at TEXT, seen INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `,
  // v2: recurrencia, orden manual de notas, checklists fijadas y log diario unificado
  `
  ALTER TABLE events ADD COLUMN rule TEXT;
  ALTER TABLE events ADD COLUMN exdates TEXT;

  ALTER TABLE notes ADD COLUMN sort INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE notes ADD COLUMN pinned_daily INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE notes ADD COLUMN rule TEXT;
  ALTER TABLE notes ADD COLUMN rule_start TEXT;
  UPDATE notes SET sort = (SELECT COUNT(*) FROM notes n2 WHERE n2.updated_at > notes.updated_at);

  ALTER TABLE medications ADD COLUMN rule TEXT;
  ALTER TABLE medications ADD COLUMN rule_start TEXT;

  CREATE TABLE IF NOT EXISTS daily_log (
    kind TEXT NOT NULL, ref_id TEXT NOT NULL, date TEXT NOT NULL, done_at INTEGER NOT NULL,
    PRIMARY KEY (kind, ref_id, date)
  );
  INSERT OR IGNORE INTO daily_log (kind, ref_id, date, done_at)
    SELECT 'med', med_id, date, taken_at FROM medication_log;
  DROP TABLE medication_log;
  `,
  // v3: diario, recurrencia por ítem, reels tipo chat, girl math y Kindle
  `
  UPDATE notes SET paper_style = 'torn' WHERE paper_style = 'crumpled';
  ALTER TABLE notes ADD COLUMN entry_date TEXT;
  ALTER TABLE notes ADD COLUMN lucid INTEGER NOT NULL DEFAULT 0;

  ALTER TABLE checklist_items ADD COLUMN rule TEXT;
  ALTER TABLE checklist_items ADD COLUMN rule_start TEXT;

  ALTER TABLE social_reels ADD COLUMN sender_id TEXT;
  CREATE TABLE IF NOT EXISTS reel_actions (
    id TEXT PRIMARY KEY, message_id TEXT NOT NULL, kind TEXT NOT NULL, value TEXT NOT NULL, sent_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS people (id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL);
  INSERT OR IGNORE INTO people (id, name, color) VALUES ('me', 'yo', '#B8C9B0');
  CREATE TABLE IF NOT EXISTS groups (id TEXT PRIMARY KEY, name TEXT NOT NULL, emoji TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS group_members (group_id TEXT NOT NULL, person_id TEXT NOT NULL, PRIMARY KEY (group_id, person_id));
  CREATE TABLE IF NOT EXISTS expenses (
    id TEXT PRIMARY KEY, group_id TEXT NOT NULL, title TEXT NOT NULL, amount REAL NOT NULL,
    paid_by TEXT NOT NULL, date TEXT NOT NULL, split_kind TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS expense_shares (expense_id TEXT NOT NULL, person_id TEXT NOT NULL, amount REAL NOT NULL, PRIMARY KEY (expense_id, person_id));
  CREATE TABLE IF NOT EXISTS settlements (
    id TEXT PRIMARY KEY, group_id TEXT NOT NULL, from_id TEXT NOT NULL, to_id TEXT NOT NULL, amount REAL NOT NULL, date TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS books (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, authors TEXT, pages INTEGER, md5 TEXT UNIQUE,
    progress REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'reading', last_open INTEGER,
    total_read_sec INTEGER NOT NULL DEFAULT 0, review_text TEXT, review_rating INTEGER, review_at INTEGER,
    status_locked INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS reading_days (book_id TEXT NOT NULL, date TEXT NOT NULL, seconds INTEGER NOT NULL, PRIMARY KEY (book_id, date));
  CREATE TABLE IF NOT EXISTS kindle_outbox (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, uri TEXT NOT NULL, size INTEGER, added_at INTEGER NOT NULL, sent_at INTEGER
  );
  `,
  // v4: señales del ciclo (test LH, temperatura, flujo; de Health Connect o del export de Flo) y Fridgle
  `
  CREATE TABLE IF NOT EXISTS cycle_signs (
    date TEXT NOT NULL, kind TEXT NOT NULL, value REAL NOT NULL, source TEXT NOT NULL,
    PRIMARY KEY (date, kind, source)
  );
  CREATE TABLE IF NOT EXISTS flo_symptoms (date TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (date, name));
  CREATE TABLE IF NOT EXISTS fridgle_days (
    day_key TEXT PRIMARY KEY, day_number INTEGER, date TEXT NOT NULL, sentence TEXT NOT NULL DEFAULT '',
    finalized INTEGER NOT NULL DEFAULT 0, json TEXT NOT NULL
  );
  `,
  // v5: ocultar el contenido de una nota en su vista previa, e historias publicadas desde rem
  `
  ALTER TABLE notes ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE IF NOT EXISTS stories (
    id TEXT PRIMARY KEY, ig_media_id TEXT, local_uri TEXT NOT NULL, posted_at INTEGER NOT NULL
  );
  `,
  // v6: plantas y su riego, datos de bienestar por día (gains); se va la bandeja vieja de reels (API oficial)
  `
  CREATE TABLE IF NOT EXISTS plants (
    id TEXT PRIMARY KEY, species_id TEXT, name TEXT NOT NULL, outdoor INTEGER NOT NULL DEFAULT 0,
    water_days INTEGER, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS plant_waterings (plant_id TEXT NOT NULL, date TEXT NOT NULL, PRIMARY KEY (plant_id, date));
  CREATE TABLE IF NOT EXISTS wellness_days (date TEXT NOT NULL, metric TEXT NOT NULL, value REAL NOT NULL, PRIMARY KEY (date, metric));
  DROP TABLE IF EXISTS social_reels;
  DROP TABLE IF EXISTS reel_actions;
  `,
  // v7: avisos (notificaciones): minutos antes de cada evento, y hora de aviso de cada remedio y checklist fijada
  `
  ALTER TABLE events ADD COLUMN remind INTEGER;
  ALTER TABLE medications ADD COLUMN remind_at TEXT;
  ALTER TABLE notes ADD COLUMN remind_at TEXT;
  `,
  // v8: gastos fijos de girl math (alquiler, servicios…) y sus pagos por mes ('YYYY-MM'), con el gasto que crearon para deshacerlo
  `
  CREATE TABLE IF NOT EXISTS fixed_expenses (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, amount REAL NOT NULL, due_day INTEGER NOT NULL,
    alias TEXT, pay_app TEXT, group_id TEXT, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS fixed_payments (
    fixed_id TEXT NOT NULL, month TEXT NOT NULL, paid_on TEXT NOT NULL, amount REAL NOT NULL, expense_id TEXT,
    PRIMARY KEY (fixed_id, month)
  );
  `,
  // v9: los fijos tienen frecuencia (semanal…anual) y pueden ser de monto variable; sin día de vencimiento.
  // Los pagos pasan a ser por período: los 'YYYY-MM' de antes ya son la clave de un período mensual (se conservan con su gasto)
  `
  ALTER TABLE fixed_expenses ADD COLUMN freq TEXT NOT NULL DEFAULT 'monthly';
  ALTER TABLE fixed_expenses ADD COLUMN variable INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE fixed_expenses DROP COLUMN due_day;
  ALTER TABLE fixed_payments RENAME COLUMN month TO period;
  `,
  // v10: síntomas anotados a mano en rem (FAS-14); key = subcategoría de Flo (las señales de moco/test/temperatura van a cycle_signs con source 'manual')
  `
  CREATE TABLE IF NOT EXISTS symptom_logs (
    date TEXT NOT NULL, key TEXT NOT NULL,
    PRIMARY KEY (date, key)
  );
  `,
  // v11: orientación de la ventana de cada planta (PLA-06: 'N','NE','E','SE','S','SW','W','NW' o null) y subrayados de KOReader por libro (KIN-05)
  `
  ALTER TABLE plants ADD COLUMN facing TEXT;
  CREATE TABLE IF NOT EXISTS book_highlights (
    id TEXT PRIMARY KEY, book_id TEXT NOT NULL, text TEXT NOT NULL, note TEXT, chapter TEXT, page INTEGER, created_at TEXT,
    UNIQUE (book_id, text, page)
  );
  CREATE INDEX IF NOT EXISTS book_highlights_book ON book_highlights (book_id);
  `,
  // v12: título y autor editados en rem (KIN-07; la sincronización no los pisa), la ruta del libro en el Kindle
  // (sale del .sdr al sincronizar), si falta mandar lo editado al Kindle, y lo editado de libros sin leer (sin fila en books)
  `
  ALTER TABLE books ADD COLUMN title_custom TEXT;
  ALTER TABLE books ADD COLUMN author_custom TEXT;
  ALTER TABLE books ADD COLUMN file_path TEXT;
  ALTER TABLE books ADD COLUMN name_pending INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE IF NOT EXISTS kindle_file_names (
    path TEXT PRIMARY KEY, title TEXT NOT NULL, author TEXT, pending INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL
  );
  `,
  // v13: la fase de una nota sale sola del día en que se escribió (NOT-09); in_phases = mostrarla en fases.
  // Las que ya tenían una fase elegida a mano quedan visibles; la columna phase queda sin uso
  `
  ALTER TABLE notes ADD COLUMN in_phases INTEGER NOT NULL DEFAULT 0;
  UPDATE notes SET in_phases = 1 WHERE phase IS NOT NULL;
  `,
  // v14: gastos personales, sin grupo (GM-12): expenses.group_id pasa a aceptar NULL. SQLite no saca un NOT NULL
  // con ALTER, así que se recrea la tabla con los mismos datos (expense_shares no cambia: se une por id)
  `
  CREATE TABLE expenses_v14 (
    id TEXT PRIMARY KEY, group_id TEXT, title TEXT NOT NULL, amount REAL NOT NULL,
    paid_by TEXT NOT NULL, date TEXT NOT NULL, split_kind TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  INSERT INTO expenses_v14 (id, group_id, title, amount, paid_by, date, split_kind, created_at)
    SELECT id, group_id, title, amount, paid_by, date, split_kind, created_at FROM expenses;
  DROP TABLE expenses;
  ALTER TABLE expenses_v14 RENAME TO expenses;
  `,
  // v15: cómo se divide un fijo con grupo al pagarlo (GM-15): tipo y, por persona, monto o % (JSON; NULL = todos iguales)
  `
  ALTER TABLE fixed_expenses ADD COLUMN split_kind TEXT NOT NULL DEFAULT 'equal';
  ALTER TABLE fixed_expenses ADD COLUMN split TEXT;
  `,
];

let opening: Promise<void> | null = null;

/** Abre la base una sola vez (la recarga en caliente vuelve a montar el layout y no debe abrirla de nuevo) */
export function initDb() {
  // si falla (p. ej. una migración), se puede reintentar: no queda guardada la promesa rechazada
  opening ??= open().catch((e) => {
    opening = null;
    throw e;
  });
  return opening;
}

async function open() {
  db = await openDriver();
  const row = db.getFirstSync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  while (version < MIGRATIONS.length) {
    db.withTransactionSync(() => {
      db.execSync(MIGRATIONS[version]);
      db.execSync(`PRAGMA user_version = ${version + 1}`);
    });
    version++;
  }
  seedRecipes();
}

function seedRecipes() {
  const done = getKv('recipes_seed_version');
  if (done && Number(done) >= seed.version) return;
  db.withTransactionSync(() => {
    for (const r of seed.recipes) {
      const exists = db.getFirstSync('SELECT id FROM recipes WHERE title = ? AND phase = ?', [r.title, r.phase]);
      if (exists) continue;
      db.runSync(
        'INSERT INTO recipes (id, phase, category, title, ingredients, favorite, source) VALUES (?,?,?,?,?,0,?)',
        [newId(), r.phase, r.category, r.title, JSON.stringify(r.ingredients), 'seed'],
      );
    }
    setKvRaw('recipes_seed_version', String(seed.version));
  });
}

/* ---------- reactividad por tabla (GEN-06) ----------
 * Mientras corre la función de `useQuery`, `all`/`first`/`getKv` anotan qué tablas lee (y en `kv`, qué claves).
 * Cada escritura anota en qué tabla escribió. Al terminar una escritura (o una transacción) solo se vuelven
 * a correr las consultas montadas que leyeron algo de lo escrito; si el resultado es igual al de antes se
 * devuelve la misma referencia y la pantalla no se redibuja. Lo que no se puede leer del SQL invalida todo.
 */

/** Número de escritura; cada clave recuerda la última escritura que la tocó */
let seq = 0;
const lastWrite = new Map<string, number>();
/** Última escritura que no se pudo atribuir a una tabla (o un deshacer): invalida todas las consultas */
let lastWriteAll = 0;
let pending = false;
let txDepth = 0;
const writeListeners = new Set<() => void>();

/** Cualquier fila de kv (la lee quien consulta la tabla entera) */
const KV_ANY = 'kv*';
const READ_RE = /\b(?:FROM|JOIN)\s+([A-Za-z_]\w*)/gi;
const WRITE_RE = /^\s*(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|UPDATE(?:\s+OR\s+\w+)?|DELETE\s+FROM)\s+([A-Za-z_]\w*)/i;
const KV_INSERT_RE = /^\s*(?:INSERT(?:\s+OR\s+\w+)?|REPLACE)\s+INTO\s+kv\s*\(\s*key\b/i;
const KV_WHERE_RE = /\bWHERE\s+key\s*=\s*\?\s*$/i;

/** Tablas que lee una consulta (vacío si no se reconoce ninguna) */
export function readTables(sql: string): string[] {
  const out = new Set<string>();
  for (const m of sql.matchAll(READ_RE)) out.add(m[1].toLowerCase());
  return [...out];
}

/** Claves que toca una escritura: la tabla, y en `kv` la clave si se sabe; null si no se reconoce */
export function writeKeys(sql: string, params: Param[]): string[] | null {
  const m = WRITE_RE.exec(sql);
  if (!m) return null;
  const table = m[1].toLowerCase();
  if (table !== 'kv') return [table];
  // en kv, la clave exacta si es "INSERT INTO kv (key, …) VALUES (?, …)" o "… WHERE key = ?" al final
  const key = KV_INSERT_RE.test(sql) ? params[0] : KV_WHERE_RE.test(sql) ? params[params.length - 1] : undefined;
  return typeof key === 'string' ? [KV_ANY, `kv:${key}`] : [KV_ANY, 'kv'];
}

/** Lo que va leyendo la consulta en curso (null: nadie está mirando) */
let reading: { keys: Set<string>; unknown: boolean } | null = null;

function noteRead(sql: string) {
  if (!reading) return;
  const tables = readTables(sql);
  if (tables.length === 0) reading.unknown = true;
  for (const t of tables) reading.keys.add(t === 'kv' ? KV_ANY : t);
}

function noteWrite(keys: string[] | null) {
  seq++;
  if (!keys) lastWriteAll = seq;
  else for (const k of keys) lastWrite.set(k, seq);
  pending = true;
  if (txDepth === 0) flush();
}

function flush() {
  if (!pending) return;
  pending = false;
  for (const l of [...writeListeners]) l();
}

export function run(sql: string, params: Param[] = []) {
  const r = db.runSync(sql, params);
  noteWrite(writeKeys(sql, params));
  return r;
}

export function tx(fn: () => void) {
  txDepth++;
  try {
    db.withTransactionSync(fn);
  } finally {
    txDepth--;
    // un solo aviso al final de la transacción
    if (txDepth === 0) flush();
  }
}

/** Avisa cada vez que algo se escribe en la base (una vez por escritura o transacción); devuelve cómo dejar de escuchar */
export function onDbWrite(cb: () => void) {
  writeListeners.add(cb);
  return () => {
    writeListeners.delete(cb);
  };
}

export function all<T>(sql: string, params: Param[] = []): T[] {
  noteRead(sql);
  return db.getAllSync<T>(sql, params);
}
export function first<T>(sql: string, params: Param[] = []): T | null {
  noteRead(sql);
  return db.getFirstSync<T>(sql, params) ?? null;
}

/** Lo que leyó una consulta y en qué escritura se leyó */
export interface Reads {
  keys: Set<string>;
  /** Leyó algo que no se pudo atribuir a una tabla: cualquier escritura la invalida */
  unknown: boolean;
  at: number;
}

/** Corre `fn` anotando qué lee */
export function track<T>(fn: () => T): { value: T; reads: Reads } {
  const prev = reading;
  const cur = { keys: new Set<string>(), unknown: false };
  reading = cur;
  try {
    const value = fn();
    return { value, reads: { ...cur, at: seq } };
  } finally {
    reading = prev;
    // una consulta adentro de otra: lo que leyó la de adentro también lo leyó la de afuera
    if (prev) {
      for (const k of cur.keys) prev.keys.add(k);
      prev.unknown ||= cur.unknown;
    }
  }
}

/** ¿Se escribió algo que la consulta leyó desde que se leyó? */
export function isStale(r: Reads): boolean {
  if (lastWriteAll > r.at) return true;
  if (r.unknown) return seq > r.at;
  for (const k of r.keys) {
    if ((lastWrite.get(k) ?? 0) > r.at) return true;
    // una clave de kv también cae si se escribió kv sin saber qué clave
    if (k.startsWith('kv:') && (lastWrite.get('kv') ?? 0) > r.at) return true;
  }
  return false;
}

/** Igualdad por valor para resultados de consultas (objetos y listas planas) */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameValue(a[i], b[i])) return false;
    return true;
  }
  const proto = Object.getPrototypeOf(a);
  // solo objetos planos; Map, Set, Date o clases son iguales solo si son el mismo
  if ((proto !== Object.prototype && proto !== null) || Object.getPrototypeOf(b) !== proto) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(rb, k) && sameValue(ra[k], rb[k]));
}

/* ---------- deshacer: copia de filas antes de borrarlas ---------- */

export interface Snapshot {
  table: string;
  rows: Record<string, Param>[];
}

/** Copia las filas que se van a borrar (`table` y `where` son fijos del código, nunca de la usuaria) */
export const snapshot = (table: string, where: string, params: Param[]): Snapshot => ({
  table,
  rows: all<Record<string, Param>>(`SELECT * FROM ${table} WHERE ${where}`, params),
});

/** Vuelve a poner las filas copiadas, tal cual estaban */
export function restore(snaps: Snapshot[]) {
  tx(() => {
    for (const { table, rows } of snaps)
      for (const r of rows) {
        const cols = Object.keys(r);
        db.runSync(`INSERT OR REPLACE INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, cols.map((c) => r[c]));
      }
    // deshacer es raro y puede tocar varias tablas: se releen todas las consultas
    noteWrite(null);
  });
}

const sameDeps = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((x, i) => Object.is(x, b[i]));

/**
 * Lee de la base y se mantiene al día: vuelve a correr `fn` solo cuando cambian `deps` o se escribe en una
 * tabla que leyó (GEN-06). Si el resultado nuevo es igual al anterior devuelve la misma referencia.
 */
export function useQuery<T>(fn: () => T, deps: unknown[] = []): T {
  const cache = useRef<{ deps: unknown[]; value: T; reads: Reads } | null>(null);
  const latest = useRef(fn);
  const [, redraw] = useReducer((x: number) => x + 1, 0);
  let cur = cache.current;
  if (!cur || !sameDeps(cur.deps, deps) || isStale(cur.reads)) {
    const { value, reads } = track(fn);
    cur = { deps, value: cur && sameValue(cur.value, value) ? cur.value : value, reads };
    cache.current = cur;
  }
  useEffect(() => {
    latest.current = fn;
  });
  useEffect(() => {
    const check = () => {
      const c = cache.current;
      if (!c || !isStale(c.reads)) return;
      // se relee acá mismo: si dio lo mismo, no se redibuja
      const { value, reads } = track(latest.current);
      const same = sameValue(c.value, value);
      cache.current = { deps: c.deps, value: same ? c.value : value, reads };
      if (!same) redraw();
    };
    check(); // por si algo se escribió entre el dibujo y la suscripción
    return onDbWrite(check);
  }, []);
  return cur.value;
}

/* ---------- kv ---------- */

function setKvRaw(key: string, value: string) {
  db.runSync('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value]);
}
export function getKv(key: string): string | null {
  // se anota la clave, no toda la tabla: cambiar otra preferencia no relee esta consulta
  if (reading) reading.keys.add(`kv:${key}`);
  return db.getFirstSync<{ value: string }>('SELECT value FROM kv WHERE key = ?', [key])?.value ?? null;
}
export function setKv(key: string, value: string) {
  // sin cambios no se escribe ni se relee nada (cachés que se guardan cada minuto, PEN-07)
  if (getKv(key) === value) return;
  setKvRaw(key, value);
  noteWrite([KV_ANY, `kv:${key}`]);
}
export function getKvJson<T>(key: string, fallback: T): T {
  const raw = getKv(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
