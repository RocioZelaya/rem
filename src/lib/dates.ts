import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { dateLocale, lang, t } from '@/i18n';

/** Fecha local como 'YYYY-MM-DD' (clave de día, independiente de la zona horaria) */
export const dayKey = (d: Date) => format(d, 'yyyy-MM-dd');
export const fromKey = (k: string) => parseISO(k);
export const addDaysKey = (k: string, n: number) => dayKey(addDays(fromKey(k), n));
export const diffDays = (a: string, b: string) => differenceInCalendarDays(fromKey(a), fromKey(b));
export const fmt = (d: Date | string, pattern: string) =>
  format(typeof d === 'string' ? fromKey(d) : d, pattern, { locale: dateLocale() });

/** "vie 30 de oct" */
export const dateLabel = (d: string) => fmt(d, t('dates.dayLabel'));

/** Lunes de la semana del día dado */
export const weekStartKey = (k: string) => addDaysKey(k, -((fromKey(k).getDay() + 6) % 7));
/** Los 7 días (lunes a domingo) que empiezan en `start` */
export const weekDays = (start: string) => Array.from({ length: 7 }, (_, i) => addDaysKey(start, i));
/** "19 – 25 oct" o "27 oct – 2 nov" (en inglés "Oct 19 – 25", "Oct 27 – Nov 2") */
export function weekLabel(start: string) {
  const end = addDaysKey(start, 6);
  const dm = t('dates.weekDayMonth');
  if (start.slice(5, 7) !== end.slice(5, 7)) return `${fmt(start, dm)} – ${fmt(end, dm)}`;
  return lang() === 'es' ? `${fmt(start, t('dates.weekDay'))} – ${fmt(end, dm)}` : `${fmt(start, dm)} – ${fmt(end, t('dates.weekDay'))}`;
}

/** Clave del día de hoy que cambia sola a medianoche y al volver a la app */
export function useToday(): string {
  const [today, setToday] = useState(() => dayKey(new Date()));
  useEffect(() => {
    const refresh = () => setToday(dayKey(new Date()));
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 2);
    const t = setTimeout(refresh, midnight.getTime() - now.getTime());
    return () => {
      sub.remove();
      clearTimeout(t);
    };
  }, [today]);
  return today;
}
