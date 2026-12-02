/* PAL-04/05: combinaciones y ficha de cada color: todo referencia colores que existen en su paleta */
import { en } from '@/i18n/en';
import { es } from '@/i18n/es';
import {
  combosWith, deltaE, findSwatch, GOOD_LISTS, goesWith, goodSwatch, insteadOf, luma, paletteById, PALETTES, SWATCH_LISTS, usageKey,
  type Palette,
} from '../palette/data';

const goodHexes = (p: Palette) => new Set(GOOD_LISTS.flatMap((k) => p[k].map((s) => s.hex)));
const WHY = ['dark', 'pale', 'warm', 'cool', 'dull', 'loud'];

describe('combinaciones (PAL-04)', () => {
  test.each(PALETTES.map((p) => [p.id, p] as const))('%s: 4 a 6 combos con colores de su paleta', (_id, p) => {
    const good = goodHexes(p);
    expect(p.combos.length).toBeGreaterThanOrEqual(4);
    expect(p.combos.length).toBeLessThanOrEqual(6);
    for (const c of p.combos) {
      for (const h of [c.base, c.color, c.accent]) expect(good.has(h)).toBe(true);
      // tres colores distintos
      expect(new Set([c.base, c.color, c.accent]).size).toBe(3);
      // el bloque grande es una base, el del medio un color de ropa
      expect(p.neutrals.some((s) => s.hex === c.base)).toBe(true);
      expect(p.colors.some((s) => s.hex === c.color)).toBe(true);
      // nombre corto "a + b + c" en los dos idiomas, en minúscula
      for (const name of [c.es, c.en]) {
        expect(name.split(' + ')).toHaveLength(3);
        expect(name).toBe(name.toLowerCase());
      }
    }
    // sin combos repetidos
    expect(new Set(p.combos.map((c) => c.base + c.color + c.accent)).size).toBe(p.combos.length);
    // cada combo tiene contraste: la base y el color no son casi el mismo
    for (const c of p.combos) expect(deltaE(c.base, c.color)).toBeGreaterThan(15);
  });

  test('la combinación de ejemplo de otoño cálido', () => {
    const p = paletteById('warmAutumn')!;
    expect(p.combos.map((c) => c.es)).toContain('chocolate + óxido + mostaza');
    expect(combosWith(p, '#A0461E').length).toBeGreaterThan(0);
  });
});

describe('ficha de un color (PAL-05)', () => {
  test.each(PALETTES.map((p) => [p.id, p] as const))('%s: "combina con" da 4 colores de la paleta', (_id, p) => {
    const good = goodHexes(p);
    for (const list of GOOD_LISTS) {
      for (const s of p[list]) {
        const w = goesWith(p, s.hex);
        expect(w).toHaveLength(4);
        for (const o of w) {
          expect(good.has(o.hex)).toBe(true);
          expect(o.hex).not.toBe(s.hex);
          expect(deltaE(o.hex, s.hex)).toBeGreaterThanOrEqual(12);
        }
        expect(new Set(w.map((o) => o.hex)).size).toBe(4);
        // siempre hay al menos una base para apoyarlo
        expect(w.some((o) => p.neutrals.some((n) => n.hex === o.hex))).toBe(true);
        expect(usageKey(list, s.hex)).toBeTruthy();
      }
    }
  });

  test('"combina con" empieza por lo que lo acompaña en sus combinaciones', () => {
    const p = paletteById('warmAutumn')!;
    const w = goesWith(p, '#A0461E').map((s) => s.hex); // óxido
    expect(w).toEqual(expect.arrayContaining(['#5A3A22', '#D4A017'])); // chocolate y mostaza
  });

  test.each(PALETTES.map((p) => [p.id, p] as const))('%s: cada color a evitar dice por qué y qué usar', (_id, p) => {
    for (const a of p.avoid) {
      expect(WHY).toContain(a.why);
      const instead = insteadOf(p, a);
      expect(instead).not.toBeNull();
      expect(goodSwatch(p, a.instead)).toBe(instead);
    }
  });

  test('textos de la ficha en es y en', () => {
    for (const k of WHY) {
      expect((es.palette.why as Record<string, string>)[k]).toBeTruthy();
      expect((en.palette.why as Record<string, string>)[k]).toBeTruthy();
    }
    for (const k of SWATCH_LISTS) {
      expect(es.palette.sections[k]).toBeTruthy();
      expect(en.palette.sections[k]).toBeTruthy();
    }
    expect(Object.keys(es.palette.use).sort()).toEqual(Object.keys(en.palette.use).sort());
    expect(Object.keys(es.palette.tabs)).toEqual(['combine', 'clothes', 'makeup', 'hair', 'avoid']);
    for (const p of PALETTES) for (const list of GOOD_LISTS) for (const s of p[list]) expect(es.palette.use[usageKey(list, s.hex)]).toBeTruthy();
  });

  test('buscar un color prefiere la lista pedida', () => {
    const p = paletteById('warmAutumn')!; // el cobre está en sombras y en metales
    expect(findSwatch(p, '#B87333', 'metals')?.list).toBe('metals');
    expect(findSwatch(p, '#B87333')?.list).toBe('eyes');
    expect(findSwatch(p, '#000001')).toBeNull();
    expect(luma('#FFFFFF')).toBeCloseTo(255);
  });
});
