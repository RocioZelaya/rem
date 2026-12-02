/** Filtro por fecha de la sheet de un grupo (GM-16), sin React: se prueba en jest */
import { fromKey } from '@/lib/dates';
import { monthRange, type FridgleRange } from '@/features/fridgle/range';

export type GroupRange = FridgleRange;

/** El mes de `day` ('YYYY-MM-DD') entero */
export const monthOf = (day: string): GroupRange => {
  const d = fromKey(day);
  return monthRange(d.getFullYear(), d.getMonth());
};

/** El mes anterior (`step` -1) o el siguiente (+1) al del rango; null si se pasaría del mes de `today` */
export function shiftMonth(r: GroupRange, step: -1 | 1, today: string): GroupRange | null {
  const d = fromKey(r.from);
  const m = new Date(d.getFullYear(), d.getMonth() + step, 1);
  const next = monthRange(m.getFullYear(), m.getMonth());
  return next.from > today ? null : next;
}

/** ¿Se puede ir al mes siguiente? (no más allá del mes actual) */
export const canGoNext = (r: GroupRange, today: string) => !!r.month && shiftMonth(r, 1, today) !== null;

/** Lo que cae en el rango, con los dos extremos incluidos */
export const inRange = <T extends { date: string }>(items: T[], r: GroupRange): T[] => items.filter((i) => i.date >= r.from && i.date <= r.to);
