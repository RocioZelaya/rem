/** Un día de fridgle.net tal como lo guarda el juego en localStorage ("fridgle:day:2026-10-25") */
export interface FridgleDay {
  dayKey: string;
  /** YYYY-MM-DD */
  date: string;
  dayNumber: number | null;
  /** el poema en texto, con saltos de línea y sangrías */
  sentence: string;
  finalized: boolean;
  json: string;
}

export const FRIDGLE_PREFIX = 'fridgle:day:';

/** Fecha de la clave del juego, con ceros (el juego puede guardarla como 2026-1-5) */
export function dateOfKey(key: string): string | null {
  const m = key.slice(FRIDGLE_PREFIX.length).match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null;
}

export function parseFridgleDay(key: string, raw: string): FridgleDay | null {
  if (!key.startsWith(FRIDGLE_PREFIX)) return null;
  const date = dateOfKey(key);
  if (!date) return null;
  try {
    const v = JSON.parse(raw) as { sentence?: string; finalized?: boolean; day?: number };
    return {
      dayKey: key,
      date,
      dayNumber: typeof v.day === 'number' ? v.day : null,
      sentence: typeof v.sentence === 'string' ? v.sentence : '',
      finalized: !!v.finalized,
      json: raw,
    };
  } catch {
    return null;
  }
}

/** Renglones del poema: sangría (en espacios) y palabras, para dibujarlas como imanes */
export function poemLines(sentence: string): { indent: number; words: string[] }[] {
  return sentence
    .split('\n')
    .map((line) => ({ indent: line.length - line.trimStart().length, words: line.trim().split(/\s+/).filter(Boolean) }))
    .filter((l) => l.words.length > 0);
}
