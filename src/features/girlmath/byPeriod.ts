import { fmt } from '@/lib/dates';

export interface MonthGroup<T> {
  /** 'YYYY-MM' */
  key: string;
  /** "octubre" */
  label: string;
  total: number;
  items: T[];
}
export interface YearGroup<T> {
  year: string;
  total: number;
  months: MonthGroup<T>[];
}

/** Agrupa gastos por año y mes (más nuevos primero), con el total de cada uno (`amountOf`: qué monto suma cada gasto) */
export function groupByYearMonth<T extends { date: string; amount: number }>(list: T[]): YearGroup<T>[];
export function groupByYearMonth<T extends { date: string }>(list: T[], amountOf: (e: T) => number): YearGroup<T>[];
export function groupByYearMonth<T extends { date: string }>(
  list: T[],
  amountOf: (e: T) => number = (e) => (e as T & { amount: number }).amount,
): YearGroup<T>[] {
  const sorted = [...list].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const years: YearGroup<T>[] = [];
  for (const e of sorted) {
    const year = e.date.slice(0, 4);
    const key = e.date.slice(0, 7);
    let y = years.at(-1);
    if (y?.year !== year) years.push((y = { year, total: 0, months: [] }));
    let m = y.months.at(-1);
    if (m?.key !== key) y.months.push((m = { key, label: fmt(`${key}-01`, 'MMMM'), total: 0, items: [] }));
    const amount = amountOf(e);
    m.items.push(e);
    m.total += amount;
    y.total += amount;
  }
  return years;
}

/** Suma meses vacíos (p. ej. un mes con solo un pago) para las claves 'YYYY-MM' que falten, en orden */
export function withMonths<T>(years: YearGroup<T>[], keys: string[]): YearGroup<T>[] {
  const out = years.map((y) => ({ ...y, months: [...y.months] }));
  for (const key of keys) {
    const year = key.slice(0, 4);
    let y = out.find((g) => g.year === year);
    if (!y) out.push((y = { year, total: 0, months: [] }));
    if (!y.months.some((m) => m.key === key)) y.months.push({ key, label: fmt(`${key}-01`, 'MMMM'), total: 0, items: [] });
    y.months.sort((a, b) => (a.key < b.key ? 1 : -1));
  }
  return out.sort((a, b) => (a.year < b.year ? 1 : -1));
}
