export type HcResult =
  | { ok: true; periods: number; flowDays: number; signs: number; history: boolean }
  | { ok: false; reason: 'unavailable' | 'needs-update' | 'denied' | 'error'; message?: string };

/** Lo que hay en Health Connect para un tipo de registro: cuántos y qué apps los escribieron */
export interface HcTypeReport {
  type: HcRecordType;
  count: number;
  /** paquete → cantidad de registros */
  origins: Record<string, number>;
  /** sin permiso para leer este tipo */
  denied?: boolean;
}

export type HcDiagnosis =
  | { ok: true; history: boolean; types: HcTypeReport[]; fromFlo: boolean; floPeriods: boolean }
  | { ok: false; reason: 'unavailable' | 'needs-update' | 'error'; message?: string };

export const HC_TYPES = [
  'MenstruationPeriod',
  'MenstruationFlow',
  'IntermenstrualBleeding',
  'CervicalMucus',
  'OvulationTest',
  'BasalBodyTemperature',
] as const;
export type HcRecordType = (typeof HC_TYPES)[number];

export const FLO_PACKAGE = 'org.iggymedia.periodtracker';

/** Cuenta registros por app de origen */
export function countOrigins(records: { metadata?: { dataOrigin?: string } }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of records) {
    const o = r.metadata?.dataOrigin || 'desconocida';
    out[o] = (out[o] ?? 0) + 1;
  }
  return out;
}

/** Arma el diagnóstico a partir de lo leído por tipo */
export function diagnose(types: HcTypeReport[], history: boolean): Extract<HcDiagnosis, { ok: true }> {
  const isFlo = (o: string) => o === FLO_PACKAGE || o.includes('flo');
  const fromFlo = types.some((t) => Object.keys(t.origins).some(isFlo));
  const floPeriods = types
    .filter((t) => t.type === 'MenstruationPeriod' || t.type === 'MenstruationFlow')
    .some((t) => Object.keys(t.origins).some(isFlo));
  return { ok: true, history, types, fromFlo, floPeriods };
}

/** Qué tan fértil es un moco: 5 clara de huevo > 4 acuoso > 3 cremoso > 2 pegajoso > 1 seco; 0 desconocido y 6 inusual, nada */
const mucusRank = (v: number) => (v >= 1 && v <= 5 ? v : 0);

/**
 * Una señal por día y tipo (la base guarda una por `(día, tipo, fuente)` y antes ganaba la última leída):
 * LH positivo (1) si alguno del día lo fue, si no alto (2), si no el último; moco el más fértil; el resto, el último.
 */
export function reduceSignsByDay<T extends { date: string; kind: string; value: number }>(list: T[]): T[] {
  const out = new Map<string, T>();
  for (const s of list) {
    const key = `${s.date}|${s.kind}`;
    const prev = out.get(key);
    if (!prev) out.set(key, s);
    else if (s.kind === 'lh') {
      if (prev.value === 1) continue;
      if (s.value === 1 || s.value === 2 || prev.value !== 2) out.set(key, s);
    } else if (s.kind === 'mucus') {
      if (mucusRank(s.value) >= mucusRank(prev.value)) out.set(key, s);
    } else out.set(key, s);
  }
  return [...out.values()];
}
