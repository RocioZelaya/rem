import { msg, t } from '@/i18n';
import { addDaysKey, dateLabel, diffDays, fmt, fromKey } from './dates';

/** Regla de repetición compartida por eventos, checklists fijadas y medicamentos */
export type Freq = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface Rule {
  freq: Freq;
  /** Cada cuántas unidades (cada 2 semanas = 2) */
  interval: number;
  /** Para semanal: 0 = lunes … 6 = domingo. Vacío = el día de la semana del inicio */
  weekdays?: number[];
  /** Último día incluido, 'YYYY-MM-DD' */
  until?: string | null;
}

const NO_REPEAT: Rule = { freq: 'none', interval: 1 };
export const EVERY_DAY: Rule = { freq: 'daily', interval: 1 };

/** Lunes = 0 … domingo = 6 */
export const weekdayOf = (key: string) => (fromKey(key).getDay() + 6) % 7;

const daysInMonth = (y: number, m: number) => new Date(y, m + 1, 0).getDate();

/** ¿La regla, empezando en `start`, cae en `date`? */
export function occursOn(rule: Rule, start: string, date: string): boolean {
  if (date < start) return false;
  if (rule.until && date > rule.until) return false;
  const interval = Math.max(1, rule.interval || 1);

  switch (rule.freq) {
    case 'none':
      return date === start;
    case 'daily':
      return diffDays(date, start) % interval === 0;
    case 'weekly': {
      const days = rule.weekdays?.length ? rule.weekdays : [weekdayOf(start)];
      if (!days.includes(weekdayOf(date))) return false;
      // semanas contadas desde el lunes de la semana de inicio
      const weekStart = addDaysKey(start, -weekdayOf(start));
      const weeks = Math.floor(diffDays(date, weekStart) / 7);
      return weeks % interval === 0;
    }
    case 'monthly': {
      const s = fromKey(start);
      const d = fromKey(date);
      const months = (d.getFullYear() - s.getFullYear()) * 12 + (d.getMonth() - s.getMonth());
      if (months % interval !== 0) return false;
      // el 31 cae el último día en meses más cortos
      const target = Math.min(s.getDate(), daysInMonth(d.getFullYear(), d.getMonth()));
      return d.getDate() === target;
    }
    case 'yearly': {
      const s = fromKey(start);
      const d = fromKey(date);
      const years = d.getFullYear() - s.getFullYear();
      if (years % interval !== 0 || d.getMonth() !== s.getMonth()) return false;
      return d.getDate() === Math.min(s.getDate(), daysInMonth(d.getFullYear(), d.getMonth()));
    }
  }
}

/** Todas las fechas entre `from` y `to` (incluidas) en las que cae la regla, salvo las excluidas */
export function occurrences(rule: Rule, start: string, from: string, to: string, exdates: string[] = []): string[] {
  const out: string[] = [];
  const skip = new Set(exdates);
  let k = from < start ? start : from;
  const end = rule.until && rule.until < to ? rule.until : to;
  if (rule.freq === 'none') return start >= from && start <= to && !skip.has(start) ? [start] : [];
  for (; k <= end; k = addDaysKey(k, 1)) {
    if (!skip.has(k) && occursOn(rule, start, k)) out.push(k);
  }
  return out;
}

/** Descripción corta: "cada 2 semanas: lunes y miércoles" (en inglés "every 2 weeks: Monday and Wednesday") */
export function describe(rule: Rule, start: string): string {
  const n = Math.max(1, rule.interval || 1);
  const r = msg().money.recurrence;
  const list = (xs: string[]) => (xs.length > 1 ? t('money.recurrence.list', { list: xs.slice(0, -1).join(', '), last: xs[xs.length - 1] }) : xs[0]);
  let text: string;
  switch (rule.freq) {
    case 'none':
      return t('money.recurrence.none');
    case 'daily':
      text = n === 1 ? t('money.recurrence.daily') : t('money.recurrence.everyNDays', { n });
      break;
    case 'weekly': {
      const days = (rule.weekdays?.length ? rule.weekdays : [weekdayOf(start)]).slice().sort().map((d) => r.dayNames[d]);
      const every = n === 1 ? t('money.recurrence.weekly') : t('money.recurrence.everyNWeeks', { n });
      text = t('money.recurrence.weeklyText', { every, days: list(days) });
      break;
    }
    case 'monthly': {
      const every = n === 1 ? t('money.recurrence.monthly') : t('money.recurrence.everyNMonths', { n });
      text = t('money.recurrence.monthlyText', { every, day: fromKey(start).getDate() });
      break;
    }
    case 'yearly': {
      const every = n === 1 ? t('money.recurrence.yearly') : t('money.recurrence.everyNYears', { n });
      text = t('money.recurrence.yearlyText', { every, date: fmt(start, t('money.patterns.dayMonth')) });
      break;
    }
  }
  return rule.until ? t('money.recurrence.untilText', { text, date: dateLabel(rule.until) }) : text;
}

export const parseRule = (raw: string | null | undefined): Rule => {
  if (!raw) return NO_REPEAT;
  try {
    const r = JSON.parse(raw) as Rule;
    return r && r.freq ? r : NO_REPEAT;
  } catch {
    return NO_REPEAT;
  }
};
