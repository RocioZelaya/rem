/** Marcas de acento combinables (U+0300 a U+036F) que deja normalize('NFD') */
const DIACRITICS = new RegExp(`[${String.fromCharCode(0x300)}-${String.fromCharCode(0x36f)}]`, 'g');

/** Sin tildes, sin mayúsculas y sin espacios en los bordes: para buscar */
export const normalize = (s: string) => s.normalize('NFD').replace(DIACRITICS, '').toLowerCase().trim();

/** Palabras de una búsqueda, ya normalizadas */
export const searchTerms = (query: string) => query.split(/[,\s]+/).map(normalize).filter(Boolean);
