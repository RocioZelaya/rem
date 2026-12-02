/* PAL-02: las 12 paletas completas, con hex válidos y nombres en los dos idiomas */
import { en } from '@/i18n/en';
import { es } from '@/i18n/es';
import { PALETTES, SEASON_SWATCHES, SEASONS, SWATCH_LISTS, palettesOf, paletteById } from '../palette/data';

const HEX = /^#[0-9A-F]{6}$/;
const IDS = [
  'lightSpring', 'warmSpring', 'brightSpring',
  'lightSummer', 'coolSummer', 'softSummer',
  'softAutumn', 'warmAutumn', 'deepAutumn',
  'deepWinter', 'coolWinter', 'brightWinter',
];
const MIN: Record<(typeof SWATCH_LISTS)[number], number> = { neutrals: 4, colors: 6, lips: 2, blush: 2, eyes: 2, hair: 2, metals: 2, avoid: 3 };

describe('paletas', () => {
  test('son las 12, sin repetir, tres por estación', () => {
    expect(PALETTES.map((p) => p.id).sort()).toEqual([...IDS].sort());
    for (const s of SEASONS) expect(palettesOf(s)).toHaveLength(3);
  });

  test.each(PALETTES.map((p) => [p.id, p] as const))('%s está completa', (_id, p) => {
    for (const k of SWATCH_LISTS) {
      expect(p[k].length).toBeGreaterThanOrEqual(MIN[k]);
      for (const s of p[k]) {
        expect(s.hex).toMatch(HEX);
        expect(s.es.trim()).not.toBe('');
        expect(s.en.trim()).not.toBe('');
        expect(s.es).toBe(s.es.toLowerCase());
        expect(s.en).toBe(s.en.toLowerCase());
      }
      // dentro de una lista no se repite un color
      expect(new Set(p[k].map((s) => s.hex)).size).toBe(p[k].length);
    }
    // lo que conviene no está también en "evitar"
    const good = new Set(SWATCH_LISTS.filter((k) => k !== 'avoid').flatMap((k) => p[k].map((s) => s.hex)));
    for (const s of p.avoid) expect(good.has(s.hex)).toBe(false);
  });

  test('cada estación tiene sus dos colores', () => {
    for (const s of SEASONS) {
      expect(SEASON_SWATCHES[s]).toHaveLength(2);
      for (const h of SEASON_SWATCHES[s]) expect(h).toMatch(HEX);
    }
  });

  test('nombres, rasgos y estaciones traducidos en es y en', () => {
    for (const p of PALETTES) {
      expect(es.palette.subtypes[p.id].name).toBeTruthy();
      expect(en.palette.subtypes[p.id].name).toBeTruthy();
      for (const tr of Object.values(p.traits)) {
        expect(es.palette.traits[tr]).toBeTruthy();
        expect(en.palette.traits[tr]).toBeTruthy();
      }
    }
    expect(Object.keys(es.palette.subtypes).sort()).toEqual([...IDS].sort());
    expect(Object.keys(es.palette.seasons).sort()).toEqual([...SEASONS].sort());
  });

  test('una clave guardada desconocida no rompe', () => {
    expect(paletteById('cualquiera')).toBeNull();
    expect(paletteById(null)).toBeNull();
    expect(paletteById('softAutumn')?.season).toBe('autumn');
  });
});
