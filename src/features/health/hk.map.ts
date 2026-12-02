/*
 * iOS (INT-09): HealthKit tiene otros tipos y otros valores que Health Connect. Acá se pasan las muestras de HealthKit
 * a la forma de los registros de Health Connect que ya leen el ciclo (cycle/healthConnect.ts) y gains (gains/health.ts),
 * así ese código es el mismo en las dos plataformas. Sin imports nativos: se prueba con jest.
 */

/** Lo mínimo de una muestra de HealthKit que se usa */
export interface HkSample {
  uuid?: string;
  startDate: Date | string;
  endDate: Date | string;
  /** categoría (flujo, moco, test, sueño) */
  value?: number;
  /** cantidad (temperatura, pulso) en la unidad pedida */
  quantity?: number;
  sourceRevision?: { source?: { bundleIdentifier?: string } };
  metadata?: Record<string, unknown>;
}

/** Tipos de Health Connect que usa rem → identificador de HealthKit */
export const HK_TYPES = {
  MenstruationFlow: 'HKCategoryTypeIdentifierMenstrualFlow',
  // HealthKit no tiene "período": la regla son días de flujo (el primero con HKMenstrualCycleStart)
  MenstruationPeriod: 'HKCategoryTypeIdentifierMenstrualFlow',
  IntermenstrualBleeding: 'HKCategoryTypeIdentifierIntermenstrualBleeding',
  CervicalMucus: 'HKCategoryTypeIdentifierCervicalMucusQuality',
  OvulationTest: 'HKCategoryTypeIdentifierOvulationTestResult',
  BasalBodyTemperature: 'HKQuantityTypeIdentifierBasalBodyTemperature',
  SleepSession: 'HKCategoryTypeIdentifierSleepAnalysis',
  Steps: 'HKQuantityTypeIdentifierStepCount',
  RestingHeartRate: 'HKQuantityTypeIdentifierRestingHeartRate',
  // Apple Watch (Series 8+): temperatura de muñeca durante el sueño, en °C absolutos
  SkinTemperature: 'HKQuantityTypeIdentifierAppleSleepingWristTemperature',
  // relaciones (FAS-15): la protección va en la metadata
  SexualActivity: 'HKCategoryTypeIdentifierSexualActivity',
} as const;
export type HcType = keyof typeof HK_TYPES;

export const isHcType = (t: string): t is HcType => t in HK_TYPES;

/** Los de cantidad, con la unidad en que se piden */
export const HK_UNITS: Partial<Record<HcType, string>> = {
  BasalBodyTemperature: 'degC',
  RestingHeartRate: 'count/min',
  SkinTemperature: 'degC',
  Steps: 'count',
};

const iso = (d: Date | string) => (typeof d === 'string' ? new Date(d) : d).toISOString();
const origin = (s: HkSample) => ({ dataOrigin: s.sourceRevision?.source?.bundleIdentifier ?? 'desconocida' });

/** HealthKit: 1 negativo, 2 pico de LH (positivo), 3 indeterminado, 4 pico de estrógeno → Health Connect: 1 positivo, 2 alto, 3 negativo, 0 no concluyente */
const OVULATION: Record<number, number> = { 1: 3, 2: 1, 3: 0, 4: 2 };

/** Sueño de HealthKit: 0 en la cama, 2 despierta; 1, 3, 4 y 5 son dormida (sin especificar, core, profundo, REM) */
const ASLEEP = new Set([1, 3, 4, 5]);
const FLOW_NONE = 5;
/** Flujo: HealthKit 1 sin especificar, 2 leve, 3 medio, 4 abundante → Health Connect 0, 1, 2, 3 */
const FLOW: Record<number, number> = { 1: 0, 2: 1, 3: 2, 4: 3 };
/** Despertares más cortos que esto son parte de la misma noche */
const SAME_NIGHT_GAP_MS = 3 * 3600_000;
/** Etapa "despierta" de Health Connect (gains/parse.ts la descuenta) */
const HC_AWAKE = 1;

/**
 * Las muestras de sueño de HealthKit vienen por tramo y a veces de varias fuentes a la vez (iPhone + Apple Watch):
 * se juntan los tramos dormida que se pisan, así cada minuto cuenta una sola vez. Los bloques separados por menos
 * de 3 h son la misma noche: una sesión con los huecos como etapas "despierta", así toda la noche cuenta para el día
 * en que te despertaste (antes un despertar a las 23:40 partía la noche en dos días).
 */
export function sleepSessions(samples: HkSample[]): { startTime: string; endTime: string; stages: { startTime: string; endTime: string; stage: number }[] }[] {
  const spans = samples
    .filter((s) => s.value != null && ASLEEP.has(s.value))
    .map((s) => [new Date(s.startDate).getTime(), new Date(s.endDate).getTime()] as [number, number])
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  const out: [number, number][] = [];
  for (const sp of spans) {
    const last = out[out.length - 1];
    if (last && sp[0] <= last[1]) last[1] = Math.max(last[1], sp[1]);
    else out.push([...sp]);
  }
  const at = (t: number) => new Date(t).toISOString();
  const sessions: { startTime: string; endTime: string; stages: { startTime: string; endTime: string; stage: number }[] }[] = [];
  let end = -Infinity;
  for (const [a, b] of out) {
    const cur = sessions[sessions.length - 1];
    if (cur && a - end < SAME_NIGHT_GAP_MS) {
      cur.stages.push({ startTime: at(end), endTime: at(a), stage: HC_AWAKE });
      cur.endTime = at(b);
    } else sessions.push({ startTime: at(a), endTime: at(b), stages: [] });
    end = b;
  }
  return sessions;
}

/**
 * La temperatura de muñeca viene en °C absolutos; gains y la predicción usan la variación (como Fitbit):
 * se resta la mediana de lo leído, que hace de "línea de base" igual que la app Salud.
 */
export function wristDeltas(samples: HkSample[]) {
  const vals = samples.map((s) => s.quantity).filter((q): q is number => typeof q === 'number' && q > 25 && q < 45);
  if (!vals.length) return [];
  const sorted = [...vals].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const base = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return samples
    .filter((s) => typeof s.quantity === 'number' && s.quantity > 25 && s.quantity < 45)
    .map((s) => ({
      endTime: iso(s.endDate),
      deltas: [{ delta: { inCelsius: Math.round(((s.quantity as number) - base) * 100) / 100 } }],
      metadata: origin(s),
    }));
}

/** Pasa las muestras de un tipo a los registros de Health Connect que espera el resto de rem */
export function toHcRecords(type: HcType, samples: HkSample[]): Record<string, unknown>[] {
  switch (type) {
    case 'MenstruationFlow':
      return samples.filter((s) => s.value !== FLOW_NONE).map((s) => ({ time: iso(s.startDate), flow: FLOW[s.value ?? 1] ?? 0, metadata: origin(s) }));
    case 'MenstruationPeriod':
      // se leen como días de flujo (MenstruationFlow): acá no se repiten
      return [];
    case 'IntermenstrualBleeding':
      return samples.map((s) => ({ time: iso(s.startDate), metadata: origin(s) }));
    case 'CervicalMucus':
      // mismos valores: 1 seco, 2 pegajoso, 3 cremoso, 4 acuoso, 5 clara de huevo
      return samples.map((s) => ({ time: iso(s.startDate), appearance: s.value ?? 0, metadata: origin(s) }));
    case 'OvulationTest':
      return samples.map((s) => ({ time: iso(s.startDate), result: OVULATION[s.value ?? 3] ?? 0, metadata: origin(s) }));
    case 'BasalBodyTemperature':
      return samples.map((s) => ({ time: iso(s.startDate), temperature: { inCelsius: s.quantity }, metadata: origin(s) }));
    case 'RestingHeartRate':
      return samples.map((s) => ({ time: iso(s.startDate), beatsPerMinute: s.quantity, metadata: origin(s) }));
    case 'SleepSession':
      return sleepSessions(samples);
    case 'SkinTemperature':
      return wristDeltas(samples);
    case 'Steps':
      // los pasos se leen sumados por día (aggregateGroupByPeriod)
      return [];
    case 'SexualActivity':
      // HKSexualActivityProtectionUsed true/false → protectionUsed de Health Connect 1 con, 2 sin, 0 sin saber
      return samples.map((s) => {
        const p = s.metadata?.HKSexualActivityProtectionUsed;
        return { time: iso(s.startDate), protectionUsed: p === true || p === 1 ? 1 : p === false || p === 0 ? 2 : 0, metadata: origin(s) };
      });
  }
}

/** Una muestra por día de la regla (HealthKit no tiene intervalos de menstruación); el primero marca el inicio */
export function periodDays(start: string, end: string): { day: string; first: boolean }[] {
  const out: { day: string; first: boolean }[] = [];
  const d = new Date(`${start}T12:00:00`);
  const last = new Date(`${end}T12:00:00`);
  for (let i = 0; d <= last && i < 60; i++) {
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    out.push({ day, first: i === 0 });
    d.setDate(d.getDate() + 1);
  }
  return out;
}
