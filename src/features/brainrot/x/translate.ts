import { lang as appLang, msg, t } from '@/i18n';

export interface Translation {
  text: string;
  /** idioma original como lo dice X en el idioma de la app ("inglés") */
  from: string;
  /** código del idioma original ("en"); las guardadas antes de v3.11 no lo tienen */
  lang?: string;
}

/** Sin texto traducible: indefinido, sin idioma, solo emojis/links/hashtags (códigos "q…" de X) */
const SKIP = /^(und|zxx|art|q\w\w)$/;

/** El idioma sin la región ("pt-BR" → "pt") */
export const baseLang = (lang?: string) => (lang ?? '').toLowerCase().split('-')[0];

/**
 * Se traduce al idioma de la app (castellano, o inglés con el celu en otro idioma): no se traduce lo que ya
 * está en ese idioma, lo que no tiene texto ni los idiomas que elegiste no traducir
 */
export const needsTranslation = (lang?: string, skip: readonly string[] = []) =>
  !!lang && lang !== appLang() && !SKIP.test(lang) && !skip.includes(baseLang(lang));

/** Por defecto, en castellano el inglés no se traduce (en inglés se traduce todo lo demás) */
// i18n-ok: códigos de idioma
export const DEFAULT_NO_TRANSLATE: string[] = appLang() === 'es' ? ['en'] : [];

// i18n-ok: códigos de idioma de X
const CODES = ['en', 'es', 'pt', 'fr', 'it', 'de', 'ca', 'ja', 'ko', 'zh', 'ru', 'ar', 'tr'] as const;

/** Idiomas que se pueden elegir en los ajustes (código de X → nombre), sin el de la app */
export const languages = (): { code: string; name: string }[] =>
  CODES.filter((c) => c !== appLang()).map((code) => ({ code, name: msg().x.languages[code] }));

/** Respuesta de translateTweet (el "Traducir post" de la web) → texto listo para mostrar, o null. X traduce al idioma que le pide rem (ver translateScript) */
export function parseTranslation(raw: string): Translation | null {
  try {
    const j = JSON.parse(raw) as {
      translation?: string;
      translationState?: string;
      sourceLanguage?: string;
      localizedSourceLanguage?: string;
      entities?: { urls?: { url: string; display_url?: string }[] };
    };
    if (j.translationState !== 'Success' || !j.translation || baseLang(j.sourceLanguage) === appLang()) return null;
    let text = j.translation;
    for (const u of j.entities?.urls ?? []) if (u.display_url) text = text.split(u.url).join(u.display_url);
    // los t.co que quedan son de las fotos o la cita, que ya se muestran aparte
    text = text
      .replace(/\s*https:\/\/t\.co\/\w+/g, '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .trim();
    return text
      ? {
          text,
          // "inglés" (X lo da en el idioma pedido); si no viene, el nombre de la lista o "otro idioma"
          from: j.localizedSourceLanguage || languages().find((l) => l.code === baseLang(j.sourceLanguage))?.name || t('x.otherLanguage'),
          lang: j.sourceLanguage ? baseLang(j.sourceLanguage) : undefined,
        }
      : null;
  } catch {
    return null;
  }
}
