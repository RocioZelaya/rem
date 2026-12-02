import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { getKvJson, initDb, setKv } from '@/db';
import { plants } from '@/db/plants';
import { freshToken } from '@/features/brainrot/instagram';
import { syncIfStale } from '@/features/health/autoSync';
import { refreshWeather } from '@/features/plants/place';
import { igInBackground } from './igInbox';
import { rescheduleAll } from './scheduler';

/**
 * Sincronización con rem cerrada (SYN-01): Android corre esto cada tanto (como mínimo cada 15 min, cuando quiere).
 * No hay página escondida acá: Instagram se lee con un pedido común (igInbox.ts). X y las stories no se pueden.
 * La misma revisión de Instagram corre cada minuto con rem abierta (useNotifications) y con el servicio (SYN-03).
 */
export const SYNC_TASK = 'rem-sync';

/** El último error de cada parte de la sincronización (para saber por qué no llegó un aviso) */
export const SYNC_ERRORS = 'sync_errors';
export type SyncErrors = Partial<Record<'ig' | 'igToken' | 'health' | 'weather' | 'task',{ at: number; where: string; message: string }>>;

/** Corre una parte y anota su error (o lo borra si salió bien); no tira */
export async function noteErrors(part: keyof SyncErrors, where: string, run: () => Promise<unknown>) {
  const errors = getKvJson<SyncErrors>(SYNC_ERRORS, {});
  try {
    await run();
    // solo se escribe si había algo: cada escritura relee las consultas de la app
    if (errors[part]) setKv(SYNC_ERRORS, JSON.stringify({ ...getKvJson<SyncErrors>(SYNC_ERRORS, {}), [part]: undefined }));
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.warn(`Sincronización (${part}, ${where}): ${message}`);
    setKv(SYNC_ERRORS, JSON.stringify({ ...getKvJson<SyncErrors>(SYNC_ERRORS, {}), [part]: { at: Date.now(), where, message } }));
  }
}

let igRunning: Promise<void> | null = null;
/** La revisión de Instagram, desde donde sea (rem abierta, servicio, tarea de fondo); nunca dos a la vez */
export function checkIg(where: string): Promise<void> {
  igRunning ??= noteErrors('ig', where, igInBackground).finally(() => (igRunning = null));
  return igRunning;
}

/** Dónde corrió (solo para el diagnóstico de sync_errors, no se muestra) */
const BG = 'tarea de fondo'; // i18n-ok

TaskManager.defineTask(SYNC_TASK, async () => {
  try {
    await initDb();
    // cada parte por su lado: si una falla, las otras igual corren
    await checkIg(BG);
    await noteErrors('igToken', BG, freshToken);
    await noteErrors('health', BG, syncIfStale);
    if (plants.list().length) await noteErrors('weather', BG, refreshWeather);
    await rescheduleAll();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch (e) {
    await noteErrors('task', BG, () => Promise.reject(e)).catch(() => {});
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/** Se registra una vez (Android lo recuerda); cada 15 min como mínimo */
export async function registerSync() {
  try {
    if ((await BackgroundTask.getStatusAsync()) !== BackgroundTask.BackgroundTaskStatus.Available) return;
    if (!(await TaskManager.isTaskRegisteredAsync(SYNC_TASK))) await BackgroundTask.registerTaskAsync(SYNC_TASK, { minimumInterval: 15 });
  } catch (e) {
    console.warn('No se pudo registrar la sincronización en segundo plano', e);
  }
}
