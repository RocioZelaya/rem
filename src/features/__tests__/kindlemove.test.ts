import { all, openFake } from './sqlFake';
import { books, fileNames, kindleFiles } from '@/db/kindle';
import { planMoves, safeFolder, type FolderEntry } from '../kindle/names';

jest.mock('@/db', () => jest.requireActual('./sqlFake'));

/* ---------- KIN-12: mover libros entre carpetas ---------- */

const DS = '/mnt/us/koreader/docsettings';
const ROOTS = ['/mnt/us/documents', '/mnt/us/koreader/Books'];

/** Carpetas en memoria: "x/" = carpeta */
const tree = (t: Record<string, string[]>) => (folder: string): FolderEntry[] | null =>
  t[folder]?.map((n) => ({ name: n.replace(/\/$/, ''), isDirectory: n.endsWith('/') })) ?? null;

describe('carpeta destino', () => {
  it('adentro de las carpetas con libros (o una de ellas), prolija, nunca un .sdr ni una oculta', () => {
    expect(safeFolder('/mnt/us/documents', ROOTS)).toBe(true);
    expect(safeFolder('/mnt/us/koreader/Books/novelas/rusas', ROOTS)).toBe(true);
    for (const bad of [
      '/mnt/us',
      '/mnt/us/koreader',
      '/mnt/us/koreader/docsettings/mnt/us/documents',
      '/mnt/us/documents/../system',
      '/mnt/us/documents/./x',
      '/mnt/us/documents//x',
      '/mnt/us/documents/',
      '/mnt/us/documents/Dune.sdr',
      '/mnt/us/documents/.oculta',
      '/mnt/us/documentsX',
      'mnt/us/documents',
      '/mnt/us/documents/a\nb',
    ])
      expect([bad, safeFolder(bad, ROOTS)]).toEqual([bad, false]);
  });
});

describe('planificar movimientos', () => {
  it('mueve el libro con su .sdr al lado y su espejo en docsettings (primero los .sdr)', () => {
    const list = tree({
      '/mnt/us/documents': ['Dune.epub', 'Dune.sdr/', 'Ficciones.pdf'],
      [`${DS}/mnt/us/documents`]: ['Ficciones.sdr/'],
      '/mnt/us/koreader/Books/scifi': [],
    });
    const plan = planMoves(['/mnt/us/documents/Dune.epub', '/mnt/us/documents/Ficciones.pdf'], '/mnt/us/koreader/Books/scifi', list, DS);
    expect(plan.skipped).toEqual([]);
    expect(plan.ops.map((o) => o.moves)).toEqual([
      [
        { from: '/mnt/us/documents/Dune.sdr', to: '/mnt/us/koreader/Books/scifi/Dune.sdr' },
        { from: '/mnt/us/documents/Dune.epub', to: '/mnt/us/koreader/Books/scifi/Dune.epub' },
      ],
      [
        { from: `${DS}/mnt/us/documents/Ficciones.sdr`, to: `${DS}/mnt/us/koreader/Books/scifi/Ficciones.sdr` },
        { from: '/mnt/us/documents/Ficciones.pdf', to: '/mnt/us/koreader/Books/scifi/Ficciones.pdf' },
      ],
    ]);
  });

  it('el .sdr con otras mayúsculas (FAT) se encuentra y llega con el nombre del libro', () => {
    const list = tree({ '/mnt/us/documents': ['Dune.epub', 'DUNE.sdr/'], '/mnt/us/documents/rem': [] });
    const [op] = planMoves(['/mnt/us/documents/Dune.epub'], '/mnt/us/documents/rem', list, DS).ops;
    expect(op.moves[0]).toEqual({ from: '/mnt/us/documents/DUNE.sdr', to: '/mnt/us/documents/rem/Dune.sdr' });
  });

  it('saltea: ya está ahí, no aparece, .sdr compartido con otro formato y choques sin distinguir mayúsculas', () => {
    const list = tree({
      '/mnt/us/documents': ['Dune.epub', 'dune.pdf', 'Dune.sdr/', 'Klara.epub', 'Rayuela.mobi', 'Maus.cbz'],
      '/mnt/us/documents/rem': ['KLARA.EPUB', 'Ya.epub', 'rayuela.sdr/'],
      [`${DS}/mnt/us/documents/rem`]: ['Maus.sdr/'],
    });
    const plan = planMoves(
      [
        '/mnt/us/documents/rem/Ya.epub',
        '/mnt/us/documents/Fantasma.epub',
        '/mnt/us/documents/Dune.epub',
        '/mnt/us/documents/Klara.epub',
        '/mnt/us/documents/Rayuela.mobi',
        '/mnt/us/documents/Maus.cbz',
      ],
      '/mnt/us/documents/rem',
      list,
      DS,
    );
    expect(plan.ops).toEqual([]);
    expect(plan.skipped.map((s) => s.reason)).toEqual(['same', 'missing', 'shared', 'clash', 'clash', 'clash']);
  });

  it('dos libros de la tanda con el mismo nombre (de carpetas distintas): el segundo se saltea', () => {
    const list = tree({ '/mnt/us/documents/a': ['Dune.epub'], '/mnt/us/documents/b': ['dune.epub'], '/mnt/us/documents/c': [] });
    const plan = planMoves(['/mnt/us/documents/a/Dune.epub', '/mnt/us/documents/b/dune.epub'], '/mnt/us/documents/c', list, DS);
    expect(plan.ops).toHaveLength(1);
    expect(plan.skipped).toEqual([{ path: '/mnt/us/documents/b/dune.epub', reason: 'clash' }]);
  });

  it('una carpeta origen que no se pudo leer: no se mueve nada de ahí', () => {
    const plan = planMoves(['/mnt/us/documents/x/a.epub'], '/mnt/us/documents', tree({ '/mnt/us/documents': [] }), DS);
    expect(plan.skipped).toEqual([{ path: '/mnt/us/documents/x/a.epub', reason: 'missing' }]);
  });
});

const SCHEMA = `
  CREATE TABLE books (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, authors TEXT, pages INTEGER, md5 TEXT UNIQUE,
    progress REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'reading', last_open INTEGER,
    total_read_sec INTEGER NOT NULL DEFAULT 0, review_text TEXT, review_rating INTEGER, review_at INTEGER,
    status_locked INTEGER NOT NULL DEFAULT 0,
    title_custom TEXT, author_custom TEXT, file_path TEXT, name_pending INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE kindle_file_names (path TEXT PRIMARY KEY, title TEXT NOT NULL, author TEXT, pending INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL);
`;

describe('rem después de mover', () => {
  beforeEach(() => openFake(SCHEMA));

  it('la ficha sigue al libro (ruta nueva) y lo editado de un sin leer también, sin perder si estaba pendiente', () => {
    books.importAmazon([{ path: '/mnt/us/documents/a.azw3', title: 'A', author: null, progress: 1, finished: true, lastOpen: 1, cdeKey: null }]);
    books.movedPath('/mnt/us/documents/a.azw3', '/mnt/us/documents/rem/a.azw3');
    expect(all('SELECT file_path FROM books')).toEqual([{ file_path: '/mnt/us/documents/rem/a.azw3' }]);

    fileNames.set('/mnt/us/documents/b.epub', 'B', null);
    fileNames.moved('/mnt/us/documents/b.epub', '/mnt/us/documents/rem/b.epub');
    expect(fileNames.all()).toEqual([expect.objectContaining({ path: '/mnt/us/documents/rem/b.epub', pending: 1 })]);
  });

  it('un sin leer movido cambia de ruta y de carpeta (la otra sesión filtra por carpeta)', () => {
    const kv: Record<string, string> = {};
    const db = jest.requireMock('@/db') as { setKv: (k: string, v: string) => void; getKvJson: <T>(k: string, f: T) => T };
    const spySet = jest.spyOn(db, 'setKv').mockImplementation((k, v) => {
      kv[k] = v;
    });
    const spyGet = jest.spyOn(db, 'getKvJson').mockImplementation(((k: string, f: unknown) => (kv[k] ? JSON.parse(kv[k]) : f)) as typeof db.getKvJson);
    kv.kindle_files = JSON.stringify({ at: 1, total: 1, truncated: false, unread: [{ path: '/mnt/us/documents/b.epub', name: 'b.epub', folder: 'documents', size: 1 }] });
    kindleFiles.moved('/mnt/us/documents/b.epub', '/mnt/us/koreader/Books/novelas/b.epub');
    expect(kindleFiles.get().unread).toEqual([{ path: '/mnt/us/koreader/Books/novelas/b.epub', name: 'b.epub', folder: 'koreader/Books/novelas', size: 1 }]);
    spySet.mockRestore();
    spyGet.mockRestore();
  });
});
