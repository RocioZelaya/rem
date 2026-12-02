import { decimal, msg, t } from '@/i18n';
import { floSymptomLabel } from './floExport';
import type { Sign } from './predict';

/*
 * Registro de síntomas por día (FAS-14). Las claves son las subcategorías del export de Flo, así lo anotado en rem
 * cuenta igual que lo importado ("lo que solés sentir", FAS-03). Moco, test y temperatura van como señales (FAS-10).
 */

/** Dolor y cuerpo (category 'Symptom' de Flo) */
export const BODY_KEYS = [
  'Cramps',
  'AbdominalPain',
  'DrawingPain',
  'Headache',
  'BackAche',
  'TenderBreasts',
  'Bloating',
  'Acne',
  'Nausea',
  'Fatigue',
  'Insomnia',
  'IncreasedAppetite',
  'Cravings',
  'Constipation',
  'Diarrhea',
  'VaginalItching',
] as const;

/** Ánimo y energía (category 'Mood' de Flo, más los de energía) */
export const MOOD_KEYS = [
  'FeelGood',
  'Happy',
  'Calm',
  'Energetic',
  'Playful',
  'LowEnergy',
  'Sad',
  'Depressed',
  'Anxious',
  'Irritated',
  'Angry',
  'Swings',
  'Confused',
  'FeelingGuilty',
  'VerySelfCritical',
] as const;

/** Flujo (category 'Fluid' de Flo): uno solo por día. Bloody = manchado; el resto, moco con el valor de FAS-10 */
export const FLUID: Record<FluidKey, { kind: 'spotting' | 'mucus'; value: number }> = {
  Bloody: { kind: 'spotting', value: 1 },
  Dry: { kind: 'mucus', value: 1 },
  Sticky: { kind: 'mucus', value: 2 },
  Creamy: { kind: 'mucus', value: 3 },
  Watery: { kind: 'mucus', value: 4 },
  Eggwhite: { kind: 'mucus', value: 5 },
};
export type FluidKey = 'Bloody' | 'Dry' | 'Sticky' | 'Creamy' | 'Watery' | 'Eggwhite';
export const FLUID_KEYS = Object.keys(FLUID) as FluidKey[];

/** Test de ovulación: valor de la señal 'lh' (1 positivo, 2 alto, 3 negativo) */
export const LH_TEST: Record<LhKey, number> = { positive: 1, negative: 3, high: 2 };
export type LhKey = 'positive' | 'negative' | 'high';
export const LH_KEYS = Object.keys(LH_TEST) as LhKey[];

/**
 * Relaciones (category 'Sex' de Flo, nombres reales del export). Sin protección y con protección también van como
 * señal 'sex' (1 sin, 2 con; 3 = protección desconocida, de Health Connect) para el aviso de riesgo (FAS-16).
 */
export const SEX_KEYS = ['SexUnprotected', 'SexProtected', 'Masturbation', 'HighDrive', 'LowDrive'] as const;
/** Test de embarazo: uno solo por día; señal 'preg' (1 positivo, 2 negativo). Nombres estilo Flo (no aparecen en el export) */
export const PREG_TEST: Record<PregKey, number> = { PregnancyTestPositive: 1, PregnancyTestNegative: 2 };
export type PregKey = 'PregnancyTestPositive' | 'PregnancyTestNegative';
export const PREG_KEYS = Object.keys(PREG_TEST) as PregKey[];
/** Anticonceptivos (estilo Flo): bits de la señal 'pill' que trae el export */
export const PILL: Record<string, number> = { PillTaken: 1, PillMissed: 2, EmergencyContraception: 4 };
export const PILL_KEYS = Object.keys(PILL);
/**
 * Alteraciones (category 'Disturber' de Flo: Alcohol y Travel son reales; el resto estilo Flo). Van en una sola señal
 * 'alter' por día con un bit por cada una (la tabla guarda una señal por día y tipo).
 */
export const ALTER: Record<string, number> = { Alcohol: 1, Stress: 2, Travel: 4, DiseaseOrInjury: 8, LackOfSleep: 16 };
export const ALTER_KEYS = Object.keys(ALTER);
/** Lo de estos grupos no es un síntoma: no entra en "lo que solés sentir" (FAS-03), salvo la libido */
const NOT_SYMPTOMS = new Set<string>([...SEX_KEYS, ...PREG_KEYS, ...PILL_KEYS, ...ALTER_KEYS].filter((k) => k !== 'HighDrive' && k !== 'LowDrive'));
export const isSymptomKey = (key: string) => !NOT_SYMPTOMS.has(key);

/** Claves de un bitmask ('alter', 'pill') */
export const bitsToKeys = (map: Record<string, number>, value: number) => Object.keys(map).filter((k) => (value & map[k]) !== 0);
const keysToBits = (map: Record<string, number>, keys: string[]) => keys.reduce((a, k) => a | (map[k] ?? 0), 0);

/** Rango de temperatura basal que acepta (el mismo que usa la predicción) */
const BBT_MIN = 34;
const BBT_MAX = 39;

export interface DayLog {
  /** síntomas, ánimo, relaciones, anticonceptivos y alteraciones (claves de Flo) */
  keys: string[];
  /** test de embarazo (también se guarda como clave) */
  preg: PregKey | null;
  fluid: FluidKey | null;
  lh: LhKey | null;
  /** temperatura basal en °C */
  bbt: number | null;
}

export const emptyLog = (): DayLog => ({ keys: [], preg: null, fluid: null, lh: null, bbt: null });

/** Lo guardado (claves + señales manuales) → lo que muestra la sheet */
export function fromStored(keys: string[], signs: Sign[]): DayLog {
  const log: DayLog = { ...emptyLog(), keys: keys.filter((k) => !(PREG_KEYS as string[]).includes(k)) };
  log.preg = PREG_KEYS.find((k) => keys.includes(k)) ?? null;
  for (const s of signs) {
    if (s.kind === 'spotting') log.fluid = 'Bloody';
    else if (s.kind === 'mucus' && !log.fluid) log.fluid = FLUID_KEYS.find((k) => FLUID[k].kind === 'mucus' && FLUID[k].value === s.value) ?? null;
    else if (s.kind === 'lh') log.lh = LH_KEYS.find((k) => LH_TEST[k] === s.value) ?? null;
    else if (s.kind === 'bbt') log.bbt = s.value;
  }
  return log;
}

/** Las claves que se guardan en `symptom_logs` (con el test de embarazo) */
export const storedKeys = (log: DayLog) => (log.preg ? [...log.keys, log.preg] : log.keys);

/** Señal 'sex' de un día: sin protección gana (es la que cuenta para el riesgo) */
export const sexValue = (keys: string[]) => (keys.includes('SexUnprotected') ? 1 : keys.includes('SexProtected') ? 2 : null);

/** Las señales manuales de un día: moco o manchado, test, temperatura, relaciones, test de embarazo y alteraciones */
export function toSigns(date: string, log: DayLog): Sign[] {
  const out: Sign[] = [];
  const sex = sexValue(log.keys);
  if (sex) out.push({ date, kind: 'sex', value: sex });
  if (log.preg) out.push({ date, kind: 'preg', value: PREG_TEST[log.preg] });
  const alter = keysToBits(ALTER, log.keys);
  if (alter) out.push({ date, kind: 'alter', value: alter });
  if (log.fluid) out.push({ date, ...FLUID[log.fluid] });
  if (log.lh) out.push({ date, kind: 'lh', value: LH_TEST[log.lh] });
  if (log.bbt != null) out.push({ date, kind: 'bbt', value: log.bbt });
  return out;
}

/**
 * Temperatura escrita en el formato del idioma ("36,6" o "36.6"). '' = sin temperatura (null);
 * fuera de rango o ilegible = undefined (no se puede guardar).
 */
export function parseTemp(text: string): number | null | undefined {
  const s = text.trim().replace(',', '.').replace(/\s*°?\s*c?$/i, '');
  if (!s) return null;
  if (!/^\d{2}(\.\d{1,2})?$/.test(s)) return undefined;
  const n = Number(s);
  return n > BBT_MIN && n < BBT_MAX ? n : undefined;
}

export const formatTemp = (n: number) => decimal(n, Math.round(n * 100) % 10 ? 2 : 1);

/** Nombre corto en un chip: sin el "ánimo: " de "lo que solés sentir" (el grupo ya lo dice) */
export const chipLabel = (key: string) => {
  const extra = (msg().cycle.symptoms.extra as Record<string, string>)[key];
  return extra ?? floSymptomLabel(key).replace(msg().cycle.symptoms.moodPrefix, '');
};

/** Renglón legible de una clave que no es síntoma: "relaciones sin protección" (en el chip alcanza con "sin protección") */
const lineLabel = (key: string) => (msg().cycle.symptoms.lines as Record<string, string>)[key] ?? chipLabel(key);

/** Lo anotado que no es síntoma (relaciones, test de embarazo, anticonceptivos, alteraciones), legible */
export function extraLabels(log: DayLog): string[] {
  const out = log.keys.filter((k) => !isSymptomKey(k)).map(lineLabel);
  if (log.preg) out.push(t('cycle.symptoms.pregLine', { value: t(`cycle.symptoms.preg.${log.preg}`) }));
  return out;
}

/**
 * Todo lo anotado un día, legible: "cólicos, sensible, moco: clara de huevo, test: positivo, 36,6 °C" y, salvo
 * `symptomsOnly`, después relaciones, test de embarazo, anticonceptivos y alteraciones.
 */
export function logLabels(log: DayLog, symptomsOnly = false): string[] {
  const out = log.keys.filter(isSymptomKey).map(chipLabel);
  if (log.fluid) out.push(log.fluid === 'Bloody' ? t('cycle.symptoms.fluid.Bloody') : t('cycle.symptoms.mucusLine', { value: t(`cycle.symptoms.fluid.${log.fluid}`) }));
  if (log.lh) out.push(t('cycle.symptoms.testLine', { value: t(`cycle.symptoms.test.${log.lh}`) }));
  if (log.bbt != null) out.push(t('cycle.symptoms.tempLine', { value: formatTemp(log.bbt) }));
  return symptomsOnly ? out : [...out, ...extraLabels(log)];
}

export const isEmpty = (log: DayLog) => !log.keys.length && !log.preg && !log.fluid && !log.lh && log.bbt == null;

/**
 * Lo que vino de afuera un día (Flo o Health Connect) y que no es síntoma: relaciones, test de embarazo, anticonceptivos
 * y alteraciones, legible para la sheet del día (CAL-06). Lo anotado en rem ya lo dice `logLabels`.
 */
export function signLabels(list: Sign[]): string[] {
  const out: string[] = [];
  for (const s of list) {
    if (s.kind === 'sex') out.push(lineLabel(s.value === 1 ? 'SexUnprotected' : s.value === 2 ? 'SexProtected' : 'Sex'));
    else if (s.kind === 'preg') out.push(t('cycle.symptoms.pregLine', { value: t(`cycle.symptoms.preg.${s.value === 1 ? 'PregnancyTestPositive' : 'PregnancyTestNegative'}`) }));
    else if (s.kind === 'pill') out.push(...bitsToKeys(PILL, s.value).map(lineLabel));
    else if (s.kind === 'alter') out.push(...bitsToKeys(ALTER, s.value).map(lineLabel));
  }
  return out;
}
