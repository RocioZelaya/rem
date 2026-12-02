import { Asset } from 'expo-asset';
import initSqlJs, { type Database } from 'sql.js';
import sqlWasm from 'sql.js/dist/sql-wasm.wasm';
import type { Param, SqlDriver } from './driver';

export type { Param, SqlDriver };

/*
 * En web, expo-sqlite necesita SharedArrayBuffer (y encabezados COOP/COEP que el servidor de desarrollo no manda).
 * sql.js corre SQLite en el mismo hilo, sin esos requisitos. La base se guarda en localStorage.
 */
const STORAGE_KEY = 'rem.db';

const toBase64 = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

function load(): Uint8Array | undefined {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? fromBase64(saved) : undefined;
  } catch {
    return undefined;
  }
}

export async function openDriver(): Promise<SqlDriver> {
  const wasm = Asset.fromModule(sqlWasm);
  const SQL = await initSqlJs({ locateFile: () => wasm.uri });
  const db: Database = new SQL.Database(load());

  // Guardar en localStorage agrupando escrituras seguidas (y nunca en medio de una transacción)
  let inTx = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const persist = () => {
    if (inTx) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, toBase64(db.export()));
      } catch {
        // sin lugar o almacenamiento bloqueado: los datos quedan solo en memoria
      }
    }, 250);
  };

  const getAll = <T,>(sql: string, params: Param[] = []): T[] => {
    const stmt = db.prepare(sql);
    try {
      stmt.bind(params);
      const rows: T[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject() as T);
      return rows;
    } finally {
      stmt.free();
    }
  };

  return {
    execSync: (sql) => {
      db.exec(sql);
      persist();
    },
    runSync: (sql, params = []) => {
      db.run(sql, params);
      persist();
    },
    getAllSync: getAll,
    getFirstSync: <T,>(sql: string, params: Param[] = []) => getAll<T>(sql, params)[0] ?? null,
    withTransactionSync: (fn) => {
      db.exec('BEGIN');
      inTx = true;
      try {
        fn();
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      } finally {
        inTx = false;
        persist();
      }
    },
  };
}
