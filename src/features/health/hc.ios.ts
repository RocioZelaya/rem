import {
  authorizationStatusFor,
  deleteObjects,
  getRequestStatusForAuthorization,
  isHealthDataAvailable,
  queryCategorySamples,
  queryQuantitySamples,
  queryStatisticsCollectionForQuantity,
  requestAuthorization,
  saveCategorySample,
} from '@kingstinct/react-native-healthkit';
import { Linking } from 'react-native';
import { t } from '@/i18n';
import { HK_TYPES, HK_UNITS, isHcType, periodDays, toHcRecords, type HcType, type HkSample } from './hk.map';

/**
 * iOS (INT-09): la misma interfaz que `hc.ts` (Health Connect), pero sobre Apple Salud (HealthKit).
 * El ciclo y gains piden los tipos de Health Connect y reciben registros con esa forma (ver hk.map.ts).
 */

export type HcAccess = { accessType: 'read' | 'write'; recordType: string };
export type HcGranted = { accessType: 'read' | 'write'; recordType: string }[];
export type HcUnavailable = 'unavailable' | 'needs-update';

export const HC_REASONS = {
  get unavailable() {
    return t('cycle.hc.ios.unavailable');
  },
  get 'needs-update'() {
    return t('cycle.hc.ios.needsUpdate');
  },
  get error() {
    return t('cycle.hc.ios.error');
  },
};

/** Lo que escribe rem: al leer se ignora para no contarlo dos veces */
const OWN_BUNDLE = 'app.rem.personal';
/** Clave propia en la metadata de las muestras que escribe rem (así se actualizan o se borran) */
const REM_KEY = 'rem_period';
/** HealthKit no limita el historial: siempre "con historial" */
const HISTORY: HcGranted[number] = { accessType: 'read', recordType: 'ReadHealthDataHistory' };

type Id = Parameters<typeof authorizationStatusFor>[0];
type WriteId = NonNullable<Parameters<typeof requestAuthorization>[0]['toShare']>[number];

export const can = (granted: HcGranted, recordType: string, accessType: HcAccess['accessType'] = 'read') =>
  granted.some((g) => g.recordType === recordType && g.accessType === accessType);

export const hasHistory = (granted: HcGranted) => can(granted, HISTORY.recordType);

const hcTypes = (perms: HcAccess[], access: HcAccess['accessType']) =>
  perms.filter((p) => p.accessType === access && isHcType(p.recordType)).map((p) => p.recordType as HcType);

/**
 * Pide los permisos que falten (si `prompt`). HealthKit no dice si se dio permiso de lectura (privacidad de Apple):
 * si ya se preguntó, se lee y lo negado vuelve vacío. La escritura sí se sabe.
 */
export async function connect(perms: HcAccess[], prompt: boolean): Promise<{ granted: HcGranted } | { reason: HcUnavailable }> {
  if (!isHealthDataAvailable()) return { reason: 'unavailable' };
  const read = hcTypes(perms, 'read');
  const write = hcTypes(perms, 'write');
  const ask = {
    toRead: [...new Set(read.map((t) => HK_TYPES[t]))] as Id[],
    toShare: [...new Set(write.map((t) => HK_TYPES[t]))] as WriteId[],
  };
  // 1 = shouldRequest: hay tipos por los que todavía no se preguntó
  let pending = (await getRequestStatusForAuthorization(ask)) === 1;
  if (pending && prompt) {
    await requestAuthorization(ask);
    pending = (await getRequestStatusForAuthorization(ask)) === 1;
  }
  const granted: HcGranted = [HISTORY];
  // si falta preguntar por algún tipo (p. ej. uno nuevo, como las relaciones), se mira de a uno: los ya preguntados se leen igual
  const asked = async (t: HcType) => !pending || (await getRequestStatusForAuthorization({ toRead: [HK_TYPES[t] as Id], toShare: [] })) !== 1;
  for (const t of read) if (await asked(t)) granted.push({ accessType: 'read', recordType: t });
  // 2 = sharingAuthorized
  for (const t of write) if (authorizationStatusFor(HK_TYPES[t] as Id) === 2) granted.push({ accessType: 'write', recordType: t });
  return { granted };
}

export type TimeRange = { operator: 'between'; startTime: string; endTime: string };

export const allTime = (): TimeRange => ({ operator: 'between', startTime: new Date('2010-01-01T00:00:00Z').toISOString(), endTime: new Date().toISOString() });

export const lastDays = (days: number): TimeRange => ({
  operator: 'between',
  startTime: new Date(Date.now() - days * 86400000).toISOString(),
  endTime: new Date().toISOString(),
});

const dateFilter = (r: TimeRange) => ({ date: { startDate: new Date(r.startTime), endDate: new Date(r.endTime) } });

/** Todas las muestras de un tipo, sin las que escribió rem, con la forma de Health Connect */
export async function readAll(type: string, range: TimeRange): Promise<Record<string, unknown>[]> {
  if (!isHcType(type) || type === 'MenstruationPeriod' || type === 'Steps') return [];
  const id = HK_TYPES[type];
  const unit = HK_UNITS[type];
  const opts = { filter: dateFilter(range), limit: 0, ascending: true };
  const raw = (
    unit
      ? await queryQuantitySamples(id as Parameters<typeof queryQuantitySamples>[0], { ...opts, unit })
      : await queryCategorySamples(id as Parameters<typeof queryCategorySamples>[0], opts)
  ) as unknown as HkSample[];
  return toHcRecords(
    type,
    raw.filter((s) => s.sourceRevision?.source?.bundleIdentifier !== OWN_BUNDLE),
  );
}

/** Solo lo que usa gains: pasos sumados por día (HealthKit no cuenta dos veces iPhone + Apple Watch) */
export async function aggregateGroupByPeriod(req: {
  recordType: string;
  timeRangeFilter: TimeRange;
  timeRangeSlicer: { period: string; length: number };
}): Promise<{ result: Record<string, number>; startTime: string }[]> {
  if (req.recordType !== 'Steps') return [];
  const start = new Date(req.timeRangeFilter.startTime);
  const res = await queryStatisticsCollectionForQuantity('HKQuantityTypeIdentifierStepCount', ['cumulativeSum'], start, { day: req.timeRangeSlicer.length || 1 }, {
    filter: dateFilter(req.timeRangeFilter),
    unit: 'count',
  });
  return res
    .filter((d) => d.startDate)
    .map((d) => ({ result: { COUNT_TOTAL: d.sumQuantity?.quantity ?? 0 }, startTime: new Date(d.startDate as Date).toISOString() }));
}

const localDay = (isoTime: string) => {
  const d = new Date(isoTime);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const ownFilter = (clientId: string) => ({ metadata: { withMetadataKey: REM_KEY, operatorType: 4 /* equalTo */, value: clientId } });

/** Borra las muestras de rem de esa regla (o de las relaciones de ese día) */
export async function deleteRecordsByUuids(type: string, _uuids: string[], clientIds: string[]) {
  const id = (type === 'SexualActivity' ? HK_TYPES.SexualActivity : 'HKCategoryTypeIdentifierMenstrualFlow') as Parameters<typeof deleteObjects>[0];
  for (const c of clientIds) await deleteObjects(id, ownFilter(c) as Parameters<typeof deleteObjects>[1]);
}

/**
 * Escribe una regla de rem: un día de flujo por cada día (el primero con "inicio del ciclo"), con el id del período
 * en la metadata. Antes se borra la versión anterior, así corregirla no deja días de más.
 */
export async function insertRecords(records: unknown[]): Promise<string[]> {
  for (const r of records as {
    recordType?: string;
    startTime: string;
    endTime: string;
    time?: string;
    protectionUsed?: number;
    metadata?: { clientRecordId?: string };
  }[]) {
    if (r.recordType === 'SexualActivity' && r.time && r.metadata?.clientRecordId) {
      // relaciones: una muestra por día con la protección en la metadata (antes se borra la anterior de ese día)
      await deleteRecordsByUuids('SexualActivity', [], [r.metadata.clientRecordId]).catch(() => {});
      const at = new Date(r.time);
      const meta: Record<string, unknown> = { [REM_KEY]: r.metadata.clientRecordId };
      if (r.protectionUsed) meta.HKSexualActivityProtectionUsed = r.protectionUsed === 1;
      await saveCategorySample('HKCategoryTypeIdentifierSexualActivity', 0, at, at, meta as Parameters<typeof saveCategorySample>[4]);
      continue;
    }
    if (r.recordType !== 'MenstruationPeriod') continue;
    const id = r.metadata?.clientRecordId;
    if (!id) continue;
    // si no había nada que borrar, HealthKit puede dar error: igual se escribe la regla
    await deleteRecordsByUuids('MenstruationPeriod', [], [id]).catch(() => {});
    for (const { day, first } of periodDays(localDay(r.startTime), localDay(r.endTime))) {
      const at = new Date(`${day}T00:00:00`);
      await saveCategorySample('HKCategoryTypeIdentifierMenstrualFlow', 1 /* sin especificar */, at, at, {
        HKMenstrualCycleStart: first,
        [REM_KEY]: id,
      } as Parameters<typeof saveCategorySample>[4]);
    }
  }
  return [];
}

/** Abre la app Salud (los permisos de rem están en Salud › perfil › Apps) */
export function openHealthConnectSettings() {
  Linking.openURL('x-apple-health://').catch(() => Linking.openSettings());
}
