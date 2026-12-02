import { setKv } from '@/db';
import { signs } from '@/db/cycle';
import { wellness, type WellnessRow } from '@/db/wellness';
import { addDaysKey, dayKey } from '@/lib/dates';
import { skinByDay, sleepByDay } from './parse';
import { aggregateGroupByPeriod, can, connect, lastDays, readAll, type HcAccess } from '@/features/health/hc';

/** Lo que manda la app de Fitbit a Health Connect y usa gains */
const TYPES = ['SleepSession', 'Steps', 'RestingHeartRate', 'SkinTemperature'] as const;
const PERMS: HcAccess[] = TYPES.map((recordType) => ({ accessType: 'read', recordType }));

/** Se leen los últimos 90 días: alcanza para los gráficos y para los promedios por fase */
const DAYS = 90;

export type WellnessResult =
  | { ok: true; days: number; types: Record<(typeof TYPES)[number], number> }
  | { ok: false; reason: 'unavailable' | 'needs-update' | 'denied' | 'error'; message?: string };

/**
 * Lee de Health Connect sueño, pasos, pulso en reposo y temperatura de la piel, y los guarda por día.
 * La temperatura de la piel también va a las señales del ciclo: con ella se detecta la ovulación.
 * `prompt` en falso (sincronización automática) no pide permisos.
 */
export const syncWellness = (prompt = true): Promise<WellnessResult> => {
  // una lectura que pide permisos no se conforma con la automática en curso (que no los pide): va después
  if (running && prompt && !runningPrompts) return running.then(() => syncWellness(true), () => syncWellness(true));
  if (!running) {
    runningPrompts = prompt;
    running = read(prompt).finally(() => (running = null));
  }
  return running;
};

/** Última lectura de Fitbit (fecha ISO en kv) */
export const WELLNESS_SYNC_KEY = 'wellness_last_sync';

/** Si ya hay una lectura en curso (p. ej. la automática al volver a la app), se espera esa */
let running: Promise<WellnessResult> | null = null;
let runningPrompts = false;

async function read(prompt: boolean): Promise<WellnessResult> {
  try {
    const r = await connect(PERMS, prompt);
    if ('reason' in r) return { ok: false, reason: r.reason };
    if (!TYPES.some((t) => can(r.granted, t))) return { ok: false, reason: 'denied' };
    const range = lastDays(DAYS);
    // los pasos se agrupan por día desde la medianoche (si no, cada "día" iría de la hora actual a la del día siguiente)
    const from = addDaysKey(dayKey(new Date()), -DAYS);
    const midnight = { ...range, startTime: new Date(`${from}T00:00:00`).toISOString() };
    const rows: WellnessRow[] = [];
    const counts = { SleepSession: 0, Steps: 0, RestingHeartRate: 0, SkinTemperature: 0 };

    if (can(r.granted, 'SleepSession')) {
      const sessions = (await readAll('SleepSession', range)) as unknown as Parameters<typeof sleepByDay>[0];
      counts.SleepSession = sessions.length;
      for (const [date, value] of sleepByDay(sessions)) rows.push({ date, metric: 'sleep', value: Math.round(value) });
    }
    if (can(r.granted, 'Steps')) {
      const days = await aggregateGroupByPeriod({ recordType: 'Steps', timeRangeFilter: midnight, timeRangeSlicer: { period: 'DAYS', length: 1 } });
      for (const d of days) {
        const n = Math.round(Number((d.result as { COUNT_TOTAL?: number }).COUNT_TOTAL ?? 0));
        if (n <= 0) continue;
        rows.push({ date: dayKey(new Date(d.startTime)), metric: 'steps', value: n });
        counts.Steps++;
      }
    }
    if (can(r.granted, 'RestingHeartRate')) {
      const list = (await readAll('RestingHeartRate', range)) as { time: string; beatsPerMinute: number }[];
      counts.RestingHeartRate = list.length;
      for (const x of list) rows.push({ date: dayKey(new Date(x.time)), metric: 'rhr', value: Math.round(x.beatsPerMinute) });
    }
    if (can(r.granted, 'SkinTemperature')) {
      const list = (await readAll('SkinTemperature', range)) as unknown as Parameters<typeof skinByDay>[0];
      counts.SkinTemperature = list.length;
      const byDay = skinByDay(list);
      for (const [date, value] of byDay) rows.push({ date, metric: 'skin', value });
      signs.replace('fitbit', [...byDay].map(([date, value]) => ({ date, kind: 'skin' as const, value })), from);
    }

    wellness.save(rows);
    setKv(WELLNESS_SYNC_KEY, new Date().toISOString());
    return { ok: true, days: new Set(rows.map((x) => x.date)).size, types: counts };
  } catch (e) {
    return { ok: false, reason: 'error', message: e instanceof Error ? e.message : String(e) };
  }
}
