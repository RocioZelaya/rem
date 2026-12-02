import { all, first, getKvJson, run, setKv, tx } from './index';
import { newId } from '@/lib/random';
import type { BookStatus, BookSummary, Highlight, SidecarInfo } from '@/features/kindle/koreader';
import { amazonRead, type AmazonEntry } from '@/features/kindle/amazon';
import { normTitle, relFolder, titleFromFile, titleKeys, unreadFiles, type KindleFile } from '@/features/kindle/scan';

export interface Book {
  id: string;
  title: string;
  authors: string | null;
  pages: number | null;
  md5: string | null;
  progress: number;
  status: BookStatus;
  last_open: number | null;
  total_read_sec: number;
  review_text: string | null;
  review_rating: number | null;
  review_at: number | null;
  /** 1 = la usuaria cambió el estado a mano en rem; la sincronización no lo pisa */
  status_locked: number;
  /** KIN-07: título y autor editados en rem (la sincronización no los pisa); null = los del Kindle */
  title_custom: string | null;
  author_custom: string | null;
  /** ruta del libro en el Kindle, sacada del .sdr al sincronizar */
  file_path: string | null;
  /** 1 = falta mandar el título/autor editado al Kindle (renombre + custom_metadata.lua) */
  name_pending: number;
}

/** KIN-07: título y autor editados de un libro sin leer (no tiene fila en books), por su ruta en el Kindle */
export interface FileName {
  path: string;
  title: string;
  author: string | null;
  pending: number;
  updated_at: number;
}

export interface OutboxFile {
  id: string;
  name: string;
  uri: string;
  size: number | null;
  added_at: number;
  sent_at: number | null;
}

export const books = {
  list: (status?: BookStatus) =>
    status
      ? all<Book>('SELECT * FROM books WHERE status = ? ORDER BY last_open DESC', [status])
      : all<Book>('SELECT * FROM books ORDER BY last_open DESC'),
  get: (id: string) => first<Book>('SELECT * FROM books WHERE id = ?', [id]),
  /** Segundos leídos desde `from` (inclusive), por libro */
  secondsSince: (from: string) =>
    Object.fromEntries(
      all<{ book_id: string; s: number }>('SELECT book_id, SUM(seconds) AS s FROM reading_days WHERE date >= ? GROUP BY book_id', [from]).map((r) => [
        r.book_id,
        r.s,
      ]),
    ) as Record<string, number>,
  /** Segundos leídos un día (para el detalle del día) */
  secondsOn: (date: string) => first<{ s: number | null }>('SELECT SUM(seconds) AS s FROM reading_days WHERE date = ?', [date])?.s ?? 0,

  /** Mezcla lo que vino de KOReader con lo que ya había (las reseñas y estados manuales se conservan) */
  importFromKindle(summaries: BookSummary[], sidecars: SidecarInfo[]): { added: number; updated: number } {
    const byMd5 = new Map(sidecars.filter((s) => s.md5).map((s) => [s.md5!, s]));
    let added = 0;
    let updated = 0;
    tx(() => {
      for (const b of summaries) {
        const side = b.md5 ? byMd5.get(b.md5) : undefined;
        const progress = side?.progress ?? b.progress;
        const status: BookStatus = side?.status ?? (progress >= 0.99 ? 'complete' : 'reading');
        // sin md5 se reconoce por el título del Kindle o por el editado (KOReader puede pasar a usar el editado: KIN-07);
        // con md5 nuevo, también una fila sin md5 del mismo libro (leído antes en el lector de Amazon o solo por su sidecar)
        const existing = (b.md5 ? first<Book>('SELECT * FROM books WHERE md5 = ?', [b.md5]) : null) ?? withoutMd5(side?.file ?? null, b.title);
        const id = existing?.id ?? newId();
        const file = side?.file ?? null;
        if (existing) {
          // title/authors son siempre los del Kindle; lo editado vive en title_custom/author_custom y no se toca
          run(
            `UPDATE books SET title=?, authors=?, pages=?, progress=?, last_open=?, total_read_sec=?,
               status = CASE WHEN status_locked = 1 THEN status ELSE ? END,
               review_text = COALESCE(review_text, ?), review_rating = COALESCE(review_rating, ?),
               file_path = COALESCE(?, file_path), md5 = COALESCE(md5, ?)
             WHERE id=?`,
            [b.title, b.authors, b.pages, progress, b.lastOpen, b.totalReadSec, status, side?.note ?? null, side?.rating ?? null, file, b.md5, id],
          );
          updated++;
        } else {
          run(
            'INSERT INTO books (id,title,authors,pages,md5,progress,status,last_open,total_read_sec,review_text,review_rating,file_path) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
            [id, b.title, b.authors, b.pages, b.md5, progress, status, b.lastOpen, b.totalReadSec, side?.note ?? null, side?.rating ?? null, file],
          );
          added++;
        }
        adoptFileName(id, file);
        // KIN-05: si se leyó el sidecar, sus subrayados reemplazan los de antes (borrados en el Kindle = borrados acá).
        // Sin sidecar (no se leyó, o vino de un archivo por USB) no se toca nada.
        if (side) highlights.replace(id, side.highlights);
        for (const [date, seconds] of Object.entries(b.days)) {
          run(
            'INSERT INTO reading_days (book_id, date, seconds) VALUES (?,?,?) ON CONFLICT(book_id, date) DO UPDATE SET seconds = excluded.seconds',
            [id, date, seconds],
          );
        }
      }
      // KIN-02: un libro con sidecar de KOReader pero sin fila en las estadísticas (estadísticas apagadas o borradas)
      // antes desaparecía de todas las estanterías: entra con lo que dice su sidecar
      const used = new Set(summaries.flatMap((b) => (b.md5 ? [b.md5] : [])));
      for (const side of sidecars) {
        if (side.md5 && used.has(side.md5)) continue;
        if (!side.md5 && !side.file) continue;
        if (side.md5) used.add(side.md5);
        const title = side.title ?? (side.file ? titleFromFile(side.file.slice(side.file.lastIndexOf('/') + 1)) : null);
        if (!title) continue;
        const progress = side.progress ?? 0;
        const status: BookStatus = side.status ?? (progress >= 0.99 ? 'complete' : 'reading');
        const existing = (side.md5 ? first<Book>('SELECT * FROM books WHERE md5 = ?', [side.md5]) : null) ?? withoutMd5(side.file ?? null, side.title);
        const id = existing?.id ?? newId();
        if (existing) {
          run(
            `UPDATE books SET progress = MAX(progress, ?), status = CASE WHEN status_locked = 1 THEN status ELSE ? END,
               review_text = COALESCE(review_text, ?), review_rating = COALESCE(review_rating, ?),
               file_path = COALESCE(?, file_path), md5 = COALESCE(md5, ?), authors = COALESCE(authors, ?)
             WHERE id = ?`,
            [progress, status, side.note, side.rating, side.file ?? null, side.md5, side.authors, id],
          );
          updated++;
        } else {
          run(
            'INSERT INTO books (id,title,authors,pages,md5,progress,status,last_open,total_read_sec,review_text,review_rating,file_path) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
            [id, title, side.authors, null, side.md5, progress, status, null, 0, side.note, side.rating, side.file ?? null],
          );
          added++;
        }
        adoptFileName(id, side.file ?? null);
        highlights.replace(id, side.highlights);
      }
    });
    return { added, updated };
  },

  /**
   * KIN-02: lo leído en el lector de Amazon (antes de KOReader). Los terminados entran como terminados y los empezados
   * como leyendo, con su porcentaje; no se duplica lo que ya vino de KOReader (mismo archivo o mismo título) y nunca se
   * pisa un estado elegido a mano. Un libro que ya está pasa a terminado solo si en Amazon se terminó, no está
   * abandonado y KOReader no lo abrió después (si lo está releyendo, manda KOReader). Va después de `importFromKindle`.
   */
  importAmazon(entries: AmazonEntry[]): { added: number; completed: number } {
    let added = 0;
    let completed = 0;
    tx(() => {
      const rows = all<Book>('SELECT * FROM books');
      const byPath = new Map(rows.flatMap((b) => (b.file_path ? [[b.file_path, b] as const] : [])));
      const byTitle = new Map<string, Book>();
      for (const b of rows)
        for (const tt of [b.title, b.title_custom]) {
          const k = tt ? normTitle(tt) : '';
          if (k && !byTitle.has(k)) byTitle.set(k, b);
        }
      for (const e of amazonRead(entries)) {
        const name = e.path.slice(e.path.lastIndexOf('/') + 1);
        const keys = [...(e.title ? [normTitle(e.title)] : []), ...titleKeys(name)].filter(Boolean);
        const existing = byPath.get(e.path) ?? keys.map((k) => byTitle.get(k)).find(Boolean);
        if (existing) {
          const newer = existing.last_open != null && e.lastOpen != null && existing.last_open > e.lastOpen;
          const complete = e.finished && !existing.status_locked && existing.status === 'reading' && !newer;
          run(
            `UPDATE books SET status = CASE WHEN ? THEN 'complete' ELSE status END, file_path = COALESCE(file_path, ?),
               progress = CASE WHEN ? THEN MAX(progress, ?) ELSE progress END, last_open = COALESCE(last_open, ?) WHERE id = ?`,
            [complete ? 1 : 0, e.path, newer ? 0 : 1, e.progress ?? 0, e.lastOpen, existing.id],
          );
          if (complete) completed++;
          continue;
        }
        const id = newId();
        const title = e.title ?? titleFromFile(name);
        run(
          'INSERT INTO books (id,title,authors,pages,md5,progress,status,last_open,total_read_sec,file_path) VALUES (?,?,?,?,?,?,?,?,?,?)',
          [id, title, e.author, null, null, e.finished ? (e.progress ?? 1) : (e.progress ?? 0), e.finished ? 'complete' : 'reading', e.lastOpen, 0, e.path],
        );
        adoptFileName(id, e.path);
        const b = first<Book>('SELECT * FROM books WHERE id = ?', [id])!;
        byPath.set(e.path, b);
        for (const k of keys) if (!byTitle.has(k)) byTitle.set(k, b);
        added++;
        if (e.finished) completed++;
      }
    });
    return { added, completed };
  },

  setStatus: (id: string, status: BookStatus) => run('UPDATE books SET status = ?, status_locked = 1 WHERE id = ?', [status, id]),
  setReview: (id: string, text: string | null, rating: number | null) =>
    run('UPDATE books SET review_text = ?, review_rating = ?, review_at = ? WHERE id = ?', [text, rating, Date.now(), id]),
  /** KIN-07: título y autor editados en rem; quedan pendientes de mandar al Kindle */
  setName: (id: string, title: string, author: string | null) =>
    run('UPDATE books SET title_custom = ?, author_custom = ?, name_pending = 1 WHERE id = ?', [title, author, id]),
  /** Los editados que faltan mandar y de los que se sabe dónde están en el Kindle */
  pendingNames: () => all<Book>('SELECT * FROM books WHERE name_pending = 1 AND file_path IS NOT NULL AND title_custom IS NOT NULL'),
  /** Ya está en el Kindle (con su ruta nueva si se renombró) */
  nameSent: (id: string, path: string) => run('UPDATE books SET name_pending = 0, file_path = ? WHERE id = ?', [path, id]),
  /** Se renombró en el Kindle pero los metadatos siguen pendientes: solo la ruta nueva */
  moved: (id: string, path: string) => run('UPDATE books SET file_path = ? WHERE id = ?', [path, id]),
  /** KIN-12: el libro que estaba en `from` ahora está en `to` */
  movedPath: (from: string, to: string) => run('UPDATE books SET file_path = ? WHERE file_path = ?', [to, from]),
  remove: (id: string) =>
    tx(() => {
      run('DELETE FROM reading_days WHERE book_id = ?', [id]);
      run('DELETE FROM book_highlights WHERE book_id = ?', [id]);
      run('DELETE FROM books WHERE id = ?', [id]);
    }),
};

export interface BookHighlight {
  id: string;
  book_id: string;
  text: string;
  note: string | null;
  chapter: string | null;
  page: number | null;
  created_at: string | null;
}

/** Subrayados de KOReader por libro (KIN-05) */
export const highlights = {
  /** En el orden del libro (página), y los sin página por fecha */
  list: (bookId: string) =>
    all<BookHighlight>('SELECT * FROM book_highlights WHERE book_id = ? ORDER BY page IS NULL, page, created_at, rowid', [bookId]),
  /**
   * Cambia los subrayados de un libro por estos. Sin transacción propia: la de expo-sqlite no se anida
   * (adentro de `importFromKindle` hacía "cannot rollback"); quien la llame la pone.
   */
  replace(bookId: string, list: Highlight[]) {
    run('DELETE FROM book_highlights WHERE book_id = ?', [bookId]);
    for (const h of list)
      run('INSERT OR IGNORE INTO book_highlights (id, book_id, text, note, chapter, page, created_at) VALUES (?,?,?,?,?,?,?)', [
        newId(),
        bookId,
        h.text,
        h.note,
        h.chapter,
        h.page,
        h.createdAt,
      ]);
  },
};

export const outbox = {
  list: () => all<OutboxFile>('SELECT * FROM kindle_outbox ORDER BY sent_at IS NOT NULL, added_at DESC'),
  pending: () => all<OutboxFile>('SELECT * FROM kindle_outbox WHERE sent_at IS NULL ORDER BY added_at'),
  add: (f: { name: string; uri: string; size: number | null }) =>
    run('INSERT INTO kindle_outbox (id, name, uri, size, added_at) VALUES (?,?,?,?,?)', [newId(), f.name, f.uri, f.size, Date.now()]),
  markSent: (id: string) => run('UPDATE kindle_outbox SET sent_at = ? WHERE id = ?', [Date.now(), id]),
  remove: (id: string) => run('DELETE FROM kindle_outbox WHERE id = ?', [id]),
};

/* ---------- libros en el Kindle (KIN-02): se guardan en kv, sin tabla propia ---------- */

export interface KindleFilesState {
  at: number | null;
  /** solo los nunca abiertos */
  unread: KindleFile[];
  /** cuántos libros hay en total en las carpetas recorridas */
  total: number;
  truncated: boolean;
}

const FILES_KEY = 'kindle_files';
const EMPTY: KindleFilesState = { at: null, unread: [], total: 0, truncated: false };

export const kindleFiles = {
  get: (): KindleFilesState => ({ ...EMPTY, ...getKvJson<Partial<KindleFilesState>>(FILES_KEY, {}) }),
  /** Guarda lo que hay en el Kindle, ya cruzado con lo leído (sidecars y títulos de la biblioteca) */
  save(scan: { files: KindleFile[]; openedSdrs: string[]; sidecarTitles: string[]; truncated: boolean }, docsettings: string) {
    const titles = [...libraryTitles(), ...scan.sidecarTitles];
    const unread = unreadFiles(scan.files, new Set(scan.openedSdrs), titles, docsettings, libraryPaths());
    setKv(FILES_KEY, JSON.stringify({ at: Date.now(), unread, total: scan.files.length, truncated: scan.truncated } satisfies KindleFilesState));
    return unread.length;
  },
  /** Los sin leer, sacando los que ya están en la biblioteca (por si se leyeron después de la última pasada) */
  unread(): KindleFile[] {
    const read = new Set(libraryTitles().map(normTitle));
    const paths = libraryPaths();
    return kindleFiles.get().unread.filter((f) => !paths.has(f.path) && !titleKeys(f.name).some((k) => read.has(k)));
  },
  find: (path: string) => kindleFiles.get().unread.find((f) => f.path === path) ?? null,
  /** KIN-08: un sin leer borrado desde rem sale de la lista en el momento */
  drop(path: string) {
    const state = kindleFiles.get();
    if (!state.unread.some((f) => f.path === path)) return;
    setKv(FILES_KEY, JSON.stringify({ ...state, unread: state.unread.filter((f) => f.path !== path), total: Math.max(0, state.total - 1) }));
  },
  /** KIN-07/12: un sin leer que se renombró o se movió en el Kindle sigue en la lista con su ruta (y carpeta) nueva hasta la próxima pasada */
  moved(from: string, to: string) {
    const state = kindleFiles.get();
    const name = to.slice(to.lastIndexOf('/') + 1);
    const folder = relFolder(to.slice(0, to.lastIndexOf('/')));
    setKv(FILES_KEY, JSON.stringify({ ...state, unread: state.unread.map((f) => (f.path === from ? { ...f, path: to, name, folder } : f)) }));
  },
};

/** Rutas de los libros de la biblioteca (un libro leído en el lector de Amazon no es "sin leer": KIN-02) */
const libraryPaths = () => new Set(all<{ file_path: string }>('SELECT file_path FROM books WHERE file_path IS NOT NULL').map((b) => b.file_path));

/** Una fila sin md5 del mismo libro: por su ruta en el Kindle o por su título (del Kindle o el editado) */
const withoutMd5 = (file: string | null, title: string | null) =>
  (file ? first<Book>('SELECT * FROM books WHERE file_path = ? AND md5 IS NULL', [file]) : null) ??
  (title ? first<Book>('SELECT * FROM books WHERE (title = ? OR title_custom = ?) AND md5 IS NULL', [title, title]) : null);

/** Un libro sin leer que había editado (KIN-07) y ahora está en la biblioteca: lo editado pasa a su ficha */
function adoptFileName(id: string, file: string | null) {
  if (!file) return;
  const edit = first<FileName>('SELECT * FROM kindle_file_names WHERE path = ?', [file]);
  if (!edit) return;
  run(
    `UPDATE books SET title_custom = COALESCE(title_custom, ?), author_custom = CASE WHEN title_custom IS NULL THEN ? ELSE author_custom END,
       name_pending = CASE WHEN title_custom IS NULL THEN ? ELSE name_pending END WHERE id = ?`,
    [edit.title, edit.author, edit.pending, id],
  );
  run('DELETE FROM kindle_file_names WHERE path = ?', [file]);
}

/** Títulos de la biblioteca: los del Kindle y los editados (un libro renombrado con el título editado no es "sin leer") */
const libraryTitles = () =>
  all<{ title: string; title_custom: string | null }>('SELECT title, title_custom FROM books').flatMap((b) => (b.title_custom ? [b.title, b.title_custom] : [b.title]));

/** KIN-07: título y autor editados de libros sin leer, por su ruta en el Kindle */
export const fileNames = {
  get: (path: string) => first<FileName>('SELECT * FROM kindle_file_names WHERE path = ?', [path]),
  all: () => all<FileName>('SELECT * FROM kindle_file_names'),
  set: (path: string, title: string, author: string | null) =>
    run(
      'INSERT INTO kindle_file_names (path, title, author, pending, updated_at) VALUES (?,?,?,1,?) ON CONFLICT(path) DO UPDATE SET title = excluded.title, author = excluded.author, pending = 1, updated_at = excluded.updated_at',
      [path, title, author, Date.now()],
    ),
  pending: () => all<FileName>('SELECT * FROM kindle_file_names WHERE pending = 1'),
  remove: (path: string) => run('DELETE FROM kindle_file_names WHERE path = ?', [path]),
  /** KIN-12: el libro se movió de carpeta: lo editado lo sigue (sin cambiar si falta mandarlo) */
  moved: (from: string, to: string) =>
    tx(() => {
      run('DELETE FROM kindle_file_names WHERE path = ?', [to]);
      run('UPDATE kindle_file_names SET path = ? WHERE path = ?', [to, from]);
    }),
  /** Ya está en el Kindle: si se renombró, lo editado sigue a la ruta nueva */
  sent: (from: string, to: string, pending = 0) =>
    tx(() => {
      if (from !== to) run('DELETE FROM kindle_file_names WHERE path = ?', [to]);
      run('UPDATE kindle_file_names SET path = ?, pending = ? WHERE path = ?', [to, pending, from]);
    }),
};
