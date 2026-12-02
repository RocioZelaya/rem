/*
 * Períodos de un gasto fijo (GM-09): cada fijo se paga una vez por período y solo se mira el actual.
 * Semanal = semana de lunes a domingo; el resto = bloques de meses calendario anclados al mes en que se creó
 * (uno cada 2 meses creado en noviembre: nov–dic, ene–feb…; anual: 12 meses desde ese mes).
 * Días como 'YYYY-MM-DD'. La clave del período es su primer día de la semana ('YYYY-MM-DD') o su primer mes ('YYYY-MM'),
 * así los pagos mensuales de antes (por 'YYYY-MM') siguen valiendo tal cual.
 */

import { msg, t } from '@/i18n';

export type Freq ='weekly' | 'monthly' | 'bimonthly' | 'quarterly' | 'semiannual' | 'yearly';

const FREQ_VALUES: Freq[] = ['weekly', 'monthly', 'bimonthly', 'quarterly', 'semiannual', 'yearly'];

/** Opciones de frecuencia: el valor es lo que se guarda, la etiqueta se traduce al leerla */
export const FREQS: { readonly value: Freq; readonly label: string }[] = FREQ_VALUES.map((value) => ({
  value,
  get label() {
    return t(`money.fixed.freqs.${value}`);
  },
}));

const MONTHS: Record<Exclude<Freq, 'weekly'>, number> = { monthly: 1, bimonthly: 2, quarterly: 3, semiannual: 6, yearly: 12 };

export const isFreq = (s: string | null | undefined): s is Freq => FREQ_VALUES.some((f) => f === s);

const SHORT = () => msg().money.months.short;
const LONG = () => msg().money.months.long;

const pad = (n: number) => String(n).padStart(2, '0');
const parts = (day: string) => day.split('-').map(Number);
/** meses desde el año 0: para contar bloques sin pelear con los años */
const monthIndex = (day: string) => {
  const [y, m] = parts(day);
  return y * 12 + m - 1;
};
const monthOf = (i: number) => `${Math.floor(i / 12)}-${pad((i % 12) + 1)}`;
const keyOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (day: string, n: number) => {
  const [y, m, d] = parts(day);
  return keyOf(new Date(y, m - 1, d + n));
};

export interface Period {
  freq: Freq;
  /** lo que se guarda con el pago */
  key: string;
  /** primer día */
  start: string;
  /** primer día del período siguiente */
  next: string;
}

/** El período en el que cae `today` para un fijo creado el día `createdOn` */
export function currentPeriod(freq: Freq, createdOn: string, today: string): Period {
  if (freq === 'weekly') {
    const [y, m, d] = parts(today);
    const start = addDays(today, -((new Date(y, m - 1, d).getDay() + 6) % 7));
    return { freq, key: start, start, next: addDays(start, 7) };
  }
  const n = MONTHS[freq];
  const anchor = monthIndex(createdOn);
  const first = anchor + Math.floor((monthIndex(today) - anchor) / n) * n;
  return { freq, key: monthOf(first), start: `${monthOf(first)}-01`, next: `${monthOf(first + n)}-01` };
}

/** "esta semana", "este mes", "nov–dic", "nov–oct" (anual) */
export function periodLabel(p: Period): string {
  if (p.freq === 'weekly') return t('money.fixed.thisWeek');
  if (p.freq === 'monthly') return t('money.fixed.thisMonth');
  const first = monthIndex(p.start);
  const last = monthIndex(p.next) - 1;
  return `${SHORT()[first % 12]}–${SHORT()[last % 12]}`;
}

/** "3 de nov" */
export const shortDay = (day: string) => {
  const [, m, d] = parts(day);
  return t('money.fixed.shortDay', { d, month: SHORT()[m - 1] });
};

/** Cómo viene el período actual: "nov–dic · sin pagar" o "pagado el 3 de nov · próximo en enero" */
export function statusLabel(p: Period, paidOn: string | null): string {
  if (!paidOn) return t('money.fixed.unpaid', { period: periodLabel(p) });
  const [y, m, d] = parts(p.next);
  const month = LONG()[m - 1];
  const next =
    p.freq === 'weekly'
      ? t('money.fixed.nextWeekly', { d })
      : p.freq === 'yearly'
        ? t('money.fixed.nextYear', { month, year: y })
        : t('money.fixed.nextMonth', { month });
  return t('money.fixed.paidNext', { day: shortDay(paidOn), next });
}

/** El pago más reciente (por fecha de pago y, empatados, por período) */
export function lastPayment<T extends { paid_on: string; period: string }>(list: Iterable<T>): T | null {
  let best: T | null = null;
  for (const p of list) if (!best || p.paid_on > best.paid_on || (p.paid_on === best.paid_on && p.period > best.period)) best = p;
  return best;
}

export interface FixedRowLike {
  amount: number;
  variable: boolean;
  /** monto pagado en el período actual; null si no se pagó */
  paid: number | null;
  /** monto del último pago (de cualquier período) */
  last: number | null;
}

/** "$pagado de $total" de los períodos actuales; un variable sin pagar cuenta con lo que se pagó la vez pasada */
export function fixedTotals(rows: FixedRowLike[]): { paid: number; total: number } {
  let paid = 0;
  let total = 0;
  for (const r of rows) {
    if (r.paid !== null) {
      paid += r.paid;
      total += r.paid;
    } else total += r.variable ? (r.last ?? 0) : r.amount;
  }
  return { paid, total };
}
