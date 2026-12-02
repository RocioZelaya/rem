import { getKv, setKv } from '@/db';
import { lang } from '@/i18n';
import { paletteById, type PaletteId } from './data';

/** PAL-01: la paleta elegida se guarda en kv */
export const PALETTE_KEY = 'palette'; // i18n-ok

export const getPalette = () => paletteById(getKv(PALETTE_KEY));
export const savePalette = (id: PaletteId) => setKv(PALETTE_KEY, id);

/** Nombre de un color o una combinación en el idioma de la app */
export const swatchName = (s: { es: string; en: string }) => (lang() === 'es' ? s.es : s.en);
