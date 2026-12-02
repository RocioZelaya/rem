import { addDaysKey, diffDays } from '@/lib/dates';
import type { PhaseKey } from '@/theme/tokens';

export interface Period {
  start: string;
  end: string | null;
}

export interface Prediction {
  status: 'none' | 'estimated' | 'ok';
  lastStart: string;
  cycleLength: number;
  periodLength: number;
  /** Próximo inicio esperado (>= hoy salvo atraso) */
  nextPeriod: string;
  ovulation: string;
  fertileStart: string;
  fertileEnd: string;
  /** Día del ciclo actual, 1 = primer día de la regla */
  dayOfCycle: number;
  /** Días hasta la próxima regla; negativo = atraso */
  daysUntilNext: number;
  /** Desde dónde se proyectan los ciclos que vienen: la próxima esperada o, si está atrasada, hoy (como si llegara hoy) */
  projectedNext: string;
  currentPhase: PhaseKey;
  /** Lútea personal (días entre ovulación y regla); 14 si no hay señales */
  luteal: number;
  /** Desvío del largo del ciclo, para mostrar la próxima como rango */
  cycleSd: number;
  nextEarliest: string;
  nextLatest: string;
  /** Ciclos con ovulación detectada por señales (test LH, temperatura, flujo) */
  ovulationsDetected: number;
  /** Días de la regla actual: lo anotado si ya terminó; si no, el promedio (la fase menstrual sale de acá) */
  currentPeriodLength: number;
  /** día (0-based desde el inicio de la regla actual) de la ovulación detectada en este ciclo; null si es estimada */
  ovulationDay: number | null;
  /** Test de embarazo positivo en este ciclo (sin uno negativo después): la predicción de la regla queda en pausa (FAS-16) */
  paused: string | null;
}

/** Señales que no son la regla, de Health Connect (lo que Flo y otras apps escriben) */
export interface Sign {
  date: string;
  kind: 'lh' | 'bbt' | 'skin' | 'mucus' | 'spotting' | 'sex' | 'preg' | 'alter' | 'pill';
  /**
   * lh: 1 positivo, 2 alto, 3 negativo · bbt: °C · skin: variación nocturna en °C (Fitbit) · mucus: 5 = clara de huevo ·
   * sex: 1 sin protección, 2 con, 3 sin saber · preg: test de embarazo 1 positivo, 2 negativo ·
   * alter / pill: bits (ver symptoms.ts)
   */
  value: number;
}

/** Una regla sin fin cuenta como en curso hasta 12 días (FAS-12) */
const OPEN_PERIOD_DAYS = 12;
const DEFAULT_CYCLE = 28;
const DEFAULT_PERIOD = 5;
const LUTEAL = 14;
const LH_POSITIVE = 1;
const MUCUS_EGG_WHITE = 5;
const MAX_CYCLES = 6;

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Agrupa días sueltos de flujo (Health Connect) en períodos: un hueco de hasta 2 días sigue siendo el mismo período */
export function groupFlowDays(days: string[], maxGap = 2): Period[] {
  const sorted = [...new Set(days)].sort();
  const out: Period[] = [];
  for (const d of sorted) {
    const cur = out[out.length - 1];
    if (cur && diffDays(d, cur.end ?? cur.start) <= maxGap + 1) cur.end = d;
    else out.push({ start: d, end: d });
  }
  return out;
}

/** Une períodos que se solapan o tocan (p. ej. uno de Health Connect y uno manual del mismo mes) */
export function mergePeriods(list: Period[]): Period[] {
  const sorted = [...list].sort((a, b) => a.start.localeCompare(b.start));
  const out: Period[] = [];
  for (const p of sorted) {
    const cur = out[out.length - 1];
    if (cur && diffDays(p.start, cur.end ?? cur.start) <= 3) {
      const end = [cur.end, p.end].filter(Boolean).sort().pop() ?? null;
      cur.end = end;
    } else out.push({ ...p });
  }
  return out;
}

function phaseForDay(day: number, cycleLength: number, periodLength: number, luteal = LUTEAL, ovDay?: number): PhaseKey {
  // day es 0-based desde el inicio de la regla; ovDay, el día de la ovulación detectada en ese ciclo (si la hay)
  const ov = ovDay ?? cycleLength - luteal;
  if (day < periodLength) return 'menstrual';
  if (day >= ov - 1 && day <= ov + 1) return 'ovular';
  if (day < ov - 1) return 'folicular';
  return 'lutea';
}

/**
 * Suba sostenida de temperatura (regla 3 sobre 6): tres días seguidos por encima de los seis anteriores.
 * Devuelve el día anterior a la suba (la ovulación).
 */
function thermalShift(byDay: Map<string, number>): string | null {
  const temps = [...byDay.entries()];
  for (let i = 6; i + 2 < temps.length; i++) {
    const cover = Math.max(...temps.slice(i - 6, i).map(([, t]) => t));
    const highs = temps.slice(i, i + 3);
    const consecutive = diffDays(highs[2][0], highs[0][0]) === 2;
    if (consecutive && highs.every(([, t]) => t >= cover + 0.1) && highs[2][1] >= cover + 0.2) return addDaysKey(highs[0][0], -1);
  }
  return null;
}

/** Una temperatura por día (la última del día) de las señales de un tipo, dentro de un rango posible */
function dailyTemps(signs: Sign[], kind: 'bbt' | 'skin', min: number, max: number) {
  const byDay = new Map<string, number>();
  for (const s of signs) if (s.kind === kind && s.value > min && s.value < max) byDay.set(s.date, s.value);
  return byDay;
}

/**
 * Día de ovulación dentro de un ciclo [start, end), por orden de confianza:
 * test LH positivo (al día siguiente), suba de temperatura basal, suba de la temperatura de la piel de noche
 * (Fitbit; misma regla sobre la variación) o último día de flujo tipo clara de huevo.
 */
export function detectOvulation(signs: Sign[], start: string, end: string): string | null {
  const inCycle = signs.filter((s) => s.date >= start && s.date < end).sort((a, b) => (a.date < b.date ? -1 : 1));

  const lh = inCycle.find((s) => s.kind === 'lh' && s.value === LH_POSITIVE);
  if (lh) return addDaysKey(lh.date, 1);

  const shift = thermalShift(dailyTemps(inCycle, 'bbt', 34, 39)) ?? thermalShift(dailyTemps(inCycle, 'skin', -3, 3));
  if (shift) return shift;

  const egg = inCycle.filter((s) => s.kind === 'mucus' && s.value === MUCUS_EGG_WHITE);
  if (egg.length) return egg[egg.length - 1].date;
  return null;
}

/** Promedio que pesa más los ciclos recientes (el último pesa n, el primero 1) */
export function weightedMean(xs: number[]): number {
  const w = xs.map((_, i) => i + 1);
  return xs.reduce((a, x, i) => a + x * w[i], 0) / w.reduce((a, b) => a + b, 0);
}

const sd = (xs: number[]) => {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};

export function predict(input: Period[], today: string, signs: Sign[] = []): Prediction | null {
  const list = mergePeriods(input).filter((p) => p.start <= today);
  if (list.length === 0) return null;

  const lengths: number[] = [];
  const lutealDays: number[] = [];
  for (let i = 1; i < list.length; i++) {
    const len = diffDays(list[i].start, list[i - 1].start);
    if (len < 21 || len > 45) continue;
    lengths.push(len);
    const ov = detectOvulation(signs, list[i - 1].start, list[i].start);
    if (ov) {
      const l = diffDays(list[i].start, ov);
      if (l >= 10 && l <= 16) lutealDays.push(l);
    }
  }
  const recent = lengths.slice(-MAX_CYCLES);
  const cycleLength = recent.length ? Math.round(weightedMean(recent)) : DEFAULT_CYCLE;
  const cycleSd = Math.round(sd(recent));
  const luteal = lutealDays.length ? Math.round(mean(lutealDays.slice(-MAX_CYCLES))) : LUTEAL;

  const durations = list
    .filter((p) => p.end)
    .map((p) => diffDays(p.end!, p.start) + 1)
    .filter((d) => d >= 2 && d <= 10)
    .slice(-MAX_CYCLES);
  const periodLength = durations.length ? Math.round(mean(durations)) : DEFAULT_PERIOD;

  const last = list[list.length - 1];
  const lastStart = last.start;
  // la regla actual ya terminó: la fase menstrual dura lo que duró (antes usaba el promedio y un día de la folicular
  // temprana figuraba "menstrual")
  const lastLen = last.end ? diffDays(last.end, lastStart) + 1 : 0;
  const day0 = diffDays(today, lastStart);
  // una regla en curso (sin fin, FAS-12) más larga que el promedio sigue siendo menstrual hasta que la cierres
  const currentPeriodLength =
    lastLen >= 1 && lastLen <= OPEN_PERIOD_DAYS ? lastLen : !last.end && day0 < OPEN_PERIOD_DAYS ? Math.max(periodLength, day0 + 1) : periodLength;
  const nextPeriod = addDaysKey(lastStart, cycleLength);
  // Si en este ciclo ya hubo señal de ovulación, manda esa (también para las fases del ciclo actual)
  const detected = detectOvulation(signs, lastStart, addDaysKey(today, 1));
  const ovulation = detected ?? addDaysKey(nextPeriod, -luteal);
  const ovulationDay = detected ? diffDays(detected, lastStart) : null;
  const daysUntilNext = diffDays(nextPeriod, today);

  return {
    status: recent.length ? 'ok' : 'estimated',
    lastStart,
    cycleLength,
    periodLength,
    nextPeriod,
    ovulation,
    fertileStart: addDaysKey(ovulation, -5),
    fertileEnd: addDaysKey(ovulation, 1),
    dayOfCycle: day0 + 1,
    daysUntilNext,
    projectedNext: daysUntilNext < 0 ? today : nextPeriod,
    // Si hay atraso, seguimos en lútea hasta que llegue
    currentPhase: day0 >= cycleLength ? 'lutea' : phaseForDay(day0, cycleLength, currentPeriodLength, luteal, ovulationDay ?? undefined),
    luteal,
    cycleSd,
    nextEarliest: addDaysKey(nextPeriod, -cycleSd),
    nextLatest: addDaysKey(nextPeriod, cycleSd),
    ovulationsDetected: lutealDays.length,
    currentPeriodLength,
    ovulationDay,
    paused: positiveTest(signs, lastStart, today),
  };
}

/** El último test de embarazo del ciclo actual, si fue positivo (un negativo después lo anula) */
function positiveTest(signs: Sign[], lastStart: string, today: string): string | null {
  const tests = signs.filter((s) => s.kind === 'preg' && s.date >= lastStart && s.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const last = tests[tests.length - 1];
  return last?.value === 1 ? last.date : null;
}

export interface PregnancyRisk {
  /** relaciones sin protección dentro de la ventana fértil de este ciclo */
  high: boolean;
  /** regla atrasada con riesgo: conviene hacer un test */
  suggestTest: boolean;
  /** test positivo (la predicción de la regla queda en pausa) */
  positive: string | null;
  /** con la regla atrasada: alteraciones anotadas en este ciclo (bits de 'alter', ver symptoms.ts) */
  influences: number;
}

/**
 * Aviso de embarazo del ciclo actual (FAS-16). No mueve la ovulación: usa la ventana fértil de la predicción.
 * Sin reglas, null.
 */
export function pregnancyRisk(periods: Period[], signs: Sign[], today: string, given?: Prediction | null): PregnancyRisk | null {
  // la predicción ya calculada (useCycle) evita repetir predict y la detección de ovulación
  const pred = given !== undefined ? given : predict(periods, today, signs);
  if (!pred) return null;
  const cur = signs.filter((s) => s.date >= pred.lastStart && s.date <= today);
  const high = cur.some((s) => s.kind === 'sex' && s.value === 1 && s.date >= pred.fertileStart && s.date <= pred.fertileEnd);
  const late = pred.daysUntilNext < 0 && !pred.paused;
  return {
    high,
    suggestTest: late && high,
    positive: pred.paused,
    influences: late ? cur.filter((s) => s.kind === 'alter').reduce((a, s) => a | s.value, 0) : 0,
  };
}

/** Fase en la que cayó un día pasado, según las reglas registradas */
export function phaseOn(date: string, periods: Period[], pred: Prediction | null): PhaseKey | null {
  return phaseOnMerged(date, mergePeriods(periods), pred);
}

/** phaseOn con las reglas ya unidas y ordenadas (para recorrer muchos días sin re-ordenarlas cada vez) */
export function phaseOnMerged(date: string, list: Period[], pred: Prediction | null): PhaseKey | null {
  let i = -1;
  for (let k = 0; k < list.length; k++) if (list[k].start <= date) i = k;
  if (i === -1) return null;
  const start = list[i].start;
  const next = list[i + 1]?.start;
  // el ciclo actual, igual que el encabezado y el calendario: con la ovulación detectada y la regla en curso real;
  // con atraso sigue en lútea
  if (!next && pred && start === pred.lastStart) {
    const d = diffDays(date, start);
    if (d >= pred.cycleLength) return d < pred.dayOfCycle ? 'lutea' : null;
    return phaseForDay(d, pred.cycleLength, pred.currentPeriodLength, pred.luteal, pred.ovulationDay ?? undefined);
  }
  const len = next ? diffDays(next, start) : (pred?.cycleLength ?? 28);
  const day = diffDays(date, start);
  if (day >= len) return null;
  const periodLen = list[i].end ? diffDays(list[i].end!, start) + 1 : (pred?.periodLength ?? 5);
  return phaseForDay(day, len, periodLen, pred?.luteal);
}

export interface DayMark {
  /** late: el día que se esperaba la regla y no llegó */
  period?: 'logged' | 'expected' | 'late';
  ovulation?: boolean;
  fertile?: boolean;
  phase?: PhaseKey;
  /** relaciones ese día (con o sin protección) */
  sex?: boolean;
}

/** Marcas por día para el calendario: reglas registradas + proyección de los próximos ciclos */
export function cycleMarks(input: Period[], pred: Prediction | null, from: string, to: string, today: string, signs: Sign[] = []) {
  const marks: Record<string, DayMark> = {};
  const mark = (k: string, m: DayMark) => {
    if (k < from || k > to) return;
    marks[k] = { ...marks[k], ...m };
  };

  for (const s of signs) if (s.kind === 'sex') mark(s.date, { sex: true });

  for (const p of mergePeriods(input)) {
    // la regla en curso se pinta al menos hasta hoy (si no se cerró y sigue dentro de los días posibles)
    const open = !p.end && p.start === pred?.lastStart ? addDaysKey(p.start, pred.currentPeriodLength - 1) : null;
    const end = p.end ?? open ?? addDaysKey(p.start, (pred?.periodLength ?? DEFAULT_PERIOD) - 1);
    for (let k = p.start; k <= end; k = addDaysKey(k, 1)) mark(k, { period: 'logged' });
  }
  if (!pred) return marks;

  const late = pred.daysUntilNext < 0;
  const phase = (k: string, d: number) => {
    // con atraso, hasta hoy seguimos en lútea (lo pinta el bloque de abajo)
    if (late && k <= today) return;
    mark(k, { phase: phaseForDay(d, pred.cycleLength, pred.periodLength, pred.luteal) });
  };
  const fertile = (ov: string) => {
    for (let d = -5; d <= 1; d++) mark(addDaysKey(ov, d), { fertile: true });
    mark(ov, { ovulation: true });
  };

  // Ciclo actual
  for (let d = 0; d < pred.cycleLength; d++) {
    const k = addDaysKey(pred.lastStart, d);
    if (k > to) break;
    if (k >= from) mark(k, { phase: phaseForDay(d, pred.cycleLength, pred.currentPeriodLength, pred.luteal, pred.ovulationDay ?? undefined) });
  }
  fertile(pred.ovulation);
  // test de embarazo positivo: no se espera regla ni se proyectan ciclos (FAS-16)
  if (pred.paused) return marks;

  // Atraso: desde el día esperado hasta hoy sigue la lútea; el día que se esperaba queda marcado como atrasado
  if (late) {
    for (let k = pred.nextPeriod; k <= today; k = addDaysKey(k, 1)) mark(k, { phase: 'lutea' });
    if (marks[pred.nextPeriod]?.period !== 'logged') mark(pred.nextPeriod, { period: 'late' });
  }

  // 3 ciclos proyectados desde la próxima esperada (o desde hoy si está atrasada) + la regla que sigue
  for (let c = 0; c < 4; c++) {
    const start = addDaysKey(pred.projectedNext, pred.cycleLength * c);
    for (let d = 0; d < pred.periodLength; d++) {
      const k = addDaysKey(start, d);
      if (marks[k]?.period !== 'logged') mark(k, { period: 'expected' });
    }
    if (c === 3) break;
    for (let d = 0; d < pred.cycleLength; d++) {
      const k = addDaysKey(start, d);
      if (k > to) break;
      if (k >= from) phase(k, d);
    }
    fertile(addDaysKey(start, pred.cycleLength - pred.luteal));
  }
  return marks;
}
