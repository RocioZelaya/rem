import { openFake, all } from './sqlFake';
import { books, highlights } from '@/db/kindle';
import { readSidecar, type BookSummary, type SidecarInfo } from '../kindle/koreader';

jest.mock('@/db', () => jest.requireActual('./sqlFake'));

/** metadata.epub.lua de KOReader 2024.07+ (lista `annotations`: subrayados, uno con nota, y un marcador de página) */
const ANNOTATIONS = `-- /mnt/us/documents/Klara y el sol.sdr/metadata.epub.lua
return {
    ["annotations"] = {
        [1] = {
            ["chapter"] = "Capítulo 1",
            ["color"] = "yellow",
            ["datetime"] = "2026-10-12 21:33:10",
            ["datetime_updated"] = "2026-10-12 21:33:10",
            ["drawer"] = "lighten",
            ["page"] = "/body/DocFragment[5]/body/p[12]/text().0",
            ["pageno"] = 14,
            ["pos0"] = "/body/DocFragment[5]/body/p[12]/text().0",
            ["pos1"] = "/body/DocFragment[5]/body/p[12]/text().87",
            ["text"] = "Klara miraba la calle desde la vidriera, \\"como si el sol fuera suyo\\".",
        },
        [2] = {
            ["chapter"] = "Capítulo 1",
            ["datetime"] = "2026-10-12 21:40:00",
            ["page"] = "/body/DocFragment[6]/body/p[1]/text().0",
            ["pageno"] = 20,
        },
        [3] = {
            ["chapter"] = "Tres",
            ["color"] = "red",
            ["datetime"] = "2026-10-14 23:02:51",
            ["drawer"] = "underscore",
            ["note"] = "esto es tan Ishiguro",
            ["page"] = "/body/DocFragment[9]/body/p[3]/text().10",
            ["pageno"] = 52,
            ["pos0"] = "/body/DocFragment[9]/body/p[3]/text().10",
            ["pos1"] = "/body/DocFragment[9]/body/p[3]/text().120",
            ["text"] = "El sol siempre encuentra la manera\\nde llegar a nosotros.",
        },
        [4] = {
            ["chapter"] = "Tres",
            ["datetime"] = "2026-10-14 23:05:00",
            ["drawer"] = "lighten",
            ["pageno"] = 52,
            ["pos0"] = "/body/DocFragment[9]/body/p[3]/text().10",
            ["pos1"] = "/body/DocFragment[9]/body/p[3]/text().120",
            ["text"] = "El sol siempre encuentra la manera\\nde llegar a nosotros.",
        },
    },
    ["annotations_externally_modified"] = false,
    ["doc_props"] = {
        ["authors"] = "Kazuo Ishiguro\\nOtra Persona",
        ["language"] = "es",
        ["title"] = "Klara y el sol",
    },
    ["partial_md5_checksum"] = "md5klara",
    ["percent_finished"] = 0.41,
    ["summary"] = {
        ["status"] = "reading",
    },
}
`;

/** Formato viejo (antes de 2024.07): `highlight` por página y las notas en `bookmarks` */
const LEGACY = `-- /mnt/us/koreader/docsettings/mnt/us/documents/Fourth Wing.sdr/metadata.epub.lua
return {
    ["bookmarks"] = {
        [1] = {
            ["chapter"] = "Capítulo 3",
            ["datetime"] = "2023-05-02 22:10:05",
            ["highlighted"] = true,
            ["notes"] = "Los dragones no eligen a los débiles.",
            ["page"] = "/body/DocFragment[9]/body/p[40]/text().0",
            ["pos0"] = "/body/DocFragment[9]/body/p[40]/text().0",
            ["pos1"] = "/body/DocFragment[9]/body/p[40]/text().38",
            ["text"] = "me hizo llorar",
        },
        [2] = {
            ["chapter"] = "Capítulo 2",
            ["datetime"] = "2023-05-01 21:00:00",
            ["highlighted"] = true,
            ["notes"] = "Una frase sin nota.",
            ["page"] = "/body/DocFragment[7]/body/p[2]/text().0",
            ["pos0"] = "/body/DocFragment[7]/body/p[2]/text().0",
            ["pos1"] = "/body/DocFragment[7]/body/p[2]/text().19",
            ["text"] = "Página 30 2023-05-01 21:00:00 @ Capítulo 2",
        },
        [3] = {
            ["datetime"] = "2023-05-03 10:00:00",
            ["page"] = "/body/DocFragment[12]/body/p[1]/text().0",
            ["notes"] = "Página 80",
        },
    },
    ["highlight"] = {
        [30] = {
            [1] = {
                ["chapter"] = "Capítulo 2",
                ["datetime"] = "2023-05-01 21:00:00",
                ["drawer"] = "lighten",
                ["pos0"] = "/body/DocFragment[7]/body/p[2]/text().0",
                ["pos1"] = "/body/DocFragment[7]/body/p[2]/text().19",
                ["text"] = "Una frase sin nota.",
            },
        },
        [52] = {
            [1] = {
                ["chapter"] = "Capítulo 3",
                ["datetime"] = "2023-05-02 22:10:05",
                ["drawer"] = "lighten",
                ["pos0"] = "/body/DocFragment[9]/body/p[40]/text().0",
                ["pos1"] = "/body/DocFragment[9]/body/p[40]/text().38",
                ["text"] = "Los dragones no eligen a los débiles.",
            },
        },
    },
    ["doc_props"] = {
        ["authors"] = "Yarros, Rebecca",
        ["title"] = "Fourth Wing",
    },
    ["partial_md5_checksum"] = "md5wing",
    ["percent_finished"] = 0.9,
}
`;

describe('subrayados de KOReader (KIN-05)', () => {
  it('lee la lista `annotations` nueva, sin marcadores de página ni repetidos', () => {
    const s = readSidecar(ANNOTATIONS);
    expect(s.authors).toBe('Kazuo Ishiguro');
    expect(s.highlights).toEqual([
      {
        text: 'Klara miraba la calle desde la vidriera, "como si el sol fuera suyo".',
        note: null,
        chapter: 'Capítulo 1',
        page: 14,
        createdAt: '2026-10-12 21:33:10',
      },
      {
        text: 'El sol siempre encuentra la manera\nde llegar a nosotros.',
        note: 'esto es tan Ishiguro',
        chapter: 'Tres',
        page: 52,
        createdAt: '2026-10-14 23:02:51',
      },
    ]);
  });

  it('lee el formato viejo: `highlight` por página y las notas de `bookmarks` (sin el texto automático)', () => {
    expect(readSidecar(LEGACY).highlights).toEqual([
      { text: 'Una frase sin nota.', note: null, chapter: 'Capítulo 2', page: 30, createdAt: '2023-05-01 21:00:00' },
      { text: 'Los dragones no eligen a los débiles.', note: 'me hizo llorar', chapter: 'Capítulo 3', page: 52, createdAt: '2023-05-02 22:10:05' },
    ]);
  });

  it('un sidecar sin subrayados da una lista vacía', () => {
    expect(readSidecar('return { ["highlight"] = {}, ["bookmarks"] = {} }').highlights).toEqual([]);
    expect(readSidecar('return { ["annotations"] = {} }').highlights).toEqual([]);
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

describe('importar subrayados', () => {
  beforeAll(() => openFake(SCHEMA));

  const summary: BookSummary = { md5: 'md5klara', title: 'Klara y el sol', authors: 'Kazuo Ishiguro', pages: 300, progress: 0.4, lastOpen: 1, totalReadSec: 600, days: {} };
  const side = readSidecar(ANNOTATIONS);
  const bookId = () => all<{ id: string }>('SELECT id FROM books WHERE md5 = ?', ['md5klara'])[0].id;
  const texts = () => highlights.list(bookId()).map((h) => h.text);

  it('guarda los subrayados del sidecar, en el orden del libro', () => {
    books.importFromKindle([summary], [side]);
    expect(texts()).toEqual([side.highlights[0].text, side.highlights[1].text]);
    expect(highlights.list(bookId())[1]).toMatchObject({ note: 'esto es tan Ishiguro', chapter: 'Tres', page: 52, created_at: '2026-10-14 23:02:51' });
  });

  it('al volver a sincronizar reemplaza (lo borrado en el Kindle se borra acá), sin duplicar', () => {
    const one: SidecarInfo = { ...side, highlights: [side.highlights[1], side.highlights[1]] };
    books.importFromKindle([summary], [one]);
    expect(texts()).toEqual([side.highlights[1].text]);
  });

  it('si el sidecar no se leyó (o vino por USB) no borra nada', () => {
    books.importFromKindle([summary], []);
    expect(texts()).toHaveLength(1);
  });

  it('un sidecar leído sin subrayados los borra', () => {
    books.importFromKindle([summary], [{ ...side, highlights: [] }]);
    expect(texts()).toEqual([]);
  });

  it('sacar el libro borra sus subrayados', () => {
    books.importFromKindle([summary], [side]);
    const id = bookId();
    books.remove(id);
    expect(highlights.list(id)).toEqual([]);
  });
});

describe('audit v3.21: annotations vacío manda', () => {
  it('si borró todos los subrayados (annotations vacío), no vuelven los del formato viejo', () => {
    const lua = `return { ["annotations"] = {}, ["highlight"] = { [12] = { [1] = { ["text"] = "viejo", ["datetime"] = "2024-01-01 10:00:00" } } } }`;
    expect(readSidecar(lua).highlights).toEqual([]);
  });
});
