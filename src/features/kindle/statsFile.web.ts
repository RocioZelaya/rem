import { Asset } from 'expo-asset';
import initSqlJs from 'sql.js';
import sqlWasm from 'sql.js/dist/sql-wasm.wasm';
import type { AmazonEntry } from './amazon';
import { summarizeStats, type BookSummary, type PageStat, type StatsBook } from './koreader';

/** En el navegador el archivo se lee con sql.js */
export async function readStatsFile(uri: string): Promise<BookSummary[]> {
  const SQL = await initSqlJs({ locateFile: () => Asset.fromModule(sqlWasm).uri });
  const bytes = new Uint8Array(await (await fetch(uri)).arrayBuffer());
  const db = new SQL.Database(bytes);
  const rows = <T,>(sql: string): T[] => {
    const res = db.exec(sql)[0];
    if (!res) return [];
    return res.values.map((v) => Object.fromEntries(res.columns.map((c, i) => [c, v[i]])) as T);
  };
  try {
    return summarizeStats(
      rows<StatsBook>('SELECT id, title, authors, pages, md5, last_open, total_read_time FROM book'),
      rows<PageStat>('SELECT id_book, page, start_time, duration, total_pages FROM page_stat_data'),
    );
  } finally {
    db.close();
  }
}

/** En el navegador no hay SFTP: nunca se llama */
export const readAmazonFiles = async (_cc: { uri: string; wal: string | null }, _fmcache: string | null): Promise<AmazonEntry[]> => [];
