import { Directory, File } from 'expo-file-system';
import * as SQLite from 'expo-sqlite';
import { amazonEntries, readStateMarks, type AmazonEntry } from './amazon';
import { summarizeStats, type BookSummary, type PageStat, type StatsBook } from './koreader';

const NAME = 'koreader-statistics.sqlite3';

/**
 * Abre una base bajada del Kindle (expo-sqlite abre bases dentro de su carpeta: se copia ahí primero, con su `-wal`
 * si vino) y corre `fn`; después la borra.
 */
async function withCopy<T>(uri: string, name: string, fn: (db: SQLite.SQLiteDatabase) => Promise<T>, wal?: string | null): Promise<T> {
  const dirPath = SQLite.defaultDatabaseDirectory.replace(/^file:\/\//, '');
  const dir = new Directory(`file://${dirPath}`);
  const target = new File(dir, name);
  const targetWal = new File(dir, `${name}-wal`);
  for (const f of [target, targetWal, new File(dir, `${name}-shm`)]) if (f.exists) f.delete();
  new File(uri).copy(target);
  if (wal) new File(wal).copy(targetWal);
  const db = await SQLite.openDatabaseAsync(name, { useNewConnection: true }, dirPath);
  try {
    return await fn(db);
  } finally {
    await db.closeAsync();
  }
}

/** Lee un statistics.sqlite3 de KOReader (bajado por SFTP o elegido a mano) */
export async function readStatsFile(uri: string): Promise<BookSummary[]> {
  return withCopy(uri, NAME, async (db) => {
    const books = await db.getAllAsync<StatsBook>('SELECT id, title, authors, pages, md5, last_open, total_read_time FROM book');
    const pages = await db.getAllAsync<PageStat>('SELECT id_book, page, start_time, duration, total_pages FROM page_stat_data');
    return summarizeStats(books, pages);
  });
}

type Row = Record<string, unknown>;

/**
 * KIN-02: los libros del lector de Amazon (cc.db y, si vino, el "marcar como leído" de fmcache.db).
 * `SELECT *`: las columnas cambian entre firmwares; las que faltan quedan en null.
 */
export async function readAmazonFiles(cc: { uri: string; wal: string | null }, fmcache: string | null): Promise<AmazonEntry[]> {
  const marks = fmcache
    ? await withCopy(fmcache, 'kindle-fmcache.db', (db) => db.getAllAsync<Row>('SELECT * FROM records')).then(readStateMarks, () => new Map<string, boolean>())
    : new Map<string, boolean>();
  return withCopy(cc.uri, 'kindle-cc.db', (db) => db.getAllAsync<Row>("SELECT * FROM Entries WHERE p_type = 'Entry:Item'"), cc.wal).then((rows) =>
    amazonEntries(rows, marks),
  );
}
