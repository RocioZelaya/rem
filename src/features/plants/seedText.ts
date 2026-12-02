import { lang } from '@/i18n';
import plantsSeedEn from '@/i18n/en/plantsSeed';

/** Un texto libre del catálogo (catsNote, luz por estación) en el idioma de la app; si no hay traducción, el original */
export function seedText(s: string): string {
  if (lang() === 'en') return plantsSeedEn[s] ?? s; // i18n-ok: código de idioma
  return s;
}
