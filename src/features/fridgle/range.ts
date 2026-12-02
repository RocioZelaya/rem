/** Qué poemas de fridgle se dibujan (FRI-04/05), sin React: se prueba en jest */
import { addDaysKey } from '@/lib/dates';

/** Filtro por fecha: un mes o un rango, con los dos extremos incluidos ('YYYY-MM-DD') */
export interface FridgleRange {
  from: string;
  to: string;
  /** es un mes entero (para la etiqueta) */
  month?: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** El mes entero de `year`/`month` (0–11) */
export function monthRange(year: number, month: number): FridgleRange {
  const last = new Date(year, month + 1, 0).getDate();
  return { from: `${year}-${pad(month + 1)}-01`, to: `${year}-${pad(month + 1)}-${pad(last)}`, month: true };
}

/** Un rango elegido a mano; si vienen dados vuelta, se acomodan */
export const dayRange = (a: string, b: string): FridgleRange => (a <= b ? { from: a, to: b } : { from: b, to: a });

/** Sin filtro se ven los últimos 7 días (hoy incluido) */
export const firstSince = (today: string) => addDaysKey(today, -6);

/**
 * "cargar más": 7 días más para atrás. Si en esa semana no hay poemas, salta hasta la semana del
 * poema anterior más nuevo, así cada toque trae algo. Devuelve null si no hay nada más viejo.
 */
export function nextSince(since: string, dates: string[]): string | null {
  const older = dates.filter((d) => d < since);
  if (!older.length) return null;
  const newest = older.reduce((a, b) => (a > b ? a : b));
  const week = addDaysKey(since, -7);
  return newest >= week ? week : addDaysKey(newest, -6);
}

/** Los poemas que se dibujan: los del filtro, o desde `since` */
export function visibleDays<T extends { date: string }>(days: T[], filter: FridgleRange | null, since: string): T[] {
  return filter ? days.filter((d) => d.date >= filter.from && d.date <= filter.to) : days.filter((d) => d.date >= since);
}
