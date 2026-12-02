import {
  applyFilters,
  categoriesOf,
  categoryOf,
  crumbsOf,
  DEFAULT_FILTERS,
  entryOfBook,
  entryOfFile,
  filtersActive,
  fold,
  folderLabel,
  foldersOf,
  folderUp,
  folderView,
  inFolder,
  initialOf,
  readFilters,
  storedFilters,
  type FilterEntry,
  type KindleFilters,
} from '../kindle/filters';

/* ---------- KIN-09: buscar, ubicación y orden en lecturas ---------- */

const book = (id: string, o: Partial<Parameters<typeof entryOfBook>[0]> = {}) => ({
  id,
  title: id,
  authors: null as string | null,
  title_custom: null as string | null,
  author_custom: null as string | null,
  file_path: null as string | null,
  review_rating: null as number | null,
  review_text: null as string | null,
  status: 'complete',
  progress: 0,
  last_open: null as number | null,
  ...o,
});

const LIB = [
  book('Rayuela', { authors: 'Cortázar, Julio', file_path: '/mnt/us/koreader/Books/novelas/Rayuela.epub', review_rating: 4, progress: 0.3, last_open: 30 }),
  book('Klara_y_el_sol', { authors: 'Ishiguro, Kazuo', file_path: '/mnt/us/documents/rem/Klara.epub', review_rating: 5, progress: 0.9, last_open: 20 }),
  book('el aleph', { authors: 'Jorge Luis Borges', file_path: '/mnt/us/documents/rem/aleph.epub', progress: 1, last_open: 10 }),
  book('Ficciones', { authors: null, file_path: null, review_rating: 4, progress: 0.5, last_open: null }),
];
const f = (o: Partial<KindleFilters>): KindleFilters => ({ ...DEFAULT_FILTERS, ...o });
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);
const run = (o: Partial<KindleFilters>) => ids(applyFilters(LIB, entryOfBook, f(o)));

describe('filtros de lecturas', () => {
  it('"último leído" deja todo en el orden de la base', () => {
    expect(run({ sort: 'recent' })).toEqual(['Rayuela', 'Klara_y_el_sol', 'el aleph', 'Ficciones']);
    expect(filtersActive(DEFAULT_FILTERS)).toBe(false);
    expect(filtersActive(f({ sort: 'recent' }))).toBe(true);
  });

  it('orden por defecto: leyendo, después con reseña (texto o estrellas), después por título', () => {
    const lib = [
      book('Zama', { status: 'complete', review_text: 'hermoso' }),
      book('b', { status: 'complete' }),
      book('Ábaco', { status: 'abandoned', review_rating: 3 }),
      book('Ética', { status: 'reading' }),
      book('a', { status: 'complete', review_text: '   ' }),
      book('Cien años', { status: 'reading', review_rating: 5 }),
    ];
    expect(ids(applyFilters(lib, entryOfBook, DEFAULT_FILTERS))).toEqual(['Cien años', 'Ética', 'Ábaco', 'Zama', 'a', 'b']);
    // los sin leer no leen ni tienen reseña: quedan por título
    const files = [{ path: '/mnt/us/documents/z.epub', name: 'z.epub', folder: 'documents' }, { path: '/mnt/us/documents/b.epub', name: 'b.epub', folder: 'documents' }];
    expect(applyFilters(files, (x) => entryOfFile(x), DEFAULT_FILTERS).map((x) => x.name)).toEqual(['b.epub', 'z.epub']);
  });

  it('ubicación por prefijo de ruta: incluye las subcarpetas, no las que solo empiezan igual', () => {
    const lib = [
      book('a', { file_path: '/mnt/us/koreader/Books/filosofia/a.epub' }),
      book('b', { file_path: '/mnt/us/koreader/Books/filosofia/estoicos/b.epub' }),
      book('c', { file_path: '/mnt/us/koreader/Books/filosofia2/c.epub' }),
      book('d', { file_path: '/mnt/us/koreader/Books/d.epub' }),
    ];
    expect(ids(applyFilters(lib, entryOfBook, f({ folder: 'koreader/Books/filosofia' })))).toEqual(['a', 'b']);
    expect(ids(applyFilters(lib, entryOfBook, f({ folder: 'koreader/Books' })))).toEqual(['a', 'b', 'c', 'd']);
    expect(inFolder(null, 'documents')).toBe(false);
    expect(inFolder('documents', 'documents')).toBe(true);
  });

  it('busca por título o autor, parcial, sin tildes ni mayúsculas, con lo que se muestra', () => {
    expect(run({ q: 'CORTAZAR' })).toEqual(['Rayuela']);
    expect(run({ q: 'julio' })).toEqual(['Rayuela']);
    // el título prolijo (KIN-06): "Klara y el sol"
    expect(run({ q: 'klara y el' })).toEqual(['Klara_y_el_sol']);
    expect(run({ q: 'ALEPH' })).toEqual(['el aleph']);
    // orden por defecto: con reseña primero, por título
    expect(run({ q: 'el' })).toEqual(['Klara_y_el_sol', 'Rayuela', 'el aleph']);
    expect(run({ q: '   ' })).toHaveLength(4);
    expect(run({ q: 'zzz' })).toEqual([]);
    expect(fold('  Ñandú   Árbol ')).toBe('nandu arbol');
  });

  it('el título y autor editados (KIN-07) son los que se buscan', () => {
    const b = book('x_feo', { title_custom: 'Mi Título', author_custom: 'Ana Pérez' });
    expect(ids(applyFilters([b], entryOfBook, f({ q: 'perez' })))).toEqual(['x_feo']);
    expect(ids(applyFilters([b], entryOfBook, f({ q: 'feo' })))).toEqual([]);
  });

  it('ubicación: carpeta del libro; sin ruta no entra en ninguna', () => {
    expect(run({ folder: 'documents/rem' })).toEqual(['Klara_y_el_sol', 'el aleph']);
    expect(run({ folder: 'koreader/Books/novelas', q: 'ray' })).toEqual(['Rayuela']);
    expect(foldersOf(LIB.map(entryOfBook))).toEqual(['documents/rem', 'koreader/Books/novelas']);
  });

  it('ordena por reseña (sin reseña al final, empate por último leído), título, autor y progreso', () => {
    expect(run({ sort: 'rating' })).toEqual(['Klara_y_el_sol', 'Rayuela', 'Ficciones', 'el aleph']);
    expect(run({ sort: 'title' })).toEqual(['el aleph', 'Ficciones', 'Klara_y_el_sol', 'Rayuela']);
    // "Cortázar" se muestra "Julio Cortázar"; sin autor al final
    expect(run({ sort: 'author' })).toEqual(['el aleph', 'Rayuela', 'Klara_y_el_sol', 'Ficciones']);
    expect(run({ sort: 'progress' })).toEqual(['el aleph', 'Klara_y_el_sol', 'Ficciones', 'Rayuela']);
    expect(filtersActive(f({ sort: 'title' }))).toBe(true);
  });

  it('sin leer: carpeta, título editado y orden estable sin reseña ni progreso', () => {
    const files = [
      { path: '/mnt/us/documents/b.epub', name: 'b.epub', folder: 'documents' },
      { path: '/mnt/us/documents/rem/Árbol_azul.epub', name: 'Árbol_azul.epub', folder: 'documents/rem' },
      { path: '/mnt/us/documents/rem/c.pdf', name: 'c.pdf', folder: 'documents/rem' },
    ];
    const edited: Record<string, { path: string; title: string; author: string | null }> = {
      '/mnt/us/documents/rem/c.pdf': { path: '/mnt/us/documents/rem/c.pdf', title: 'Cuentos', author: 'Silvina Ocampo' },
    };
    const e = (x: (typeof files)[number]): FilterEntry => entryOfFile(x, edited[x.path]);
    const names = (o: Partial<KindleFilters>) => applyFilters(files, e, f(o)).map((x) => x.name);
    expect(names({ q: 'arbol' })).toEqual(['Árbol_azul.epub']);
    expect(names({ q: 'ocampo' })).toEqual(['c.pdf']);
    expect(names({ folder: 'documents/rem', sort: 'title' })).toEqual(['Árbol_azul.epub', 'c.pdf']);
    expect(names({ sort: 'rating' })).toEqual(['b.epub', 'Árbol_azul.epub', 'c.pdf']);
  });

  it('nombre corto de la carpeta: relativa a su carpeta con libros', () => {
    const roots = ['/mnt/us/documents', '/mnt/us/koreader/Books'];
    expect(folderLabel('koreader/Books', roots)).toBe('Books');
    expect(folderLabel('koreader/Books/ficcion/sagas', roots)).toBe('ficcion › sagas');
    expect(folderLabel('documents/rem', roots)).toBe('rem');
    expect(folderLabel('otra/cosa', roots)).toBe('otra › cosa');
  });

  it('lo guardado en kv se lee sano aunque esté roto', () => {
    expect(readFilters(null)).toEqual(DEFAULT_FILTERS);
    expect(readFilters({ q: 3, folder: '', sort: 'raro' })).toEqual(DEFAULT_FILTERS);
    expect(readFilters({ q: 'x', folder: 'documents', sort: 'author' })).toEqual({ q: 'x', folder: 'documents', sort: 'author' });
  });

  it('lo guardado con "último leído" de antes pasa al orden por defecto; elegido ahora, se respeta', () => {
    expect(DEFAULT_FILTERS.sort).toBe('default');
    expect(readFilters({ q: '', folder: null, sort: 'recent' }).sort).toBe('default');
    expect(readFilters(JSON.parse(storedFilters(f({ sort: 'recent' })))).sort).toBe('recent');
    expect(readFilters(JSON.parse(storedFilters(f({ sort: 'title', folder: 'documents' }))))).toEqual(f({ sort: 'title', folder: 'documents' }));
  });

  const ROOTS = ['/mnt/us/documents', '/mnt/us/koreader/Books'];

  it('categorías grandes: primer nivel debajo de cada carpeta con libros, sin sub-sub', () => {
    expect(categoryOf('koreader/Books/filosofia/estoicos/romanos', ROOTS)).toBe('koreader/Books/filosofia');
    expect(categoryOf('koreader/Books/psicologia', ROOTS)).toBe('koreader/Books/psicologia');
    expect(categoryOf('documents/rem', ROOTS)).toBe('documents/rem');
    // la raíz misma y lo que está afuera no son categorías
    expect(categoryOf('koreader/Books', ROOTS)).toBeNull();
    expect(categoryOf('otra/cosa', ROOTS)).toBeNull();
    // "koreader/Books" gana a "koreader" si las dos son raíces
    expect(categoryOf('koreader/Books/x/y', ['/mnt/us/koreader', '/mnt/us/koreader/Books/'])).toBe('koreader/Books/x');
    expect(
      categoriesOf(['koreader/Books/psicologia', 'koreader/Books/filosofia/estoicos', 'koreader/Books/filosofia', null, 'koreader/Books', 'documents/rem'], ROOTS),
    ).toEqual(['koreader/Books/filosofia', 'koreader/Books/psicologia', 'documents/rem']);
  });

  it('árbol de una carpeta: subcarpetas con cuántos libros tienen y los libros de ahí mismo', () => {
    const rows = [
      { id: '1', folder: 'koreader/Books/filosofia' },
      { id: '2', folder: 'koreader/Books/filosofia/estoicos' },
      { id: '3', folder: 'koreader/Books/filosofia/estoicos/romanos' },
      { id: '4', folder: 'koreader/Books/filosofia/Alemanes' },
      { id: '5', folder: 'koreader/Books/filosofia2' },
      { id: '6', folder: null },
      { id: '7', folder: 'koreader/Books/filosofia' },
    ];
    const v = folderView(rows, (r) => r.folder, 'koreader/Books/filosofia');
    expect(v.direct.map((r) => r.id)).toEqual(['1', '7']);
    expect(v.subfolders).toEqual([
      { path: 'koreader/Books/filosofia/Alemanes', name: 'Alemanes', count: 1 },
      { path: 'koreader/Books/filosofia/estoicos', name: 'estoicos', count: 2 },
    ]);
    const deep = folderView(rows, (r) => r.folder, 'koreader/Books/filosofia/estoicos');
    expect(deep.direct.map((r) => r.id)).toEqual(['2']);
    expect(deep.subfolders.map((s) => s.name)).toEqual(['romanos']);
  });

  it('migas y subir un nivel', () => {
    const cat = 'koreader/Books/filosofia';
    expect(crumbsOf(cat, cat, ROOTS)).toEqual([{ path: cat, label: 'filosofia' }]);
    expect(crumbsOf(cat, `${cat}/estoicos/romanos`, ROOTS)).toEqual([
      { path: cat, label: 'filosofia' },
      { path: `${cat}/estoicos`, label: 'estoicos' },
      { path: `${cat}/estoicos/romanos`, label: 'romanos' },
    ]);
    expect(folderUp(cat, `${cat}/estoicos/romanos`)).toBe(`${cat}/estoicos`);
    expect(folderUp(cat, `${cat}/estoicos`)).toBe(cat);
    // desde la categoría, atrás sale del modo carpeta
    expect(folderUp(cat, cat)).toBeNull();
  });

  it('letra de la burbuja del scroll rápido', () => {
    expect(initialOf('ética')).toBe('E');
    expect(initialOf('  ñandú')).toBe('Ñ');
    expect(initialOf('1984')).toBe('#');
    expect(initialOf('¿Quién?')).toBe('#');
    expect(initialOf('')).toBe('·');
    expect(initialOf(null)).toBe('·');
  });
});
