/* eslint-disable import/first -- los jest.mock tienen que ir antes de los imports */
import { addTombstone, deleteTargets, forgetName, reconcile, safeChild, withoutDeleted, type Tombstone } from '../kindle/deletes';
import type { BookSummary, SidecarInfo } from '../kindle/koreader';
import type { KindleFile } from '../kindle/scan';

/* ---------- KIN-08: borrar libros desde rem y del Kindle ---------- */

const ROOTS = ['/mnt/us/documents', '/mnt/us/koreader/Books'];
const DS = '/mnt/us/koreader/docsettings';

/* kv en memoria (sqlFake no guarda kv) */
const mockKv = new Map<string, string>();
jest.mock('@/db', () => ({
  ...jest.requireActual('./sqlFake'),
  getKv: (k: string) => mockKv.get(k) ?? null,
  setKv: (k: string, v: string) => mockKv.set(k, v),
  getKvJson: (k: string, f: unknown) => (mockKv.has(k) ? JSON.parse(mockKv.get(k)!) : f),
}));
jest.mock('@/lib/secureStorage', () => ({ secureStorage: { get: async () => 'root', set: async () => undefined } }));
jest.mock('../kindle/files', () => ({ clearSendCopies: () => undefined, withRenamedCopy: () => undefined }));
jest.mock('../kindle/statsFile', () => ({ readStatsFile: async () => [] }));

/** Kindle falso: archivos (con tamaño y contenido) y carpetas en memoria, con la API de la librería de SFTP */
const mockFs = { files: new Map<string, { size: number; text: string }>(), dirs: new Set<string>(), online: true, failRm: new Set<string>() };
const mockOps: string[] = [];
/** lo "bajado" al teléfono: ruta local → texto */
const mockLocal = new Map<string, string>();

jest.mock('expo-file-system', () => {
  class Directory {
    uri: string;
    exists = false;
    constructor(parent: { uri: string } | string, name: string) {
      this.uri = `${typeof parent === 'string' ? parent : parent.uri}/${name}`;
    }
    create() {}
    delete() {}
  }
  class File {
    path: string;
    constructor(path: string) {
      this.path = path;
    }
    async text() {
      return mockLocal.get(this.path.replace(/^file:\/\//, '')) ?? '';
    }
  }
  return { Directory, File, Paths: { cache: 'file:///cache' } };
});

jest.mock('@dylankenneally/react-native-ssh-sftp', () => ({
  __esModule: true,
  default: {
    connectWithPassword: async () => {
      if (!mockFs.online) throw new Error('timeout');
      const parent = (p: string) => p.slice(0, p.lastIndexOf('/'));
      const children = (dir: string) => [
        ...[...mockFs.dirs].filter((d) => parent(d) === dir).map((d) => ({ filename: `${d.slice(dir.length + 1)}/`, isDirectory: true })),
        ...[...mockFs.files].filter(([f]) => parent(f) === dir).map(([f, v]) => ({ filename: f.slice(dir.length + 1), isDirectory: false, fileSize: v.size })),
      ];
      return {
        connectSFTP: async () => undefined,
        disconnect: () => undefined,
        sftpLs: async (p: string) => {
          if (!mockFs.dirs.has(p)) throw new Error('no such dir');
          return children(p);
        },
        sftpDownload: async (remote: string, local: string) => {
          const f = mockFs.files.get(remote);
          if (!f) throw new Error('no such file');
          const path = `${local}/${remote.slice(remote.lastIndexOf('/') + 1)}`;
          mockLocal.set(path, f.text);
          return path;
        },
        sftpRm: async (p: string) => {
          if (mockFs.failRm.has(p) || !mockFs.files.delete(p)) throw new Error('rm failed');
          mockOps.push(`rm ${p}`);
        },
        sftpRmdir: async (p: string) => {
          if (children(p).length) throw new Error('not empty');
          mockFs.dirs.delete(p);
          mockOps.push(`rmdir ${p}`);
        },
      };
    },
  },
}));

import { openFake, all } from './sqlFake';
import { books, kindleFiles } from '@/db/kindle';
import { saveConnection } from '../kindle/connection';
import { removeFromKindle } from '../kindle/device';
import { applyDeletes, forgetDeletedName, getTombstones, pendingDeletes, removeBook, removeUnread } from '../kindle/remove';

/** Arma el Kindle: "ruta" (archivo de 100 bytes), ["ruta", tamaño, texto] o "carpeta/" */
const tree = (paths: (string | [string, number, string?])[]) => {
  mockFs.files.clear();
  mockFs.dirs.clear();
  mockOps.length = 0;
  mockFs.failRm.clear();
  for (const p of paths) {
    const [path, size, text] = typeof p === 'string' ? [p, 100, ''] : p;
    const clean = path.replace(/\/$/, '');
    if (path.endsWith('/')) mockFs.dirs.add(clean);
    else mockFs.files.set(clean, { size, text: text ?? '' });
    const parts = clean.split('/');
    for (let i = 2; i < parts.length; i++) mockFs.dirs.add(parts.slice(0, i).join('/'));
  }
};
const exists = (p: string) => mockFs.files.has(p) || mockFs.dirs.has(p);
/** metadata.epub.lua de KOReader con su md5 */
const meta = (md5: string) => `return { ["partial_md5_checksum"] = "${md5}" }`;

describe('qué se puede borrar', () => {
  it('un libro adentro de las carpetas con libros: el archivo, su .sdr y su espejo en docsettings', () => {
    expect(deleteTargets('/mnt/us/documents/rem/Klara.epub', ROOTS, DS)).toEqual({
      file: '/mnt/us/documents/rem/Klara.epub',
      sdr: '/mnt/us/documents/rem/Klara.sdr',
      mirror: `${DS}/mnt/us/documents/rem/Klara.sdr`,
    });
    expect(deleteTargets('/mnt/us/koreader/Books/g.fb2.zip', ROOTS, DS)?.sdr).toBe('/mnt/us/koreader/Books/g.fb2.sdr');
  });

  it('nunca fuera de las carpetas, ni con "..", ni algo que no es un libro', () => {
    for (const p of [
      '/mnt/us/koreader/settings/statistics.sqlite3',
      '/mnt/us/system/x.epub',
      '/mnt/us/documents/../system/x.epub',
      '/mnt/us/documents/./x.epub',
      '/mnt/us/documents//x.epub',
      '/mnt/us/documents',
      '/mnt/us/documents/',
      '/mnt/us/documents/notas.lua',
      '/mnt/us/documents/x.sdr',
      'documents/x.epub',
      '/mnt/us/documentsX/x.epub',
      '/mnt/us/documents/x\n.epub',
    ])
      expect(deleteTargets(p, ROOTS, DS)).toBeNull();
    // una carpeta raíz demasiado arriba ("/" o "/mnt") no sirve
    expect(deleteTargets('/mnt/x.epub', ['/', '/mnt'], DS)).toBeNull();
  });

  it('lo de adentro de un .sdr sigue adentro', () => {
    expect(safeChild('/a/x.sdr', 'metadata.epub.lua')).toBe('/a/x.sdr/metadata.epub.lua');
    expect(safeChild('/a/x.sdr', 'sub/')).toBe('/a/x.sdr/sub');
    for (const n of ['..', '.', '', 'a/b', '../x']) expect(safeChild('/a/x.sdr', n)).toBeNull();
  });
});

describe('lápidas al sincronizar', () => {
  const sum = (md5: string | null, title: string, lastOpen: number | null): BookSummary => ({ md5, title, authors: null, pages: null, progress: 0.5, lastOpen, totalReadSec: 1, days: {} });
  const side = (md5: string | null, file: string | null): SidecarInfo => ({ md5, title: null, authors: null, progress: null, status: null, rating: null, note: null, highlights: [], file });
  const tomb = (o: Partial<Tombstone>): Tombstone => ({ path: null, md5: null, title: null, at: 1_000_000, pending: true, ...o });
  const kf = (path: string, size: number | null = 100): KindleFile => ({ path, name: path.slice(path.lastIndexOf('/') + 1), folder: 'documents', size });

  it('las estadísticas no vuelven a entrar (por md5, o por título sin md5); mientras está pendiente, tampoco el archivo', () => {
    const file = kf('/mnt/us/documents/a.epub');
    const other = kf('/mnt/us/documents/b.epub');
    const data = {
      summaries: [sum('m1', 'A', 10), sum(null, 'Sin md5', 10), sum('m2', 'B', 10)],
      sidecars: [side('m1', file.path), side('m2', other.path)],
      files: [file, other],
    };
    const out = withoutDeleted(data, [tomb({ md5: 'm1', path: file.path }), tomb({ title: 'Sin md5' })]);
    expect(out.summaries.map((s) => s.title)).toEqual(['B']);
    expect(out.sidecars.map((s) => s.md5)).toEqual(['m2']);
    expect(out.files).toEqual([other]);
  });

  it('ya borrado: un archivo nuevo en la misma ruta aparece normal (sin leer, y su sidecar si lo abre)', () => {
    const dune = kf('/mnt/us/documents/rem/Dune.epub');
    const data = { summaries: [], sidecars: [side('nuevo', dune.path)], files: [dune] };
    const out = withoutDeleted(data, [tomb({ md5: 'viejo', path: dune.path, pending: false })]);
    expect(out.files).toEqual([dune]);
    expect(out.sidecars).toHaveLength(1);
  });

  it('pendiente pero el archivo cambió de tamaño: es otro, no se esconde ni se borra', () => {
    const t = tomb({ path: '/mnt/us/documents/a.epub', size: 100 });
    const nuevo = kf('/mnt/us/documents/a.epub', 999);
    expect(withoutDeleted({ summaries: [], sidecars: [], files: [nuevo] }, [t]).files).toEqual([nuevo]);
    // un sin leer (sin md5 ni título) que ya no está pendiente no esconde nada: se olvida
    expect(reconcile([t], [], [], [nuevo])).toEqual([]);
    expect(reconcile([{ ...t, md5: 'm' }], [], [], [nuevo])).toEqual([{ ...t, md5: 'm', pending: false }]);
    expect(reconcile([t], [], [], [kf('/mnt/us/documents/a.epub', 100)])).toEqual([t]);
  });

  it('volver a mandar un archivo con ese nombre lo saca de pendientes (en cualquier carpeta, sin mayúsculas)', () => {
    const list = [tomb({ path: '/mnt/us/documents/rem/Dune.epub' }), tomb({ path: '/mnt/us/documents/x.epub', md5: 'm' }), tomb({ path: '/mnt/us/documents/X.EPUB', md5: 'n', pending: false })];
    expect(forgetName(list, 'dune.epub')).toEqual(list.slice(1));
    expect(forgetName(list, 'x.epub')[1]).toEqual({ ...list[1], pending: false });
  });

  it('si se volvió a abrir en el Kindle después de borrarlo, la lápida se va (y no se borra nada)', () => {
    const list = [tomb({ md5: 'm1', path: '/mnt/us/documents/a.epub', at: 5_000 }), tomb({ md5: 'm2', path: '/mnt/us/documents/b.epub', at: 5_000 })];
    // m1 abierto a los 6 s (después), m2 a los 4 s (antes)
    expect(reconcile(list, [sum('m1', 'A', 6), sum('m2', 'B', 4)], []).map((t) => t.md5)).toEqual(['m2']);
  });

  it('una pendiente sin ruta la toma del sidecar con su md5; si no aparece, ya no hay qué borrar', () => {
    const out = reconcile([tomb({ md5: 'm1' }), tomb({ md5: 'm9' })], [], [side('m1', '/mnt/us/documents/a.epub')]);
    expect(out).toEqual([tomb({ md5: 'm1', path: '/mnt/us/documents/a.epub' }), tomb({ md5: 'm9', pending: false })]);
  });

  it('una lápida nueva reemplaza la de la misma ruta', () => {
    const a = tomb({ path: '/x/a.epub', at: 1 });
    expect(addTombstone([a], { ...a, at: 2 })).toEqual([{ ...a, at: 2 }]);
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
  CREATE TABLE reading_days (book_id TEXT NOT NULL, date TEXT NOT NULL, seconds INTEGER NOT NULL, PRIMARY KEY (book_id, date));
  CREATE TABLE book_highlights (
    id TEXT PRIMARY KEY, book_id TEXT NOT NULL, text TEXT NOT NULL, note TEXT, chapter TEXT, page INTEGER, created_at TEXT,
    UNIQUE (book_id, text, page)
  );
`;

describe('borrar en el Kindle por SFTP', () => {
  beforeEach(() => {
    mockFs.online = true;
    mockKv.clear();
    saveConnection({ host: '192.168.0.23' });
  });
  const target = (p: string) => deleteTargets(p, ROOTS, DS)!;

  it('borra el archivo primero, después su .sdr (vaciándolo) y el espejo en docsettings; no toca los vecinos', async () => {
    tree([
      '/mnt/us/documents/rem/Klara.epub',
      ['/mnt/us/documents/rem/Klara.sdr/metadata.epub.lua', 50, meta('k1')],
      '/mnt/us/documents/rem/Klara.sdr/custom_metadata.lua',
      '/mnt/us/documents/rem/Otro.epub',
      '/mnt/us/documents/rem/Otro.sdr/metadata.epub.lua',
      `${DS}/mnt/us/documents/rem/Klara.sdr/metadata.epub.lua`,
    ]);
    await removeFromKindle(target('/mnt/us/documents/rem/Klara.epub'), { md5: 'k1', size: null });
    expect(mockOps[0]).toBe('rm /mnt/us/documents/rem/Klara.epub');
    expect(exists('/mnt/us/documents/rem/Klara.sdr')).toBe(false);
    expect(exists(`${DS}/mnt/us/documents/rem/Klara.sdr`)).toBe(false);
    expect(exists('/mnt/us/documents/rem/Otro.epub')).toBe(true);
    expect(exists('/mnt/us/documents/rem/Otro.sdr/metadata.epub.lua')).toBe(true);
    expect(exists('/mnt/us/documents/rem')).toBe(true);
  });

  it('no borra si es otro libro: otro md5 en su .sdr, otro tamaño, o sin forma de confirmarlo', async () => {
    tree(['/mnt/us/documents/a.epub', ['/mnt/us/documents/a.sdr/metadata.epub.lua', 50, meta('otro')], ['/mnt/us/documents/b.epub', 300]]);
    await expect(removeFromKindle(target('/mnt/us/documents/a.epub'), { md5: 'm1', size: null })).rejects.toThrow('otro archivo');
    await expect(removeFromKindle(target('/mnt/us/documents/b.epub'), { md5: null, size: 100 })).rejects.toThrow('otro archivo');
    // un libro con md5 pero sin .sdr legible, o sin md5 ni tamaño
    await expect(removeFromKindle(target('/mnt/us/documents/b.epub'), { md5: 'm1', size: null })).rejects.toThrow('otro archivo');
    await expect(removeFromKindle(target('/mnt/us/documents/b.epub'), { md5: null, size: null })).rejects.toThrow('otro archivo');
    expect(mockOps).toEqual([]);
    expect(exists('/mnt/us/documents/a.epub') && exists('/mnt/us/documents/b.epub')).toBe(true);
  });

  it('un .sdr compartido con otro formato del mismo libro queda, aunque difieran las mayúsculas (FAT)', async () => {
    tree([['/mnt/us/documents/Dune.epub', 100], '/mnt/us/documents/dune.pdf', '/mnt/us/documents/Dune.sdr/metadata.pdf.lua']);
    await removeFromKindle(target('/mnt/us/documents/Dune.epub'), { md5: null, size: 100 });
    expect(mockOps).toEqual(['rm /mnt/us/documents/Dune.epub']);
    expect(exists('/mnt/us/documents/Dune.sdr/metadata.pdf.lua')).toBe(true);
  });

  it('el .sdr con otras mayúsculas que el libro también se borra', async () => {
    tree([['/mnt/us/documents/Dune.epub', 100], '/mnt/us/documents/DUNE.sdr/metadata.epub.lua']);
    await removeFromKindle(target('/mnt/us/documents/Dune.epub'), { md5: null, size: 100 });
    expect(exists('/mnt/us/documents/DUNE.sdr')).toBe(false);
  });

  it('si borrar el archivo falla, el .sdr no se toca (nunca queda un libro sin su progreso)', async () => {
    tree(['/mnt/us/documents/a.epub', '/mnt/us/documents/a.sdr/metadata.epub.lua']);
    mockFs.failRm.add('/mnt/us/documents/a.epub');
    await expect(removeFromKindle(target('/mnt/us/documents/a.epub'), { md5: null, size: 100 })).rejects.toThrow();
    expect(exists('/mnt/us/documents/a.sdr/metadata.epub.lua')).toBe(true);
  });

  const summary = { md5: 'm1', title: 'A', authors: null, pages: null, progress: 0.4, lastOpen: 1, totalReadSec: 9, days: { '2026-11-01': 9 } };
  const sidecar = { md5: 'm1', title: 'A', authors: null, progress: 0.4, status: 'reading' as const, rating: null, note: null, highlights: [], file: '/mnt/us/documents/a.epub' };

  it('con Kindle: se va de rem y del Kindle en el momento', async () => {
    await openFake(SCHEMA);
    tree(['/mnt/us/documents/a.epub', ['/mnt/us/documents/a.sdr/metadata.epub.lua', 50, meta('m1')]]);
    books.importFromKindle([summary], [sidecar]);
    expect(await removeBook(books.list()[0].id)).toEqual({ kind: 'deleted' });
    expect(books.list()).toEqual([]);
    expect(all('SELECT * FROM reading_days')).toEqual([]);
    expect(exists('/mnt/us/documents/a.epub') || exists('/mnt/us/documents/a.sdr')).toBe(false);
    expect(pendingDeletes()).toBe(0);
  });

  it('si en esa ruta ahora hay otro libro (reemplazado por USB), no lo borra', async () => {
    await openFake(SCHEMA);
    tree(['/mnt/us/documents/a.epub', ['/mnt/us/documents/a.sdr/metadata.epub.lua', 50, meta('otro')]]);
    books.importFromKindle([summary], [sidecar]);
    expect(await removeBook(books.list()[0].id)).toEqual({ kind: 'changed' });
    expect(exists('/mnt/us/documents/a.epub')).toBe(true);
    expect(pendingDeletes()).toBe(0);
  });

  it('sin Kindle: queda pendiente, la sincronización lo borra y no lo vuelve a traer', async () => {
    await openFake(SCHEMA);
    tree(['/mnt/us/documents/a.epub', ['/mnt/us/documents/a.sdr/metadata.epub.lua', 50, meta('m1')], '/mnt/us/documents/b.epub']);
    books.importFromKindle([summary], [sidecar]);
    mockFs.online = false;
    expect(await removeBook(books.list()[0].id)).toEqual({ kind: 'pending' });
    expect(books.list()).toEqual([]);
    expect(pendingDeletes()).toBe(1);
    expect(exists('/mnt/us/documents/a.epub')).toBe(true);

    // se conecta: la sincronización trae el libro de nuevo (las estadísticas de KOReader lo siguen nombrando)
    mockFs.online = true;
    const files = [
      { path: '/mnt/us/documents/a.epub', name: 'a.epub', folder: 'documents', size: 100 },
      { path: '/mnt/us/documents/b.epub', name: 'b.epub', folder: 'documents', size: 100 },
    ];
    const { data, deleted } = await applyDeletes({ summaries: [summary], sidecars: [sidecar], files, openedSdrs: [], truncated: false });
    expect(deleted).toBe(1);
    expect(exists('/mnt/us/documents/a.epub') || exists('/mnt/us/documents/a.sdr')).toBe(false);
    expect(data.summaries).toEqual([]);
    expect(data.sidecars).toEqual([]);
    expect(data.files.map((f) => f.name)).toEqual(['b.epub']);
    expect(pendingDeletes()).toBe(0);
    // y en la próxima, igual no vuelve (la lápida queda, ya no pendiente)
    const again = await applyDeletes({ summaries: [summary], sidecars: [], files: [], openedSdrs: [], truncated: false });
    expect(again).toEqual({ data: expect.objectContaining({ summaries: [] }), deleted: 0 });
    expect(getTombstones()).toHaveLength(1);
  });

  it('sin Kindle, borrar un sin leer y volver a mandarlo: la sincronización no borra la copia nueva', async () => {
    await openFake(SCHEMA);
    tree(['/mnt/us/documents/rem/Dune.epub']);
    mockKv.set('kindle_files', JSON.stringify({ at: 1, total: 1, truncated: false, unread: [{ path: '/mnt/us/documents/rem/Dune.epub', name: 'Dune.epub', folder: 'documents/rem', size: 100 }] }));
    mockFs.online = false;
    expect(await removeUnread('/mnt/us/documents/rem/Dune.epub')).toEqual({ kind: 'pending' });
    forgetDeletedName('Dune.epub');
    mockFs.online = true;
    const files = [{ path: '/mnt/us/documents/rem/Dune.epub', name: 'Dune.epub', folder: 'documents/rem', size: 100 }];
    const { data, deleted } = await applyDeletes({ summaries: [], sidecars: [], files, openedSdrs: [], truncated: false });
    expect(deleted).toBe(0);
    expect(exists('/mnt/us/documents/rem/Dune.epub')).toBe(true);
    expect(data.files).toEqual(files);
    expect(getTombstones()).toEqual([]);
  });

  it('sin leer: sale de la lista y se borra del Kindle (y la lápida se olvida); fuera de las carpetas con libros, no se toca nada', async () => {
    await openFake(SCHEMA);
    tree(['/mnt/us/documents/rem/nuevo.epub', '/mnt/us/otra/x.epub']);
    mockKv.set('kindle_files', JSON.stringify({ at: 1, total: 2, truncated: false, unread: [
      { path: '/mnt/us/documents/rem/nuevo.epub', name: 'nuevo.epub', folder: 'documents/rem', size: 100 },
      { path: '/mnt/us/otra/x.epub', name: 'x.epub', folder: 'otra', size: 100 },
    ] }));
    expect(await removeUnread('/mnt/us/documents/rem/nuevo.epub')).toEqual({ kind: 'deleted' });
    expect(exists('/mnt/us/documents/rem/nuevo.epub')).toBe(false);
    expect(await removeUnread('/mnt/us/otra/x.epub')).toEqual({ kind: 'local' });
    expect(exists('/mnt/us/otra/x.epub')).toBe(true);
    expect(kindleFiles.unread()).toEqual([]);
    expect(getTombstones()).toEqual([]);
  });

  it('si ya no estaba en el Kindle, cuenta como borrado', async () => {
    await openFake(SCHEMA);
    tree(['/mnt/us/documents/otro.epub']);
    expect(await removeUnread('/mnt/us/documents/rem/ya-no.epub')).toEqual({ kind: 'deleted' });
    expect(pendingDeletes()).toBe(0);
  });
});
