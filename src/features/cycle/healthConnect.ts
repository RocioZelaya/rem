import { setKv } from '@/db';
import { periods, signs } from '@/db/cycle';
import { dayKey } from '@/lib/dates';
import { allTime, can, connect, deleteRecordsByUuids, hasHistory, insertRecords, readAll, type HcAccess, type HcGranted, type TimeRange } from '@/features/health/hc';
import { groupFlowDays, mergePeriods, type Period, type Sign } from './predict';
import { countOrigins, diagnose, HC_TYPES, reduceSignsByDay, type HcDiagnosis, type HcResult, type HcTypeReport } from './healthConnect.types';

export type { HcDiagnosis, HcResult };

/**
 * Lectura del ciclo + escritura de la menstruación y las relaciones (lo que se anota en rem lo ven otras apps).
 * Las relaciones (SexualActivity, FAS-15) no están en el diagnóstico: sin permiso, no pasa nada.
 */
const PERMS: HcAccess[] = [
  ...HC_TYPES.map((recordType) => ({ accessType: 'read' as const, recordType })),
  { accessType: 'read', recordType: 'SexualActivity' },
  { accessType: 'write', recordType: 'MenstruationPeriod' },
  { accessType: 'write', recordType: 'SexualActivity' },
];

/** Health Connect: protectionUsed 0 sin saber, 1 con protección, 2 sin → señal 'sex' (1 sin, 2 con, 3 sin saber) */
export const SEX_FROM_HC: Record<number, number> = { 0: 3, 1: 2, 2: 1 };

/** Test LH, temperatura basal, flujo cervical y manchado entre reglas, como señales para afinar la predicción */
async function readSigns(granted: HcGranted, range: TimeRange): Promise<Sign[]> {
  const out: Sign[] = [];
  const day = (r: Record<string, unknown>) => dayKey(new Date(String(r.time)));
  if (can(granted, 'OvulationTest'))
    for (const r of await readAll('OvulationTest', range)) out.push({ date: day(r), kind: 'lh', value: Number(r.result) });
  if (can(granted, 'BasalBodyTemperature'))
    for (const r of await readAll('BasalBodyTemperature', range)) {
      const t = r.temperature as { inCelsius?: number; value?: number; unit?: string } | undefined;
      const c = t?.inCelsius ?? (t?.unit === 'fahrenheit' && t.value ? ((t.value - 32) * 5) / 9 : t?.value);
      if (c) out.push({ date: day(r), kind: 'bbt', value: Math.round(c * 100) / 100 });
    }
  if (can(granted, 'CervicalMucus'))
    for (const r of await readAll('CervicalMucus', range)) out.push({ date: day(r), kind: 'mucus', value: Number(r.appearance ?? 0) });
  if (can(granted, 'IntermenstrualBleeding'))
    for (const r of await readAll('IntermenstrualBleeding', range)) out.push({ date: day(r), kind: 'spotting', value: 1 });
  if (can(granted, 'SexualActivity'))
    for (const r of await readAll('SexualActivity', range)) out.push({ date: day(r), kind: 'sex', value: SEX_FROM_HC[Number(r.protectionUsed ?? 0)] ?? 3 });
  // varios del mismo día (un test positivo y otro negativo a la tarde): queda uno, sin perder el positivo
  return reduceSignsByDay(out);
}

/**
 * Lee toda la historia de Health Connect (lo que sincroniza Flo): reglas y señales del ciclo.
 * `prompt` en falso es la sincronización automática: no pide permisos, usa los que hay.
 */
export const syncHealthConnect = (prompt = true): Promise<HcResult> => {
  // una lectura que pide permisos no se conforma con la automática en curso (que no los pide): va después
  if (running && prompt && !runningPrompts) return running.then(() => syncHealthConnect(true), () => syncHealthConnect(true));
  if (!running) {
    runningPrompts = prompt;
    running = read(prompt).finally(() => (running = null));
  }
  return running;
};

/** Última sincronización del ciclo (fecha ISO en kv) */
export const CYCLE_SYNC_KEY = 'hc_last_sync';

/** Si ya hay una lectura en curso (p. ej. la automática al volver a la app), se espera esa */
let running: Promise<HcResult> | null = null;
let runningPrompts = false;

async function read(prompt: boolean): Promise<HcResult> {
  try {
    const r = await connect(PERMS, prompt);
    if ('reason' in r) return { ok: false, reason: r.reason };
    if (!can(r.granted, 'MenstruationFlow') && !can(r.granted, 'MenstruationPeriod')) return { ok: false, reason: 'denied' };

    const range = allTime();
    const fromPeriods: Period[] = [];
    const flowDays: string[] = [];

    if (can(r.granted, 'MenstruationPeriod')) {
      for (const rec of (await readAll('MenstruationPeriod', range)) as Record<string, string>[]) {
        // El tipo de la librería dice "time", pero en Android es un registro de intervalo
        const s = rec.startTime ?? rec.time;
        const e = rec.endTime ?? null;
        if (s) {
          const start = dayKey(new Date(s));
          // un período de largo 0 (fin = inicio) daba un fin el día anterior al inicio
          const end = e ? dayKey(new Date(new Date(e).getTime() - 1)) : null;
          fromPeriods.push({ start, end: end && end < start ? start : end });
        }
      }
    }
    if (can(r.granted, 'MenstruationFlow')) {
      // flow 0 = desconocido; igual cuenta como día con registro
      for (const rec of (await readAll('MenstruationFlow', range)) as { time: string }[]) flowDays.push(dayKey(new Date(rec.time)));
    }

    const merged = mergePeriods([...fromPeriods, ...groupFlowDays(flowDays)]);
    if (merged.length) periods.replaceFromHealthConnect(merged);
    const found = await readSigns(r.granted, range);
    signs.replace('hc', found);
    setKv(CYCLE_SYNC_KEY, new Date().toISOString());
    return { ok: true, periods: merged.length, flowDays: flowDays.length, signs: found.length, history: hasHistory(r.granted) };
  } catch (e) {
    return { ok: false, reason: 'error', message: e instanceof Error ? e.message : String(e) };
  }
}

/** Qué hay en Health Connect, por tipo y por app: sirve para saber si Flo está escribiendo algo */
export async function diagnoseHealthConnect(): Promise<HcDiagnosis> {
  try {
    const r = await connect(PERMS, true);
    if ('reason' in r) return { ok: false, reason: r.reason };
    const range = allTime();
    const types: HcTypeReport[] = [];
    for (const type of HC_TYPES) {
      if (!can(r.granted, type)) {
        types.push({ type, count: 0, origins: {}, denied: true });
        continue;
      }
      const records = (await readAll(type, range)) as { metadata?: { dataOrigin?: string } }[];
      types.push({ type, count: records.length, origins: countOrigins(records) });
    }
    return diagnose(types, hasHistory(r.granted));
  } catch (e) {
    return { ok: false, reason: 'error', message: e instanceof Error ? e.message : String(e) };
  }
}

/** Un registro de rem en Health Connect se identifica por el id del período (así se actualiza o se borra) */
const clientId = (id: string) => `rem-period-${id}`;

/**
 * Escribe (o actualiza) en Health Connect una regla anotada en rem. Sin permiso o sin fin todavía no hace nada:
 * Health Connect pide inicio y fin, así que se escribe al marcar "terminó".
 */
export async function writePeriod(id: string, start: string, end: string | null) {
  if (!end) return;
  try {
    const r = await connect(PERMS, false);
    if ('reason' in r || !can(r.granted, 'MenstruationPeriod', 'write')) return;
    const at = (k: string, endOfDay: boolean) => new Date(`${k}T${endOfDay ? '23:59:59' : '00:00:00'}`).toISOString();
    await insertRecords([
      {
        recordType: 'MenstruationPeriod',
        startTime: at(start, false),
        endTime: at(end, true),
        metadata: { clientRecordId: clientId(id), clientRecordVersion: Date.now(), recordingMethod: 3 },
      } as unknown as Parameters<typeof insertRecords>[0][number],
    ]);
  } catch {
    // escribir es un extra: si falla, lo anotado en rem queda igual
  }
}

/** Saca de Health Connect una regla de rem que se borró */
export async function removePeriod(id: string) {
  try {
    const r = await connect(PERMS, false);
    if ('reason' in r || !can(r.granted, 'MenstruationPeriod', 'write')) return;
    await deleteRecordsByUuids('MenstruationPeriod', [], [clientId(id)]);
  } catch {
    // ídem
  }
}

/** Las relaciones anotadas en rem un día: un registro por día (así se corrige o se borra) */
const sexClientId = (date: string) => `rem-sex-${date}`;

/**
 * Escribe (o borra, con null) en Health Connect las relaciones anotadas en rem un día (FAS-13/15): señal 'sex'
 * 1 sin protección, 2 con. Sin permiso no hace nada.
 */
export async function writeSex(date: string, value: number | null) {
  try {
    const r = await connect(PERMS, false);
    if ('reason' in r || !can(r.granted, 'SexualActivity', 'write')) return;
    if (!value) {
      await deleteRecordsByUuids('SexualActivity', [], [sexClientId(date)]);
      return;
    }
    await insertRecords([
      {
        recordType: 'SexualActivity',
        time: new Date(`${date}T12:00:00`).toISOString(),
        protectionUsed: value === 1 ? 2 : 1,
        metadata: { clientRecordId: sexClientId(date), clientRecordVersion: Date.now(), recordingMethod: 3 },
      } as unknown as Parameters<typeof insertRecords>[0][number],
    ]);
  } catch {
    // escribir es un extra: lo anotado en rem queda igual
  }
}
