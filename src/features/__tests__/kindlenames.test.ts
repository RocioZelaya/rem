import { cleanName, displayBook, firstAuthor, kindleName, parseFileName, planRenames } from '../kindle/names';

describe('nombres limpios (KIN-06)', () => {
  it('arma "Título - Autor.ext" prolijo', () => {
    expect(cleanName('  Klara   y el sol ', 'Kazuo Ishiguro', 'EPUB')).toBe('Klara y el sol - Kazuo Ishiguro.epub');
    expect(cleanName('Cien años de soledad', null, 'pdf')).toBe('Cien años de soledad.pdf');
    expect(cleanName('', 'Alguien', 'epub')).toBeNull();
  });

  it('saca la basura de los sitios de descarga', () => {
    expect(cleanName('Fourth Wing (z-lib.org)', 'Rebecca Yarros', 'epub')).toBe('Fourth Wing - Rebecca Yarros.epub');
    expect(cleanName("Alas de sangre [Anna's Archive] 9788408279990", 'Rebecca Yarros', 'epub')).toBe('Alas de sangre - Rebecca Yarros.epub');
    expect(cleanName('Siddhartha d41d8cd98f00b204e9800998ecf8427e', 'Hermann Hesse', 'mobi')).toBe('Siddhartha - Hermann Hesse.mobi');
    expect(cleanName('Mi libro (epub)', null, 'epub')).toBe('Mi libro.epub');
  });

  it('se queda con el primer autor y da vuelta "Apellido, Nombre"', () => {
    expect(firstAuthor('García Márquez, Gabriel')).toBe('Gabriel García Márquez');
    expect(firstAuthor('Ishiguro, Kazuo; Otra, Persona')).toBe('Kazuo Ishiguro');
    expect(firstAuthor('Neil Gaiman & Terry Pratchett')).toBe('Neil Gaiman');
    expect(firstAuthor('Kazuo Ishiguro\nOtra Persona')).toBe('Kazuo Ishiguro');
    expect(firstAuthor('José Ortega y Gasset')).toBe('José Ortega y Gasset');
    expect(firstAuthor('')).toBeNull();
  });

  it('sin caracteres prohibidos (tampoco # ni %), con acentos, y el subtítulo después de " - "', () => {
    expect(cleanName('¿Quién?: una historia #1 al 100%', 'Ñandú Pérez', 'epub')).toBe('¿Quién - una historia 1 al 100 - Ñandú Pérez.epub');
    expect(cleanName('a/b\\c*d"e<f>g|h', null, 'txt')).toBe('a b c d e f g h.txt');
  });

  it('corta los largos en una palabra, sin perder el autor', () => {
    const long = 'Una historia larguísima '.repeat(10);
    const out = cleanName(long, 'Autora', 'epub')!;
    expect(out.endsWith(' - Autora.epub')).toBe(true);
    expect(out.length - '.epub'.length).toBeLessThanOrEqual(100);
    expect(out).not.toMatch(/ \s/);
  });

  it('saca título y autor del nombre del archivo', () => {
    expect(parseFileName('Fourth_Wing_-_Rebecca_Yarros.epub')).toEqual({ title: 'Fourth Wing', author: 'Rebecca Yarros' });
    expect(parseFileName("Klara y el sol -- Ishiguro, Kazuo -- Anagrama -- 9788433980861 -- d41d8cd98f00b204e9800998ecf8427e -- Anna's Archive.epub")).toEqual({
      title: 'Klara y el sol',
      author: 'Ishiguro, Kazuo',
    });
    expect(parseFileName('Fourth Wing (Rebecca Yarros) (z-lib.org).epub')).toEqual({ title: 'Fourth Wing', author: 'Rebecca Yarros' });
    expect(parseFileName('Siddharta_B00NM4BJ4W.azw')).toEqual({ title: 'Siddharta', author: null });
    expect(parseFileName('El libro (2ª edición).pdf')).toEqual({ title: 'El libro (2ª edición)', author: null });
  });

  it('kindleName usa los metadatos si los hay y es estable (limpiar dos veces da lo mismo)', () => {
    const once = kindleName("Klara y el sol -- Ishiguro, Kazuo -- Anagrama -- 9788433980861 -- d41d8cd98f00b204e9800998ecf8427e -- Anna's Archive.epub");
    expect(once).toBe('Klara y el sol - Kazuo Ishiguro.epub');
    expect(kindleName(once)).toBe(once);
    expect(kindleName('x123.epub', { title: 'Klara y el sol', author: 'Kazuo Ishiguro' })).toBe('Klara y el sol - Kazuo Ishiguro.epub');
    expect(kindleName('g.fb2.zip')).toBe('g.fb2.zip');
    expect(kindleName('sin extension #1')).toBe('sin extension _1');
    const sub = kindleName('a.epub', { title: 'Título: Subtítulo', author: 'Autora' });
    expect(kindleName(sub)).toBe(sub);
  });
});

describe('plan de renombre en el Kindle (KIN-06)', () => {
  const DS = '/mnt/us/koreader/docsettings';
  const f = (path: string) => ({ path, name: path.slice(path.lastIndexOf('/') + 1) });

  it('renombra el libro, su .sdr al lado y su espejo en docsettings (los .sdr primero)', () => {
    const plan = planRenames(
      [f('/mnt/us/documents/Fourth_Wing_-_Rebecca_Yarros.epub'), f('/mnt/us/documents/Klara (z-lib.org).epub')],
      ['/mnt/us/documents/Fourth_Wing_-_Rebecca_Yarros.sdr', `${DS}/mnt/us/documents/Klara (z-lib.org).sdr`],
      DS,
    );
    expect(plan.skipped).toEqual([]);
    expect(plan.ops).toEqual([
      {
        path: '/mnt/us/documents/Fourth_Wing_-_Rebecca_Yarros.epub',
        before: 'Fourth_Wing_-_Rebecca_Yarros.epub',
        after: 'Fourth Wing - Rebecca Yarros.epub',
        moves: [
          { from: '/mnt/us/documents/Fourth_Wing_-_Rebecca_Yarros.sdr', to: '/mnt/us/documents/Fourth Wing - Rebecca Yarros.sdr' },
          { from: '/mnt/us/documents/Fourth_Wing_-_Rebecca_Yarros.epub', to: '/mnt/us/documents/Fourth Wing - Rebecca Yarros.epub' },
        ],
      },
      {
        path: '/mnt/us/documents/Klara (z-lib.org).epub',
        before: 'Klara (z-lib.org).epub',
        after: 'Klara.epub',
        moves: [
          { from: `${DS}/mnt/us/documents/Klara (z-lib.org).sdr`, to: `${DS}/mnt/us/documents/Klara.sdr` },
          { from: '/mnt/us/documents/Klara (z-lib.org).epub', to: '/mnt/us/documents/Klara.epub' },
        ],
      },
    ]);
  });

  it('usa título y autor del sidecar', () => {
    const plan = planRenames([f('/mnt/us/documents/abc123.epub')], [], DS, () => ({ title: 'Klara y el sol', author: 'Ishiguro, Kazuo' }));
    expect(plan.ops[0].after).toBe('Klara y el sol - Kazuo Ishiguro.epub');
  });

  it('no toca los que ya están limpios ni los que solo cambian mayúsculas', () => {
    const plan = planRenames([f('/mnt/us/documents/Klara y el sol - Kazuo Ishiguro.epub'), f('/mnt/us/documents/klara.epub')], [], DS, (p) =>
      p.endsWith('klara.epub') ? { title: 'Klara' } : undefined,
    );
    expect(plan).toEqual({ ops: [], skipped: [] });
  });

  it('saltea choques: archivo que ya existe (sin importar mayúsculas), dos que dan lo mismo y .sdr ajeno', () => {
    const plan = planRenames(
      [
        f('/mnt/us/documents/klara_y_el_sol.epub'),
        f('/mnt/us/documents/KLARA Y EL SOL.epub'),
        f('/mnt/us/Books/Siddhartha (z-lib.org).epub'),
        f('/mnt/us/Books/Siddhartha_.epub'),
        f('/mnt/us/Books/Dune (z-lib.org).pdf'),
      ],
      ['/mnt/us/Books/Dune.sdr'],
      DS,
    );
    expect(plan.ops.map((o) => o.after)).toEqual(['Siddhartha.epub']);
    expect(plan.skipped.map((s) => s.before)).toEqual(['klara_y_el_sol.epub', 'Siddhartha_.epub', 'Dune (z-lib.org).pdf']);
  });

  it('el mismo nombre en carpetas distintas no choca', () => {
    const plan = planRenames([f('/mnt/us/documents/Dune_.epub'), f('/mnt/us/Books/Dune_.epub')], [], DS);
    expect(plan.ops.map((o) => o.moves.at(-1)!.to)).toEqual(['/mnt/us/documents/Dune.epub', '/mnt/us/Books/Dune.epub']);
  });
});

describe('displayBook (títulos prolijos en lecturas)', () => {
  it('un título que es nombre de archivo pasa a palabras', () => {
    expect(displayBook('El_verano_en_que_mi_madre_tuvo_los_ojos_verdes_Tatiana_Ţîbuleac', 'N/A')).toEqual({
      title: 'El verano en que mi madre tuvo los ojos verdes Tatiana Ţîbuleac',
      author: null,
    });
  });
  it('da vuelta "Apellido, Nombre" y deja los títulos normales', () => {
    expect(displayBook('The Denial of Death', 'Becker, Ernest')).toEqual({ title: 'The Denial of Death', author: 'Ernest Becker' });
    expect(displayBook('Klara y el sol', 'Kazuo Ishiguro')).toEqual({ title: 'Klara y el sol', author: 'Kazuo Ishiguro' });
  });
  it('saca la basura de descarga', () => {
    expect(displayBook('Fourth Wing (z-lib.org)', null).title).toBe('Fourth Wing');
  });
});

it('saca nombres de sitios sueltos (z-library.sk, 1lib.sk)', () => {
  expect(displayBook('EL_HOMBRE_Y_SUS_SÍMBOLOS_Carl_Gustav_Jung_z-library.sk,_1lib.sk', null).title).toBe('EL HOMBRE Y SUS SÍMBOLOS Carl Gustav Jung');
  expect(cleanName('Dune z-library.sk, 1lib.sk', 'Frank Herbert', 'epub')).toBe('Dune - Frank Herbert.epub');
});

describe('audit v3.21: renombres seguros', () => {
  const D = '/mnt/us/koreader/docsettings';
  const file = (path: string) => ({ path, name: path.slice(path.lastIndexOf('/') + 1) });
  it('un .sdr compartido por dos formatos no se mueve: los dos se saltean', () => {
    const plan = planRenames([file('/mnt/us/documents/dune.epub'), file('/mnt/us/documents/dune.pdf')], ['/mnt/us/documents/dune.sdr'], D, (p) =>
      p.endsWith('.epub') ? { title: 'Dune', author: 'Frank Herbert' } : undefined,
    );
    expect(plan.ops).toHaveLength(0);
    expect(plan.skipped.map((s) => s.before)).toContain('dune.epub');
  });
  it('dos autores con nombre completo no se dan vuelta', () => {
    expect(firstAuthor('Neil Gaiman, Terry Pratchett')).toBe('Neil Gaiman');
    expect(firstAuthor('Becker, Ernest')).toBe('Ernest Becker');
  });
  it('un nombre nunca empieza con punto (quedaría oculto)', () => {
    expect(cleanName('.hack//Sign', 'Tatsuya Hamazaki', 'epub')).toBe('hack Sign - Tatsuya Hamazaki.epub');
  });
});
