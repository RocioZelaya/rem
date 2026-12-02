import initSqlJs, { type Database } from 'sql.js';

/*
 * Reemplazo de '@/db' para tests: la misma API (run, all, first, tx, snapshot, restore)
 * sobre sql.js en memoria, para probar la lógica de las tablas sin el teléfono.
 * Uso: jest.mock('@/db', () => jest.requireActual('./sqlFake')); y en beforeAll `await openFake(SCHEMA)`.
 */
type Param = string | number | null;
let db: Database;

export async function openFake(schema: string) {
  const SQL = await initSqlJs();
  db = new SQL.Database();
  db.exec(schema);
}

export function all<T>(sql: string, params: Param[] = []): T[] {
  const st = db.prepare(sql);
  st.bind(params);
  const rows: T[] = [];
  while (st.step()) rows.push(st.getAsObject() as T);
  st.free();
  return rows;
}
export const first = <T,>(sql: string, params: Param[] = []): T | null => all<T>(sql, params)[0] ?? null;
export const run = (sql: string, params: Param[] = []) => db.run(sql, params);

let depth = 0;
export function tx(fn: () => void) {
  if (depth++ === 0) db.exec('BEGIN');
  try {
    fn();
    if (depth === 1) db.exec('COMMIT');
  } catch (e) {
    if (depth === 1) db.exec('ROLLBACK');
    throw e;
  } finally {
    depth--;
  }
}

export interface Snapshot {
  table: string;
  rows: Record<string, Param>[];
}
export const snapshot = (table: string, where: string, params: Param[]): Snapshot => ({
  table,
  rows: all<Record<string, Param>>(`SELECT * FROM ${table} WHERE ${where}`, params),
});
export function restore(snaps: Snapshot[]) {
  tx(() => {
    for (const { table, rows } of snaps)
      for (const r of rows) {
        const cols = Object.keys(r);
        run(`INSERT OR REPLACE INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, cols.map((c) => r[c]));
      }
  });
}

export const useQuery = <T,>(fn: () => T) => fn();
export const getKv = () => null;
export const setKv = () => {};
export const getKvJson = <T,>(_k: string, f: T) => f;
