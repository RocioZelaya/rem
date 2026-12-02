/* PAL-02/04/05: las 12 paletas del análisis de color estacional, sus combinaciones y la ficha de cada color
   (datos y lógica puros, sin base, para poder testearlos) */
import data from './palettes.json';

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];

export type PaletteId =
  | 'lightSpring' | 'warmSpring' | 'brightSpring'
  | 'lightSummer' | 'coolSummer' | 'softSummer'
  | 'softAutumn' | 'warmAutumn' | 'deepAutumn'
  | 'deepWinter' | 'coolWinter' | 'brightWinter';

export type TempTrait = 'warm' | 'cool' | 'neutralWarm' | 'neutralCool';
export type ChromaTrait = 'clear' | 'bright' | 'soft' | 'muted' | 'rich';
export type ContrastTrait = 'low' | 'medium' | 'high';

/** Un color con su nombre en cada idioma de la app */
export interface Swatch {
  hex: string;
  es: string;
  en: string;
}

/** Por qué no te favorece un color (texto en palette.why) */
export type AvoidWhy = 'dark' | 'pale' | 'warm' | 'cool' | 'dull' | 'loud';

/** Un color a evitar: por qué, y qué color de tu paleta usar en su lugar (hex) */
export interface AvoidSwatch extends Swatch {
  why: AvoidWhy;
  instead: string;
}

/** PAL-04: una combinación base (ancha) · color · detalle (chico), por hex de la misma paleta */
export interface Combo {
  base: string;
  color: string;
  accent: string;
  es: string;
  en: string;
}

export interface Palette {
  id: PaletteId;
  season: Season;
  traits: { temp: TempTrait; chroma: ChromaTrait; contrast: ContrastTrait };
  /** ropa: básicos y colores */
  neutrals: Swatch[];
  colors: Swatch[];
  /** maquillaje */
  lips: Swatch[];
  blush: Swatch[];
  eyes: Swatch[];
  hair: Swatch[];
  metals: Swatch[];
  avoid: AvoidSwatch[];
  combos: Combo[];
}

export const PALETTES = data.palettes as Palette[];
/** Dos colores que representan cada estación en el primer paso */
export const SEASON_SWATCHES = data.seasons as Record<Season, [string, string]>;

export const paletteById = (id: string | null | undefined): Palette | null => PALETTES.find((p) => p.id === id) ?? null;
export const palettesOf = (season: Season) => PALETTES.filter((p) => p.season === season);

/** Las listas de swatches de una paleta, para recorrerlas */
export const SWATCH_LISTS = ['neutrals', 'colors', 'lips', 'blush', 'eyes', 'hair', 'metals', 'avoid'] as const;
export type SwatchList = (typeof SWATCH_LISTS)[number];
/** Las que te favorecen (todo menos "evitar") */
export const GOOD_LISTS = SWATCH_LISTS.filter((k) => k !== 'avoid') as Exclude<SwatchList, 'avoid'>[];

/** Proporción de cada bloque de una combinación: la regla 60 · 30 · 10 */
export const COMBO_FLEX = { base: 6, color: 3, accent: 1 } as const;

/* ---------- colores ---------- */

const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255] as const;
};

/** Luminancia percibida 0–255 */
export const luma = (hex: string) => {
  const [r, g, b] = rgb(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b;
};

/** Claros (blanco, hielo): la raya de "evitar" y el texto encima van oscuros */
export const isLight = (hex: string) => luma(hex) > 170;

/** sRGB → CIELAB (D65), para medir qué tan parecidos se ven dos colores */
function lab(hex: string): [number, number, number] {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = rgb(hex).map(lin);
  const x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047;
  const y = r * 0.2126 + g * 0.7152 + b * 0.0722;
  const z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

/** Diferencia de color percibida (ΔE 76) */
export const deltaE = (a: string, b: string) => {
  const [l1, a1, b1] = lab(a);
  const [l2, a2, b2] = lab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
};

/* ---------- buscar ---------- */

/** El swatch de la paleta con ese hex (buscando primero en la lista dada) y la lista donde está */
export function findSwatch(p: Palette, hex: string, prefer?: SwatchList): { s: Swatch; list: SwatchList } | null {
  const order = prefer ? [prefer, ...SWATCH_LISTS.filter((k) => k !== prefer)] : SWATCH_LISTS;
  for (const list of order) {
    const s = p[list].find((x) => x.hex === hex);
    if (s) return { s, list };
  }
  return null;
}

/** Un color que te favorece (no de "evitar"), por hex */
export const goodSwatch = (p: Palette, hex: string): Swatch | null => {
  for (const list of GOOD_LISTS) {
    const s = p[list].find((x) => x.hex === hex);
    if (s) return s;
  }
  return null;
};

/** Las combinaciones donde aparece un color */
export const combosWith = (p: Palette, hex: string) => p.combos.filter((c) => c.base === hex || c.color === hex || c.accent === hex);

/** PAL-05: qué usar en lugar de un color a evitar */
export const insteadOf = (p: Palette, a: AvoidSwatch) => goodSwatch(p, a.instead);

/**
 * PAL-05: "combina con": 4 colores de la misma paleta.
 * 1. los que lo acompañan en sus combinaciones (los más repetidos primero);
 * 2. siempre al menos una base (la que más contrasta, así se lee el color);
 * 3. si faltan, los colores de ropa más parecidos (misma familia, un look tono sobre tono)
 *    y después las bases que más contrastan.
 * Nunca uno que se vea casi igual a él.
 */
/** Por debajo de esta diferencia (ΔE) dos colores se ven casi iguales */
const SAME = 12;

export function goesWith(p: Palette, hex: string, n = 4): Swatch[] {
  const out: string[] = [];
  const add = (h: string) => {
    // casi el mismo color (el labial terracota y la ropa terracota) no es una combinación
    if (out.length < n && !out.includes(h) && goodSwatch(p, h) && deltaE(h, hex) >= SAME) out.push(h);
  };
  const count = new Map<string, number>();
  for (const c of combosWith(p, hex)) for (const h of [c.base, c.color, c.accent]) if (h !== hex) count.set(h, (count.get(h) ?? 0) + 1);
  const partners = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([h]) => h);
  const neutrals = p.neutrals
    .map((s) => s.hex)
    .filter((h) => h !== hex)
    .sort((a, b) => Math.abs(luma(b) - luma(hex)) - Math.abs(luma(a) - luma(hex)));
  const isNeutral = (h: string) => p.neutrals.some((s) => s.hex === h);

  partners.slice(0, n - 1).forEach(add);
  if (!out.some(isNeutral) && neutrals[0]) add(neutrals[0]);
  partners.forEach(add);
  p.colors
    .map((s) => s.hex)
    .sort((a, b) => deltaE(a, hex) - deltaE(b, hex))
    .forEach(add);
  neutrals.forEach(add);
  return out.map((h) => goodSwatch(p, h)!);
}

/** Tipo de idea de uso (texto en palette.use) según dónde está el color y qué tan claro es */
export type UsageKey = 'base' | 'light' | 'mid' | 'dark' | 'lips' | 'blush' | 'eyes' | 'hair' | 'metals';
export function usageKey(list: Exclude<SwatchList, 'avoid'>, hex: string): UsageKey {
  if (list === 'neutrals') return 'base';
  if (list !== 'colors') return list;
  const l = luma(hex);
  return l > 170 ? 'light' : l < 80 ? 'dark' : 'mid';
}
