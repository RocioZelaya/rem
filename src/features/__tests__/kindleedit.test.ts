import initSqlJs from 'sql.js';
import { all, openFake } from './sqlFake';
import { books, fileNames } from '@/db/kindle';
import { customMetadata, parseLuaTable, readSidecar, toLua, type BookSummary, type LuaTable, type SidecarInfo } from '../kindle/koreader';
import { exactName, kindleName, planRenames, shownBook } from '../kindle/names';

jest.mock('@/db', () => jest.requireActual('./sqlFake'));

/* ---------- KIN-07: editar título y autor y mandarlos al Kindle ---------- */

describe('serializador Lua (custom_metadata.lua)', () => {
  it('ida y vuelta con parseLuaTable: comillas, saltos, barras, acentos, \\r y \\0', () => {
    const data: LuaTable = {
      title: 'El "verano" en que\nme enamoré',
      authors: 'Jenny Han\nOtra Persona',
      raro: 'barra \\ al final \\',
      ret: 'a\rb',
      nul: 'x\0y',
      emoji: 'ñandú · ¿qué? 📚',
      num: 3.5,
      neg: -2,
      yes: true,
      no: false,
      list: { '1': 'uno', '2': 'dos', '10': 'diez' },
      nested: { deep: { 'clave con espacio': 'ok' } },
      empty: {},
    };
    expect(parseLuaTable(`return ${toLua(data)}`)).toEqual(data);
  });

  it('escribe como el dump de KOReader: claves ordenadas, 4 espacios, coma al final y el salto como barra + salto', () => {
    expect(toLua({ b: 'x\ny', a: 1, '2': true, '1': 'p' })).toBe(
      ['{', '    [1] = "p",', '    [2] = true,', '    ["a"] = 1,', '    ["b"] = "x\\', 'y",', '}'].join('\n'),
    );
    expect(toLua({})).toBe('{}');
  });

  it('custom_metadata.lua: comentario con la ruta, return, custom_props y doc_props originales', () => {
    const src = customMetadata('/mnt/us/documents/x.sdr/custom_metadata.lua', { title: 'Klara y el sol', author: 'Kazuo Ishiguro' }, {
      docProps: { title: 'klara_y_el_sol', authors: 'Ishiguro, Kazuo', language: 'es', pages: 300 },
    });
    expect(src.startsWith('-- /mnt/us/documents/x.sdr/custom_metadata.lua\nreturn {\n')).toBe(true);
    expect(parseLuaTable(src)).toEqual({
      custom_props: { title: 'Klara y el sol', authors: 'Kazuo Ishiguro' },
      doc_props: { title: 'klara_y_el_sol', authors: 'Ishiguro, Kazuo', language: 'es', pages: 300 },
    });
  });

  it('si ya había uno, conserva sus otros campos y sus doc_props; sin autor, saca el autor editado', () => {
    const existing = parseLuaTable(
      customMetadata('/x', { title: 'Viejo', author: 'Alguien' }, { docProps: { title: 'original', authors: 'Orig' } }),
    );
    (existing.custom_props as LuaTable).series = 'Saga';
    const again = parseLuaTable(customMetadata('/x', { title: 'Nuevo', author: null }, { existing, docProps: { title: 'otro' } }));
    expect(again).toEqual({ custom_props: { title: 'Nuevo', series: 'Saga' }, doc_props: { title: 'original', authors: 'Orig' } });
  });

  it('readSidecar toma la ruta que guardó KOReader (doc_path)', () => {
    expect(readSidecar('return { ["doc_path"] = "/mnt/us/documents/a.epub" }').file).toBe('/mnt/us/documents/a.epub');
  });
});

describe('nombre editado en el Kindle', () => {
  it('va tal cual: no da vuelta el autor ni limpia, solo saca caracteres prohibidos', () => {
    expect(exactName('Mi libro: segunda parte', 'Becker, Ernest', 'EPUB')).toBe('Mi libro - segunda parte - Becker, Ernest.epub');
    expect(exactName('Solo título', null, 'pdf')).toBe('Solo título.pdf');
    expect(exactName('  ', 'x', 'epub')).toBeNull();
    expect(kindleName('abc.epub', { title: 'Fourth Wing (z-lib.org)', author: 'Yarros', exact: true })).toBe('Fourth Wing (z-lib.org) - Yarros.epub');
  });

  const DS = '/mnt/us/koreader/docsettings';
  const f = (path: string) => ({ path, name: path.slice(path.lastIndexOf('/') + 1) });

  it('plan de un solo libro: mueve su .sdr y su espejo en docsettings, y no toca los demás', () => {
    const files = [f('/mnt/us/documents/abc.epub'), f('/mnt/us/documents/otro_libro_feo.epub')];
    const plan = planRenames(
      files,
      ['/mnt/us/documents/abc.sdr', `${DS}/mnt/us/documents/abc.sdr`],
      DS,
      (p) => (p === files[0].path ? { title: 'Klara', author: 'Ishiguro', exact: true } : undefined),
      files[0].path,
    );
    expect(plan.skipped).toEqual([]);
    expect(plan.ops).toHaveLength(1);
    expect(plan.ops[0].moves).toEqual([
      { from: '/mnt/us/documents/abc.sdr', to: '/mnt/us/documents/Klara - Ishiguro.sdr' },
      { from: `${DS}/mnt/us/documents/abc.sdr`, to: `${DS}/mnt/us/documents/Klara - Ishiguro.sdr` },
      { from: '/mnt/us/documents/abc.epub', to: '/mnt/us/documents/Klara - Ishiguro.epub' },
    ]);
  });

  it('si choca con otro archivo (sin distinguir mayúsculas) se saltea; si el nombre ya es ese, no hay nada que mover', () => {
    const files = [f('/mnt/us/documents/abc.epub'), f('/mnt/us/documents/klara - ishiguro.epub')];
    const meta = () => ({ title: 'Klara', author: 'Ishiguro', exact: true });
    const plan = planRenames(files, [], DS, meta, files[0].path);
    expect(plan.ops).toEqual([]);
    expect(plan.skipped).toHaveLength(1);
    expect(planRenames([f('/mnt/us/documents/Klara - Ishiguro.epub')], [], DS, meta, '/mnt/us/documents/Klara - Ishiguro.epub')).toEqual({ ops: [], skipped: [] });
  });

  it('el .sdr compartido con otro formato no se mueve', () => {
    const files = [f('/mnt/us/documents/Dune.epub'), f('/mnt/us/documents/Dune.pdf')];
    const plan = planRenames(files, ['/mnt/us/documents/Dune.sdr'], DS, () => ({ title: 'Duna', author: null, exact: true }), files[0].path);
    expect(plan.ops).toEqual([]);
    expect(plan.skipped).toHaveLength(1);
  });

  it('lo editado se muestra tal cual; sin editar, prolijo', () => {
    expect(shownBook({ title: 'El_verano', authors: 'Han, Jenny', title_custom: 'el verano', author_custom: 'Han, Jenny' })).toEqual({ title: 'el verano', author: 'Han, Jenny' });
    expect(shownBook({ title: 'El_verano_en_que', authors: 'Han, Jenny', title_custom: null, author_custom: null })).toEqual({ title: 'El verano en que', author: 'Jenny Han' });
    expect(shownBook({ title: 'x', authors: 'y', title_custom: 'z', author_custom: null })).toEqual({ title: 'z', author: null });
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

describe('la sincronización no pisa lo editado', () => {
  beforeEach(() => openFake(SCHEMA));

  const summary: BookSummary = { md5: 'm1', title: 'klara_y_el_sol', authors: 'Ishiguro, Kazuo', pages: 300, progress: 0.4, lastOpen: 1, totalReadSec: 600, days: {} };
  const side: SidecarInfo = { md5: 'm1', title: 'klara', authors: null, progress: 0.5, status: 'reading', rating: null, note: null, highlights: [], file: '/mnt/us/documents/abc.epub' };
  const rows = () => all<Record<string, unknown>>('SELECT * FROM books');

  it('guarda la ruta del libro, conserva título/autor editados y no duplica', () => {
    books.importFromKindle([summary], [side]);
    const id = rows()[0].id as string;
    expect(rows()[0].file_path).toBe('/mnt/us/documents/abc.epub');
    books.setName(id, 'Klara y el sol', 'Kazuo Ishiguro');
    expect(books.pendingNames().map((b) => b.id)).toEqual([id]);
    // KOReader ahora muestra el título editado y el libro se renombró
    books.importFromKindle([{ ...summary, title: 'Klara y el sol', progress: 0.6 }], [{ ...side, file: '/mnt/us/documents/Klara y el sol - Kazuo Ishiguro.epub' }]);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ title_custom: 'Klara y el sol', author_custom: 'Kazuo Ishiguro', file_path: '/mnt/us/documents/Klara y el sol - Kazuo Ishiguro.epub', name_pending: 1 });
    books.nameSent(id, '/mnt/us/documents/Klara y el sol - Kazuo Ishiguro.epub');
    expect(books.pendingNames()).toEqual([]);
    // un sync sin sidecar no borra la ruta
    books.importFromKindle([summary], []);
    expect(rows()[0]).toMatchObject({ title_custom: 'Klara y el sol', file_path: '/mnt/us/documents/Klara y el sol - Kazuo Ishiguro.epub' });
  });

  it('sin md5 lo reconoce por el título del Kindle o por el editado', () => {
    const noMd5 = { ...summary, md5: null };
    books.importFromKindle([noMd5], []);
    books.setName(rows()[0].id as string, 'Klara y el sol', null);
    books.importFromKindle([noMd5], []);
    // KOReader pasa a mostrar el título editado: sigue siendo el mismo libro
    books.importFromKindle([{ ...noMd5, title: 'Klara y el sol' }], []);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ title_custom: 'Klara y el sol' });
  });

  it('lo editado de un sin leer pasa a su ficha cuando se abre', () => {
    fileNames.set('/mnt/us/documents/abc.epub', 'Klara y el sol', 'Ishiguro');
    fileNames.sent('/mnt/us/documents/abc.epub', '/mnt/us/documents/abc.epub');
    books.importFromKindle([summary], [side]);
    expect(rows()[0]).toMatchObject({ title_custom: 'Klara y el sol', author_custom: 'Ishiguro', name_pending: 0 });
    expect(fileNames.all()).toEqual([]);
  });

  it('un sin leer renombrado sigue con lo editado en la ruta nueva', () => {
    fileNames.set('/a/x.epub', 'X', null);
    expect(fileNames.pending()).toHaveLength(1);
    fileNames.sent('/a/x.epub', '/a/X.epub');
    expect(fileNames.get('/a/X.epub')).toMatchObject({ title: 'X', pending: 0 });
    expect(fileNames.get('/a/x.epub')).toBeNull();
  });
});

describe('migración 12', () => {
  it('agrega título/autor editados, ruta y pendiente a books (sin tocar lo que había) y crea kindle_file_names', async () => {
    const { MIGRATIONS } = jest.requireActual<typeof import('@/db')>('@/db');
    expect(MIGRATIONS.length).toBeGreaterThanOrEqual(12);
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    MIGRATIONS.slice(0, 11).forEach((m) => db.exec(m));
    db.exec(`INSERT INTO books (id, title, authors, md5, review_text) VALUES ('b1', 'Klara', 'Ishiguro', 'm1', 'linda')`);
    db.exec(MIGRATIONS[11]);
    const [r] = db.exec('SELECT * FROM books');
    const book = Object.fromEntries(r.columns.map((c, i) => [c, r.values[0][i]]));
    expect(book).toMatchObject({ id: 'b1', title: 'Klara', review_text: 'linda', title_custom: null, author_custom: null, file_path: null, name_pending: 0 });
    db.exec(`INSERT INTO kindle_file_names (path, title, updated_at) VALUES ('/a.epub', 'A', 1)`);
    expect(db.exec('SELECT pending FROM kindle_file_names')[0].values[0][0]).toBe(1);
  });
});
