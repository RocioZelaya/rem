import { dayKey } from '@/lib/dates';

/* Cómo se pasan los registros de Health Connect (Fitbit) a un valor por día */

/** Etapas de sueño en Health Connect que son estar despierta (1: despierta, 3: fuera de la cama, 7: despierta en la cama) */
const AWAKE = new Set([1, 3, 7]);

const minutes = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / 60000;

/** Minutos dormidos por día (el día en que te despertaste), sin los ratos despierta */
export function sleepByDay(sessions: { startTime: string; endTime: string; stages?: { startTime: string; endTime: string; stage: number }[] }[]) {
  const out = new Map<string, number>();
  for (const s of sessions) {
    const awake = (s.stages ?? []).filter((st) => AWAKE.has(st.stage)).reduce((a, st) => a + minutes(st.startTime, st.endTime), 0);
    const day = dayKey(new Date(s.endTime));
    out.set(day, (out.get(day) ?? 0) + Math.max(0, minutes(s.startTime, s.endTime) - awake));
  }
  return out;
}

/** Variación promedio de la temperatura de la piel por noche (día en que terminó la medición) */
export function skinByDay(records: { endTime: string; deltas: { delta: { inCelsius: number } }[] }[]) {
  const out = new Map<string, number>();
  for (const r of records) {
    if (!r.deltas.length) continue;
    const avg = r.deltas.reduce((a, d) => a + d.delta.inCelsius, 0) / r.deltas.length;
    out.set(dayKey(new Date(r.endTime)), Math.round(avg * 100) / 100);
  }
  return out;
}

