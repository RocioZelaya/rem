import {
  aggregateGroupByPeriod,
  deleteRecordsByUuids,
  getGrantedPermissions,
  getSdkStatus,
  initialize,
  insertRecords,
  openHealthConnectSettings,
  readRecords,
  requestPermission,
  SdkAvailabilityStatus,
} from 'react-native-health-connect';
import { t } from '@/i18n';
import { getKv, setKv } from '@/db';

/**
 * Acceso común a Health Connect (lo usan el ciclo y gains): permisos, lectura paginada y escritura.
 * Flo y Fitbit escriben ahí; rem lee y, para la menstruación, también escribe.
 */

export type HcAccess = { accessType: 'read' | 'write'; recordType: string };
export type HcGranted = Awaited<ReturnType<typeof getGrantedPermissions>>;
export type HcUnavailable = 'unavailable' | 'needs-update';

/** Por qué no se pudo leer, para los avisos (`denied` cambia según qué se pidió) */
export const HC_REASONS = {
  get unavailable() {
    return t('cycle.hc.android.unavailable');
  },
  get 'needs-update'() {
    return t('cycle.hc.android.needsUpdate');
  },
  get error() {
    return t('cycle.hc.android.error');
  },
};

/** Lo que escribe rem: al leer se ignora para no contarlo dos veces */
const OWN_PACKAGE = 'app.rem.personal';

/**
 * Sin el permiso de historial, Health Connect solo deja leer lo de los 30 días anteriores
 * al primer permiso: por eso antes no aparecían las reglas viejas que mandó Flo.
 */
const HISTORY = { accessType: 'read', recordType: 'ReadHealthDataHistory' } as const;
/** Leer con rem cerrada (la sincronización en segundo plano, SYN-01) */
const BACKGROUND = { accessType: 'read', recordType: 'BackgroundAccessPermission' } as const;
const BACKGROUND_ASKED = 'hc_background_asked';
const HISTORY_ASKED = 'hc_history_asked';

export const can = (granted: HcGranted, recordType: string, accessType: HcAccess['accessType'] = 'read') =>
  granted.some((g) => 'recordType' in g && g.recordType === recordType && g.accessType === accessType);

export const hasHistory = (granted: HcGranted) => can(granted, HISTORY.recordType);

/**
 * Prepara el SDK y, si `prompt`, pide los permisos que falten (el historial una sola vez: si lo rechaza no se insiste).
 * Sin `prompt` (sincronización automática) nunca muestra nada: usa lo que ya está otorgado.
 */
export async function connect(perms: HcAccess[], prompt: boolean): Promise<{ granted: HcGranted } | { reason: HcUnavailable }> {
  const status = await getSdkStatus();
  if (status === SdkAvailabilityStatus.SDK_UNAVAILABLE) return { reason: 'unavailable' };
  if (status === SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) return { reason: 'needs-update' };
  await initialize();
  let granted = await getGrantedPermissions();
  if (!prompt) return { granted };
  const missing = perms.some((p) => !can(granted, p.recordType, p.accessType));
  const askHistory = !hasHistory(granted) && getKv(HISTORY_ASKED) !== '1';
  const askBackground = !can(granted, BACKGROUND.recordType) && getKv(BACKGROUND_ASKED) !== '1';
  if (missing || askHistory || askBackground) {
    setKv(HISTORY_ASKED, '1');
    setKv(BACKGROUND_ASKED, '1');
    await requestPermission([...perms, HISTORY, BACKGROUND] as Parameters<typeof requestPermission>[0]);
    granted = await getGrantedPermissions();
  }
  return { granted };
}

export type TimeRange = { operator: 'between'; startTime: string; endTime: string };

/** Todo lo que haya: Health Connect existe desde 2022, pero las apps pueden haber cargado historia más vieja */
export const allTime = (): TimeRange => ({ operator: 'between', startTime: new Date('2010-01-01T00:00:00Z').toISOString(), endTime: new Date().toISOString() });

/** Los últimos `days` días hasta ahora */
export const lastDays = (days: number): TimeRange => ({
  operator: 'between',
  startTime: new Date(Date.now() - days * 86400000).toISOString(),
  endTime: new Date().toISOString(),
});

/** Lee todas las páginas de un tipo de registro, sin lo que escribió rem */
export async function readAll(type: string, timeRangeFilter: TimeRange) {
  const out: Record<string, unknown>[] = [];
  let token: string | undefined;
  do {
    const res: { records: unknown[]; pageToken?: string } = await readRecords(type as Parameters<typeof readRecords>[0], { timeRangeFilter, pageToken: token });
    for (const r of res.records as Record<string, unknown>[])
      if ((r.metadata as { dataOrigin?: string } | undefined)?.dataOrigin !== OWN_PACKAGE) out.push(r);
    token = res.pageToken || undefined;
  } while (token);
  return out;
}

export { aggregateGroupByPeriod, deleteRecordsByUuids, insertRecords, openHealthConnectSettings };
