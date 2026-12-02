import * as SQLite from 'expo-sqlite';

export type Param = string | number | null;

/** Lo mínimo que rem necesita de SQLite. En Android es expo-sqlite; en web, sql.js (driver.web.ts). */
export interface SqlDriver {
  execSync(sql: string): void;
  runSync(sql: string, params?: Param[]): void;
  getAllSync<T>(sql: string, params?: Param[]): T[];
  getFirstSync<T>(sql: string, params?: Param[]): T | null;
  withTransactionSync(fn: () => void): void;
}

export async function openDriver(): Promise<SqlDriver> {
  const db = SQLite.openDatabaseSync('rem.db');
  db.execSync('PRAGMA journal_mode = WAL;');
  return {
    execSync: (sql) => db.execSync(sql),
    runSync: (sql, params = []) => {
      db.runSync(sql, params);
    },
    getAllSync: <T,>(sql: string, params: Param[] = []) => db.getAllSync<T>(sql, params),
    getFirstSync: <T,>(sql: string, params: Param[] = []) => db.getFirstSync<T>(sql, params) ?? null,
    withTransactionSync: (fn) => db.withTransactionSync(fn),
  };
}
