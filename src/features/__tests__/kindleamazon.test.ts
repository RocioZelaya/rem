import { all, openFake } from './sqlFake';
import { books, fileNames } from '@/db/kindle';
import { amazonEntries, amazonRead, creditsAuthor, readStateMarks, type AmazonEntry } from '../kindle/amazon';
import type { BookSummary, SidecarInfo } from '../kindle/koreader';
import { extOf, kindleName } from '../kindle/names';
import { isBookFile, titleFromFile, unreadFiles, type KindleFile } from '../kindle/scan';
import { amazonWithoutDeleted } from '../kindle/sync';

jest.mock('@/db', () => jest.requireActual('./sqlFake'));
// sync.ts trae device.ts (SSH): acá solo se prueba el filtro puro
jest.mock('../kindle/device', () => ({}));
jest.mock('../kindle/edits', () => ({}));
jest.mock('../kindle/remove', () => ({}));

/* ---------- KIN-02: lo leído en el lector de Amazon ---------- */

const credits = (name: string) => JSON.stringify([{ name: { display: name, collation: 'x', pronunciation: '' }, kind: 'Author' }]);

/** Un renglón de cc.db › Entries como lo devuelve `SELECT *` (con columnas que no se usan) */
const entry = (o: Record<string, unknown>) => ({
  p_uuid: Math.random().toString(36),
  p_type: 'Entry:Item',
  p_cdeType: 'PDOC',
  p_isArchived: 0,
  p_readState: 0,
  p_percentFinished: null,
  p_lastAccess: 1_700_000_000,
  p_isVisibleInHome: 1,
  ...o,
});

describe('cc.db del lector de Amazon', () => {
  it('lee ruta, título, autor (j_credits), porcentaje 0–100 y último acceso en segundos', () => {
    const [e] = amazonEntries([
      entry({ p_location: '/mnt/us/documents/Klara_B00ABCDEFG.azw3', p_titles_0_nominal: 'Klara and the Sun', j_credits: credits('Kazuo Ishiguro'), p_percentFinished: 45.5, p_cdeKey: 'B00ABCDEFG' }),
    ]);
    expect(e).toEqual({
      path: '/mnt/us/documents/Klara_B00ABCDEFG.azw3',
      title: 'Klara and the Sun',
      author: 'Kazuo Ishiguro',
      progress: 0.455,
      finished: false,
      lastOpen: 1_700_000_000,
      cdeKey: 'B00ABCDEFG',
    });
  });

  it('terminado: 100 % (también un 99,6 redondeado), p_readState = 2 o "marcar como leído" de fmcache', () => {
    const list = amazonEntries(
      [
        entry({ p_location: '/mnt/us/documents/a.azw3', p_percentFinished: 100 }),
        entry({ p_location: '/mnt/us/documents/b.azw3', p_percentFinished: 99.6 }),
        entry({ p_location: '/mnt/us/documents/c.azw3', p_percentFinished: 12, p_readState: 2 }),
        entry({ p_location: '/mnt/us/documents/d.mobi', p_percentFinished: 30, p_cdeKey: 'D' }),
        entry({ p_location: '/mnt/us/documents/e.mobi', p_percentFinished: 100, p_cdeKey: 'E' }),
        entry({ p_location: '/mnt/us/documents/f.mobi', p_percentFinished: 50, p_readState: 1 }),
      ],
      new Map([
        ['D', true],
        ['E', false],
      ]),
    );
    expect(list.map((e) => [e.path.slice(-6), e.finished])).toEqual([
      ['a.azw3', true],
      ['b.azw3', true],
      ['c.azw3', true],
      ['d.mobi', true],
      // "marcar como no leído" manda sobre el 100 %
      ['e.mobi', false],
      ['f.mobi', false],
    ]);
  });

  it('solo libros en el Kindle: sin colecciones, series, archivados (nube), diccionarios ni repetidos', () => {
    const list = amazonEntries([
      entry({ p_type: 'Collection', p_location: null }),
      entry({ p_type: 'Entry:Item:Series', p_location: '/mnt/us/documents/serie' }),
      entry({ p_location: null, p_isArchived: 1 }),
      entry({ p_location: '/mnt/us/documents/nube.azw', p_isArchived: 1 }),
      entry({ p_location: '/mnt/us/documents/dictionaries/rae.azw' }),
      entry({ p_location: 'http://algo' }),
      entry({ p_location: '/mnt/us/documents/si.azw3' }),
      entry({ p_location: '/mnt/us/documents/si.azw3' }),
    ]);
    expect(list.map((e) => e.path)).toEqual(['/mnt/us/documents/si.azw3']);
  });

  it('columnas que faltan (otro firmware) o raras: no rompe', () => {
    const [e] = amazonEntries([{ p_location: '/mnt/us/documents/x.pdf', p_percentFinished: '100', p_lastAccess: 1_700_000_000_000 }]);
    expect(e).toMatchObject({ title: null, author: null, progress: 1, finished: true, lastOpen: 1_700_000_000 });
    expect(creditsAuthor('no es json')).toBeNull();
    expect(creditsAuthor('[]')).toBeNull();
    expect(creditsAuthor(JSON.stringify([{ name: 'Solo Texto' }]))).toBe('Solo Texto');
    // sin j_credits, el autor de ordenar ("Apellido, Nombre")
    expect(amazonEntries([{ p_location: '/mnt/us/documents/y.pdf', p_credits_0_name_collation: 'Becker, Ernest' }])[0].author).toBe('Becker, Ernest');
  });

  it('para la biblioteca: terminados o empezados de verdad (abrir la tapa no cuenta)', () => {
    const list = amazonEntries([
      entry({ p_location: '/mnt/us/documents/nuevo.azw3', p_percentFinished: null }),
      entry({ p_location: '/mnt/us/documents/tapa.azw3', p_percentFinished: 1 }),
      entry({ p_location: '/mnt/us/documents/empezado.azw3', p_percentFinished: 20 }),
      entry({ p_location: '/mnt/us/documents/leido.azw3', p_percentFinished: 0, p_readState: 2 }),
    ]);
    expect(amazonRead(list).map((e) => e.path.split('/').pop())).toEqual(['empezado.azw3', 'leido.azw3']);
  });
});

describe('fmcache.db: "marcar como leído"', () => {
  it('toma el último estado por libro, busque en la columna que busque', () => {
    const ev = (asin: string, state: string) =>
      JSON.stringify({ schema_name: 'mar_content_readstate_update_success', previous_read_state: 'UNKNOWN', read_state: state, read_state_origin: 'MANUAL', updated_asin: asin });
    const marks = readStateMarks([
      { id: 1, schema_name: 'mar_content_readstate_update_success', payload: ev('A', 'READ') },
      { id: 2, data: `prefijo ${ev('B', 'READ')} sufijo` },
      { id: 3, payload: ev('A', 'UNREAD') },
      { id: 4, payload: '{"read_state": roto' },
      { id: 5, payload: JSON.stringify({ reading_sessions: 1, asin: 'C' }) },
      { id: 6, blob: 42 },
    ]);
    expect([...marks]).toEqual([
      ['A', false],
      ['B', true],
    ]);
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

const amz = (o: Partial<AmazonEntry> & { path: string }): AmazonEntry => ({ title: null, author: null, progress: 1, finished: true, lastOpen: 100, cdeKey: null, ...o });
const summary = (o: Partial<BookSummary>): BookSummary => ({ md5: 'm1', title: 'x', authors: null, pages: 100, progress: 0.3, lastOpen: 50, totalReadSec: 600, days: {}, ...o });
const side = (o: Partial<SidecarInfo>): SidecarInfo => ({ md5: 'm1', title: null, authors: null, progress: null, status: null, rating: null, note: null, highlights: [], file: null, ...o });
type Row = { id: string; title: string; status: string; progress: number; md5: string | null; file_path: string | null; status_locked: number; last_open: number | null };
const rows = () => all<Row>('SELECT * FROM books ORDER BY title');

describe('importar lo de Amazon a la biblioteca', () => {
  beforeEach(() => openFake(SCHEMA));

  it('un terminado en Amazon entra como terminado, con su porcentaje; la próxima vez no se duplica', () => {
    const list = [amz({ path: '/mnt/us/documents/Klara_B00ABCDEFG.azw3', title: 'Klara and the Sun', author: 'Kazuo Ishiguro', progress: 0.998 })];
    expect(books.importAmazon(list)).toEqual({ added: 1, completed: 1 });
    expect(books.importAmazon(list)).toEqual({ added: 0, completed: 0 });
    expect(rows()).toEqual([expect.objectContaining({ title: 'Klara and the Sun', status: 'complete', progress: 0.998, md5: null, file_path: '/mnt/us/documents/Klara_B00ABCDEFG.azw3' })]);
  });

  it('un empezado entra como leyendo; si después se termina en Amazon, pasa a terminado', () => {
    books.importAmazon([amz({ path: '/mnt/us/documents/a.azw3', title: 'A', progress: 0.4, finished: false })]);
    expect(rows()[0]).toMatchObject({ status: 'reading', progress: 0.4 });
    books.importAmazon([amz({ path: '/mnt/us/documents/a.azw3', title: 'A', progress: 1, finished: true, lastOpen: 200 })]);
    expect(rows()[0]).toMatchObject({ status: 'complete', progress: 1 });
  });

  it('no duplica lo que vino de KOReader (misma ruta o mismo título) y lo marca terminado', () => {
    books.importFromKindle([summary({ md5: 'm1', title: 'Klara and the Sun', lastOpen: 50 })], [side({ md5: 'm1', file: '/mnt/us/koreader/Books/klara.epub' })]);
    books.importFromKindle([summary({ md5: 'm2', title: 'Otro', lastOpen: 50 })], [side({ md5: 'm2', file: '/mnt/us/documents/otro.azw3' })]);
    books.importAmazon([
      amz({ path: '/mnt/us/documents/Klara_and_the_Sun_B00ABCDEFG.azw3', title: 'Klara and the Sun' }),
      amz({ path: '/mnt/us/documents/otro.azw3', title: 'Título distinto en Amazon' }),
    ]);
    expect(rows()).toEqual([
      expect.objectContaining({ title: 'Klara and the Sun', status: 'complete', md5: 'm1' }),
      expect.objectContaining({ title: 'Otro', status: 'complete', md5: 'm2' }),
    ]);
  });

  it('cruce por el nombre del archivo cuando Amazon no trae título', () => {
    books.importFromKindle([summary({ md5: 'm1', title: 'Ficciones' })], []);
    books.importAmazon([amz({ path: '/mnt/us/documents/Ficciones_B0ABCDEFGH.azw', title: null })]);
    expect(rows()).toHaveLength(1);
    expect(rows()[0].status).toBe('complete');
  });

  it('nunca pisa un estado elegido a mano, un abandonado, ni lo que KOReader abrió después (relectura)', () => {
    books.importFromKindle(
      [summary({ md5: 'a', title: 'A', lastOpen: 50 }), summary({ md5: 'b', title: 'B', lastOpen: 50 }), summary({ md5: 'c', title: 'C', lastOpen: 500 })],
      [side({ md5: 'b', status: 'abandoned' })],
    );
    books.setStatus(rows()[0].id, 'reading');
    books.importAmazon([amz({ path: '/x/a.azw', title: 'A' }), amz({ path: '/x/b.azw', title: 'B' }), amz({ path: '/x/c.azw', title: 'C', lastOpen: 100 })]);
    expect(rows().map((r) => [r.title, r.status])).toEqual([
      ['A', 'reading'],
      ['B', 'abandoned'],
      ['C', 'reading'],
    ]);
  });

  it('si después se abre en KOReader (con md5), toma la misma fila: no se duplica', () => {
    books.importAmazon([amz({ path: '/mnt/us/documents/a.azw3', title: 'Libro A', lastOpen: 100 })]);
    books.importFromKindle([summary({ md5: 'mA', title: 'Libro A', lastOpen: 900, progress: 0.1 })], [side({ md5: 'mA', file: '/mnt/us/documents/a.azw3' })]);
    expect(rows()).toEqual([expect.objectContaining({ title: 'Libro A', md5: 'mA', status: 'reading' })]);
    // y como KOReader lo abrió después, Amazon no lo vuelve a marcar terminado
    books.importAmazon([amz({ path: '/mnt/us/documents/a.azw3', title: 'Libro A', lastOpen: 100 })]);
    expect(rows()[0].status).toBe('reading');
  });

  it('lo editado de un sin leer pasa a su ficha cuando entra desde Amazon', () => {
    fileNames.set('/mnt/us/documents/a.azw3', 'Mi título', 'Yo');
    books.importAmazon([amz({ path: '/mnt/us/documents/a.azw3', title: 'A' })]);
    expect(all<{ title_custom: string }>('SELECT title_custom FROM books')[0].title_custom).toBe('Mi título');
    expect(fileNames.all()).toEqual([]);
  });

  it('lo borrado desde rem no vuelve desde Amazon (por ruta, o por título si no tenía md5)', () => {
    const list = [amz({ path: '/a.azw', title: 'A' }), amz({ path: '/b.azw', title: 'B' }), amz({ path: '/c.azw', title: 'C' })];
    const kept = amazonWithoutDeleted(list, [
      { path: '/a.azw', md5: null, title: null, at: 1, pending: false },
      { path: null, md5: null, title: 'B', at: 1, pending: false },
      { path: null, md5: 'x', title: 'C', at: 1, pending: false },
    ]);
    expect(kept.map((e) => e.path)).toEqual(['/c.azw']);
  });
});

describe('libros con sidecar de KOReader pero sin estadísticas', () => {
  beforeEach(() => openFake(SCHEMA));

  it('entran a la biblioteca con lo que dice su sidecar (antes desaparecían)', () => {
    const r = books.importFromKindle(
      [summary({ md5: 'm1', title: 'Con stats' })],
      [
        side({ md5: 'm1', file: '/mnt/us/documents/con.epub' }),
        side({ md5: 'm2', title: 'Solo sidecar', progress: 1, status: 'complete', note: 'genial', file: '/mnt/us/documents/solo.epub', highlights: [{ text: 'cita', note: null, chapter: null, page: 3, createdAt: null }] }),
        side({ md5: 'm3', title: null, progress: 0.2, file: '/mnt/us/koreader/Books/El_nombre_del_viento.epub' }),
        // sin md5 ni ruta no se puede reconocer: no entra
        side({ md5: null, title: 'Fantasma', file: null }),
      ],
    );
    expect(r).toEqual({ added: 3, updated: 0 });
    expect(rows().map((b) => [b.title, b.status, b.progress])).toEqual([
      ['Con stats', 'reading', 0.3],
      ['El nombre del viento', 'reading', 0.2],
      ['Solo sidecar', 'complete', 1],
    ]);
    expect(all('SELECT text FROM book_highlights')).toEqual([{ text: 'cita' }]);
    // la segunda vez no se duplica
    books.importFromKindle([], [side({ md5: 'm2', title: 'Solo sidecar', progress: 1, status: 'complete', file: '/mnt/us/documents/solo.epub' })]);
    expect(rows()).toHaveLength(3);
  });
});

describe('sin leer y extensiones (KIN-02)', () => {
  const f = (path: string): KindleFile => ({ path, name: path.split('/').pop()!, folder: 'documents', size: 1 });

  it('un libro que ya está en la biblioteca por su ruta (leído en Amazon) no es "sin leer"', () => {
    const files = [f('/mnt/us/documents/Klara_B00ABCDEFG.azw3'), f('/mnt/us/documents/nuevo.epub')];
    expect(unreadFiles(files, new Set(), [], '/mnt/us/koreader/docsettings', new Set(['/mnt/us/documents/Klara_B00ABCDEFG.azw3'])).map((x) => x.name)).toEqual(['nuevo.epub']);
  });

  it('cuenta los formatos del lector de Amazon: azw4, prc, kfx-zip, pobi', () => {
    for (const n of ['a.azw4', 'b.prc', 'c.kfx-zip', 'd.pobi', 'e.KFX-ZIP']) expect(isBookFile(n)).toBe(true);
    expect(extOf('c.kfx-zip')).toBe('kfx-zip');
    expect(titleFromFile('Dune_B00ABCDEFG.kfx-zip')).toBe('Dune');
    expect(kindleName('dune_frank_herbert.kfx-zip', { title: 'Dune', author: 'Frank Herbert' })).toBe('Dune - Frank Herbert.kfx-zip');
  });
});
