/* Elección del idioma de rem (PRO-10): se decide una sola vez al arrancar, según el idioma del sistema.
   Celu en español (cualquier variante) → castellano rioplatense; cualquier otro idioma → inglés. */

export type Lang = 'es' | 'en';

/** Primer idioma de la lista del sistema: es* → es, el resto → en */
export function pickLang(locales: readonly { languageCode?: string | null; languageTag?: string | null }[]): Lang {
  const first = locales[0];
  const code = (first?.languageCode ?? first?.languageTag ?? '').toLowerCase();
  return code === 'es' || code.startsWith('es-') || code.startsWith('es_') ? 'es' : 'en';
}

/** Idioma del sistema. Sin expo-localization (build vieja, web) cae a Intl; si todo falla, castellano. */
export function detectLang(): Lang {
  // los tests comparan textos en castellano
  if (process.env.NODE_ENV === 'test') return 'es';
  try {
    // require (no import) para que una build sin el módulo nativo no se caiga al cargar
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getLocales } = require('expo-localization') as typeof import('expo-localization');
    const locales = getLocales();
    if (locales.length) return pickLang(locales);
  } catch {
    // sin módulo nativo: probamos con Intl
  }
  try {
    const tag = Intl.DateTimeFormat().resolvedOptions().locale;
    if (tag) return pickLang([{ languageTag: tag }]);
  } catch {
    // nada
  }
  return 'es';
}
