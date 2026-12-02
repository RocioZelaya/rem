import { useEffect } from 'react';
import { AppState } from 'react-native';
import { getKv } from '@/db';
import { CYCLE_SYNC_KEY, syncHealthConnect } from '@/features/cycle/healthConnect';
import { syncWellness, WELLNESS_SYNC_KEY } from '@/features/gains/health';
import { t } from '@/i18n';

/** Cada cuánto se vuelve a leer Health Connect solo (al abrir rem o en la tarea de fondo) */
const EVERY_MS = 6 * 3600 * 1000;

const stale = (key: string) => {
  const at = getKv(key);
  return !at || Date.now() - new Date(at).getTime() > EVERY_MS;
};

/** Lo que no fue "sin permiso" ni "no disponible", sino un error de verdad (p. ej. HealthKit con el teléfono bloqueado) */
const failure = (where: string, r: { ok: boolean; reason?: string; message?: string }) =>
  !r.ok && r.reason === 'error' ? `${where}: ${r.message ?? t('cycle.autoSync.readError')}` : null;

/**
 * Lee Flo (ciclo) y Fitbit (gains) si pasaron más de 6 h. Nunca pide permisos: usa los que ya diste.
 * Si una lectura falla, la otra igual corre y después tira el error (la tarea de fondo lo anota en sync_errors).
 */
export async function syncIfStale() {
  const errors: string[] = [];
  if (stale(CYCLE_SYNC_KEY)) {
    const e = failure(t('cycle.autoSync.cycle'), await syncHealthConnect(false));
    if (e) errors.push(e);
  }
  if (stale(WELLNESS_SYNC_KEY)) {
    const e = failure(t('cycle.autoSync.body'), await syncWellness(false));
    if (e) errors.push(e);
  }
  if (errors.length) throw new Error(errors.join(' · '));
}

/** Al abrir rem y cada vez que vuelve a primer plano */
export function useHealthAutoSync() {
  useEffect(() => {
    syncIfStale().catch(() => {});
    const sub = AppState.addEventListener('change', (s) => s === 'active' && syncIfStale().catch(() => {}));
    return () => sub.remove();
  }, []);
}
