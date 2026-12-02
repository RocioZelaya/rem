import { parseLuaTable, readSidecar, summarizeStats } from '../kindle/koreader';

const SIDECAR = `-- C:\\koreader\\metadata.epub.lua
return {
    ["cre_dom_version"] = 20240114,
    ["doc_pages"] = 312,
    ["doc_props"] = {
        ["authors"] = "Kazuo Ishiguro",
        ["title"] = "Klara y el sol",
    },
    ["highlight"] = {},
    ["last_xpointer"] = "/body/DocFragment[12]/body/p[3]/text().0",
    ["partial_md5_checksum"] = "a1b2c3",
    ["percent_finished"] = 0.6213,
    ["stats"] = {
        ["highlights"] = 2,
        ["notes"] = 0,
    },
    ["summary"] = {
        ["modified"] = "2026-10-20",
        ["note"] = "lindo y triste\\ncomo todo Ishiguro",
        ["rating"] = 4,
        ["status"] = "reading",
    },
    ["tags"] = { "novela", "ficción" },
    ["is_cool"] = true,
    ["missing"] = nil,
}
`;

describe('KOReader', () => {
  it('lee tablas literales de Lua', () => {
    const t = parseLuaTable(SIDECAR);
    expect(t.doc_pages).toBe(312);
    expect((t.tags as Record<string, string>)['1']).toBe('novela');
    expect(t.is_cool).toBe(true);
    expect(t.missing).toBeNull();
  });

  it('extrae progreso, estado y reseña del sidecar', () => {
    expect(readSidecar(SIDECAR)).toEqual({
      md5: 'a1b2c3',
      title: 'Klara y el sol',
      authors: 'Kazuo Ishiguro',
      file: null,
      progress: 0.6213,
      status: 'reading',
      rating: 4,
      note: 'lindo y triste\ncomo todo Ishiguro',
      highlights: [],
    });
  });

  it('resume estadísticas y descarta libros sin leer', () => {
    const t0 = Math.floor(new Date(2026, 9, 24, 21, 0).getTime() / 1000);
    const s = summarizeStats(
      [
        { id: 1, title: 'Klara y el sol', authors: 'Kazuo Ishiguro', pages: 300, md5: 'a1', last_open: t0, total_read_time: 900 },
        { id: 2, title: 'Sin abrir', authors: null, pages: 200, md5: 'b2', last_open: null, total_read_time: 0 },
      ],
      [
        { id_book: 1, page: 150, start_time: t0, duration: 600, total_pages: 300 },
        { id_book: 1, page: 186, start_time: t0 + 86400, duration: 300, total_pages: 300 },
      ],
    );
    expect(s).toHaveLength(1);
    expect(s[0].progress).toBeCloseTo(0.62);
    expect(s[0].days).toEqual({ '2026-10-24': 600, '2026-10-25': 300 });
  });

  it('junta las filas del mismo libro (mismo md5) que KOReader arma al editar el título (KIN-07)', () => {
    const t0 = Math.floor(new Date(2026, 9, 24, 21, 0).getTime() / 1000);
    const s = summarizeStats(
      [
        { id: 1, title: 'klara_y_el_sol', authors: null, pages: 300, md5: 'a1', last_open: t0, total_read_time: 600 },
        { id: 2, title: 'Klara y el sol', authors: 'Kazuo Ishiguro', pages: 300, md5: 'a1', last_open: t0 + 86400, total_read_time: 300 },
      ],
      [
        { id_book: 1, page: 150, start_time: t0, duration: 600, total_pages: 300 },
        { id_book: 2, page: 186, start_time: t0 + 60, duration: 100, total_pages: 300 },
        { id_book: 2, page: 200, start_time: t0 + 86400, duration: 200, total_pages: 300 },
      ],
    );
    expect(s).toHaveLength(1);
    expect(s[0].title).toBe('klara_y_el_sol');
    expect(s[0].totalReadSec).toBe(900);
    expect(s[0].lastOpen).toBe(t0 + 86400);
    expect(s[0].progress).toBeCloseTo(200 / 300);
    expect(s[0].days).toEqual({ '2026-10-24': 700, '2026-10-25': 200 });
  });
});
