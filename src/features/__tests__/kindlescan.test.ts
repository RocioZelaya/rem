import { isBookFile, normTitle, prettyFolder, scanKindle, sdrCandidates, titleFromFile, unreadFiles, type LsEntry } from '../kindle/scan';

const DOCSETTINGS = '/mnt/us/koreader/docsettings';

/** Cliente SFTP falso: un árbol de carpetas en memoria, con barra final en las carpetas como la librería real */
function fakeLs(tree: Record<string, string[]>) {
  const calls: string[] = [];
  const ls = async (path: string): Promise<LsEntry[]> => {
    calls.push(path);
    const items = tree[path];
    if (!items) throw new Error(`no such file: ${path}`);
    return items.map((n) => ({ filename: n, isDirectory: n.endsWith('/'), fileSize: 1000 }));
  };
  return { ls, calls };
}

const TREE: Record<string, string[]> = {
  '/mnt/us/documents': ['rem/', 'Klara y el sol.epub', 'Klara y el sol.sdr/', '.hidden/', 'notas.lua', 'dictionaries/'],
  '/mnt/us/documents/rem': ['Ficciones.PDF'],
  '/mnt/us/documents/dictionaries': [],
  '/mnt/us/documents/Klara y el sol.sdr': ['metadata.epub.lua'],
  '/mnt/us/documents/.hidden': ['secreto.epub'],
  '/mnt/us/koreader/Books': ['novelas/', 'comics/'],
  '/mnt/us/koreader/Books/novelas': ['rusas/', 'Rayuela.mobi'],
  '/mnt/us/koreader/Books/novelas/rusas': ['tolstoi/'],
  '/mnt/us/koreader/Books/novelas/rusas/tolstoi': ['Ana_Karenina.azw3', 'Guerra y paz.fb2.zip'],
  '/mnt/us/koreader/Books/comics': ['Maus.cbz', 'tapa.jpg'],
  [DOCSETTINGS]: ['mnt/'],
  [`${DOCSETTINGS}/mnt`]: ['us/'],
  [`${DOCSETTINGS}/mnt/us`]: ['koreader/'],
  [`${DOCSETTINGS}/mnt/us/koreader`]: ['Books/'],
  [`${DOCSETTINGS}/mnt/us/koreader/Books`]: ['novelas/'],
  [`${DOCSETTINGS}/mnt/us/koreader/Books/novelas`]: ['Rayuela.sdr/'],
};

describe('Kindle: libros en las carpetas', () => {
  it('reconoce las extensiones de libros', () => {
    for (const n of ['a.epub', 'b.PDF', 'c.mobi', 'd.azw', 'e.azw3', 'f.cbz', 'g.cbr', 'h.fb2', 'i.djvu', 'j.txt', 'k.fb2.zip']) expect(isBookFile(n)).toBe(true);
    for (const n of ['metadata.epub.lua', 'tapa.jpg', 'x.sdr', '.oculto.epub', 'epub', 'libro.epub.part']) expect(isBookFile(n)).toBe(false);
    // lo que el Kindle deja en documents
    for (const n of ['My Clippings.txt', 'KPPMainAppV2_4313_007-juno_crash_Sep_18_15.41.36_2025.txt']) expect(isBookFile(n)).toBe(false);
  });

  it('no entra a los diccionarios del Kindle', async () => {
    const { ls, calls } = fakeLs({ '/mnt/us/documents': ['dictionaries/', 'a.epub'], '/mnt/us/documents/dictionaries': ['Oxford.azw'] });
    const r = await scanKindle(ls, ['/mnt/us/documents']);
    expect(r.files.map((f) => f.name)).toEqual(['a.epub']);
    expect(calls).not.toContain('/mnt/us/documents/dictionaries');
  });

  it('una copia abierta en otra carpeta cuenta como leída, aunque tenga el código de Amazon', () => {
    const f = (path: string) => ({ path, name: path.split('/').pop()!, folder: 'x', size: null });
    const files = [
      f('/mnt/us/koreader/Books/historia/Las 48 leyes del poder - Robert Greene.epub'),
      f('/mnt/us/documents/Downloads/Items01/Las_48_leyes_del_poder_Robert_Greene_LKKY5XSNRQYYNA44R2XLN5LYXB6KRRSX.kfx'),
      f('/mnt/us/koreader/Books/Iron Flame - Rebecca Yarros.epub'),
    ];
    const opened = new Set(['/mnt/us/koreader/Books/historia/Las 48 leyes del poder - Robert Greene.sdr']);
    // "Iron Flame" se leyó (está en las estadísticas con su título solo)
    expect(unreadFiles(files, opened, ['Iron Flame'], DOCSETTINGS)).toEqual([]);
  });

  it('recorre las carpetas sin profundidad fija, salta ocultas y no entra a los .sdr', async () => {
    const { ls, calls } = fakeLs(TREE);
    const r = await scanKindle(ls, ['/mnt/us/documents', '/mnt/us/koreader/Books', '/mnt/us/no-existe']);
    expect(r.files.map((f) => f.path).sort()).toEqual(
      [
        '/mnt/us/documents/Klara y el sol.epub',
        '/mnt/us/documents/rem/Ficciones.PDF',
        '/mnt/us/koreader/Books/comics/Maus.cbz',
        '/mnt/us/koreader/Books/novelas/Rayuela.mobi',
        '/mnt/us/koreader/Books/novelas/rusas/tolstoi/Ana_Karenina.azw3',
        '/mnt/us/koreader/Books/novelas/rusas/tolstoi/Guerra y paz.fb2.zip',
      ].sort(),
    );
    expect(r.sdrs).toEqual(['/mnt/us/documents/Klara y el sol.sdr']);
    expect(calls).not.toContain('/mnt/us/documents/.hidden');
    expect(calls).not.toContain('/mnt/us/documents/Klara y el sol.sdr');
    expect(r.files.find((f) => f.name === 'Ana_Karenina.azw3')?.folder).toBe('koreader/Books/novelas/rusas/tolstoi');
    expect(r.truncated).toBe(false);
  });

  it('encuentra los .sdr espejados en docsettings', async () => {
    const { ls } = fakeLs(TREE);
    const r = await scanKindle(ls, [DOCSETTINGS]);
    expect(r.sdrs).toEqual([`${DOCSETTINGS}/mnt/us/koreader/Books/novelas/Rayuela.sdr`]);
  });

  it('respeta el tope de profundidad y lo avisa', async () => {
    const { ls } = fakeLs(TREE);
    const r = await scanKindle(ls, ['/mnt/us/koreader/Books'], { depth: 1, dirs: 100, files: 100, sdrs: 100 });
    expect(r.files.map((f) => f.name).sort()).toEqual(['Maus.cbz', 'Rayuela.mobi']);
    expect(r.truncated).toBe(true);
  });

  it('cruza con lo leído: sidecar al lado, en docsettings o por título', async () => {
    const { ls } = fakeLs(TREE);
    const { files } = await scanKindle(ls, ['/mnt/us/documents', '/mnt/us/koreader/Books']);
    const opened = new Set(['/mnt/us/documents/Klara y el sol.sdr', `${DOCSETTINGS}/mnt/us/koreader/Books/novelas/Rayuela.sdr`]);
    const unread = unreadFiles(files, opened, ['Ficciones'], DOCSETTINGS);
    expect(unread.map((f) => f.name)).toEqual(['Maus.cbz', 'Ana_Karenina.azw3', 'Guerra y paz.fb2.zip']);
  });

  it('un libro repetido en dos carpetas se muestra una vez', () => {
    const f = (path: string) => ({ path, name: path.split('/').pop()!, folder: 'x', size: null });
    const unread = unreadFiles([f('/mnt/us/documents/Maus.cbz'), f('/mnt/us/koreader/Books/Maus.cbz')], new Set(), [], DOCSETTINGS);
    expect(unread).toHaveLength(1);
  });

  it('arma rutas y títulos', () => {
    expect(sdrCandidates('/mnt/us/documents/a.b.epub', DOCSETTINGS)).toEqual(['/mnt/us/documents/a.b.sdr', `${DOCSETTINGS}/mnt/us/documents/a.b.sdr`]);
    expect(sdrCandidates('/mnt/us/documents/g.fb2.zip', DOCSETTINGS)[0]).toBe('/mnt/us/documents/g.fb2.sdr');
    expect(normTitle('Canción_de_Hielo.EPUB')).toBe(normTitle('cancion de hielo'));
    expect(titleFromFile('Ana_Karenina.azw3')).toBe('Ana Karenina');
    expect(titleFromFile('Siddharta_BHIEUASZ4XSLOI5RNDCHO37YMBVSWJAI.kfx')).toBe('Siddharta');
    expect(titleFromFile('Platon de Atenas  - Robin Waterfield.epub')).toBe('Platon de Atenas - Robin Waterfield');
    expect(titleFromFile('The Trauma of Birth -- Otto Rank -- Martino -- isbn13 978 -- b2fd3f -- Anna’s Archive.epub')).toBe('The Trauma of Birth - Otto Rank');
    expect(prettyFolder('/mnt/us/koreader/Books/novelas')).toBe('koreader › Books › novelas');
  });
});
