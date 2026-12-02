import { getKvJson, setKv, useQuery } from '@/db';
import { t } from '@/i18n';

/** Qué avisos están prendidos y a qué hora (todos apagados hasta que ella los prenda) */
export interface NotifyPrefs {
  fridgle: { on: boolean; at: string };
  calendar: { on: boolean; /** minutos antes que se propone en los eventos nuevos */ defaultRemind: number };
  dailies: { on: boolean };
  ig: { on: boolean };
  plants: { on: boolean; at: string };
  cycle: { on: boolean; daysBefore: number; ovulation: boolean };
}

export const NOTIFY_PREFS = 'notify_prefs';

export const DEFAULT_PREFS: NotifyPrefs = {
  fridgle: { on: false, at: '20:00' },
  calendar: { on: false, defaultRemind: 30 },
  dailies: { on: false },
  ig: { on: false },
  plants: { on: false, at: '09:00' },
  cycle: { on: false, daysBefore: 2, ovulation: true },
};

/** Lo guardado encima de los valores por defecto (así un aviso nuevo aparece aunque ya haya preferencias) */
export function getPrefs(): NotifyPrefs {
  const saved = getKvJson<Partial<NotifyPrefs>>(NOTIFY_PREFS, {});
  const out = { ...DEFAULT_PREFS } as Record<keyof NotifyPrefs, object>;
  for (const k of Object.keys(DEFAULT_PREFS) as (keyof NotifyPrefs)[]) out[k] = { ...DEFAULT_PREFS[k], ...saved[k] };
  return out as unknown as NotifyPrefs;
}

export const usePrefs = () => useQuery(getPrefs);

export function setPrefs<K extends keyof NotifyPrefs>(key: K, patch: Partial<NotifyPrefs[K]>) {
  const cur = getPrefs();
  setKv(NOTIFY_PREFS, JSON.stringify({ ...cur, [key]: { ...cur[key], ...patch } }));
}

/**
 * Opciones de aviso de un evento (minutos antes); los de todo el día avisan a las 9.
 * `allDay`: la opción también sirve en los de todo el día. El texto sale de remindLabel.
 */
export const REMIND_OPTIONS: { value: number | null; allDay?: true }[] = [
  { value: null, allDay: true },
  { value: 0, allDay: true },
  { value: 10 },
  { value: 30 },
  { value: 60 },
  { value: 1440, allDay: true },
];

export function remindLabel(minutes: number | null, allDay: boolean): string {
  if (minutes === null) return t('notify.remind.off');
  if (allDay) return minutes >= 1440 ? t('notify.remind.allDayDayBefore') : t('notify.remind.allDaySameDay');
  if (minutes === 0) return t('notify.remind.atTime');
  if (minutes === 60) return t('notify.remind.hourBefore');
  if (minutes === 1440) return t('notify.remind.dayBefore');
  return t('notify.remind.minBefore', { min: minutes });
}
