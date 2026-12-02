import { msg, t } from '@/i18n';
import { dayKey } from '@/lib/dates';
import { mergePeriods, phaseOnMerged, type Period, type Prediction, type Sign } from './predict';
import type { PhaseKey } from '@/theme/tokens';
import { ALTER, isSymptomKey, PILL } from './symptoms';

/**
 * Lector del export de datos de Flo (JSON que manda soporte). El formato no es público:
 * se recorre el archivo entero y se reconocen
 *  - períodos: objetos con inicio y fin (start/end, startDate/endDate, period_start/period_end…)
 *  - síntomas: objetos con una fecha y un nombre/categoría (symptom, name, type, category, value…)
 * Si Flo cambia el formato, se ajustan las listas de claves de acá.
 */

const START_KEYS = ['start', 'startdate', 'start_date', 'periodstart', 'period_start', 'period_start_date', 'from'];
const END_KEYS = ['end', 'enddate', 'end_date', 'periodend', 'period_end', 'period_end_date', 'to'];
const DATE_KEYS = ['date', 'day', 'logdate', 'log_date', 'created', 'timestamp', 'time', 'datetime'];
const NAME_KEYS = ['symptom', 'name', 'type', 'category', 'subcategory', 'sub_category', 'value', 'title'];
/** Cosas que no son síntomas aunque tengan fecha */
const SKIP = /^(period|menstruation|cycle|ovulation|weight|water|steps|note|notes|true|false|\d+)$/i;

function toDay(v: unknown): string | null {
  if (typeof v === 'number') return dayKey(new Date(v > 1e12 ? v : v * 1000));
  if (typeof v !== 'string' || !/\d{4}-\d{2}-\d{2}|\d{10}/.test(v)) return null;
  // fecha escrita: se toma tal cual (sin pasar por la zona horaria)
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  const d = new Date(/^\d+$/.test(v) ? Number(v) * (v.length > 10 ? 1 : 1000) : v);
  return Number.isNaN(d.getTime()) ? null : dayKey(d);
}

const pick = (o: Record<string, unknown>, keys: string[]) => {
  for (const [k, v] of Object.entries(o)) if (keys.includes(k.toLowerCase().replace(/[\s-]/g, ''))) return v;
  return undefined;
};

export interface FloImport {
  periods: Period[];
  symptoms: { date: string; name: string }[];
  /** moco (Fluid) y tests de ovulación de Flo, como señales para la predicción (FAS-10) */
  signs: Sign[];
}

/**
 * Registros de Flo con categoría + subcategoría (export v2: `point_events_manual_v2`, o `res.txt`).
 * Solo los síntomas, el ánimo y la libido van a "lo que solés sentir"; el moco y los tests de ovulación son señales;
 * relaciones, test de embarazo, anticonceptivos y alteraciones también (FAS-15/16); deporte, sueño y peso se ignoran.
 */
const MUCUS: Record<string, number> = { Dry: 1, Sticky: 2, Creamy: 3, Watery: 4, Eggwhite: 5, EggWhite: 5, Unusual: 6 };
const LH: Record<string, number> = { OvulationTestPositive: 1, OvulationTestHigh: 2, OvulationTestNegative: 3 };
/** Sex de Flo: sin protección 1, con protección 2 (señal 'sex'); la libido va con los síntomas; el resto se ignora */
const SEX: Record<string, number> = { SexUnprotected: 1, SexProtected: 2 };
/** Test de embarazo (nombres estilo Flo; también "Positive"/"Negative" a secas dentro de la categoría) */
const PREG: Record<string, number> = { PregnancyTestPositive: 1, Positive: 1, PregnancyTestNegative: 2, Negative: 2 };

/** "TenderBreasts" → nombre en el idioma de rem ("pechos sensibles"); si no está en la lista, "tender breasts" */
export function floSymptomLabel(sub: string): string {
  const known = (msg().cycle.floSymptoms as Record<string, string>)[sub];
  return known ?? sub.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();
}

type Event = { date: string; category: string; sub: string };

function readEvent(e: Event, symptoms: Map<string, { date: string; name: string }>, signs: Map<string, Sign>) {
  const { date, category, sub } = e;
  const orBits = (kind: 'alter' | 'pill', bit: number) => {
    const prev = signs.get(`${date}|${kind}`);
    signs.set(`${date}|${kind}`, { date, kind, value: (prev?.value ?? 0) | bit });
  };
  if (category === 'Symptom' || category === 'Mood' || (category === 'Sex' && (sub === 'HighDrive' || sub === 'LowDrive'))) {
    const name = floSymptomLabel(sub);
    symptoms.set(`${date}|${name}`, { date, name });
  } else if (category === 'Fluid') {
    if (sub === 'Bloody') signs.set(`${date}|spotting`, { date, kind: 'spotting', value: 1 });
    else if (MUCUS[sub]) {
      const prev = signs.get(`${date}|mucus`);
      // el más fértil del día (como reduceSignsByDay)
      const rank = (v: number) => (v <= 5 ? v : 0);
      if (!prev || rank(MUCUS[sub]) >= rank(prev.value)) signs.set(`${date}|mucus`, { date, kind: 'mucus', value: MUCUS[sub] });
    }
  } else if (category === 'OvulationTest' && LH[sub]) {
    const prev = signs.get(`${date}|lh`);
    if (!prev || LH[sub] < prev.value) signs.set(`${date}|lh`, { date, kind: 'lh', value: LH[sub] });
  } else if (category === 'Sex' && SEX[sub]) {
    const prev = signs.get(`${date}|sex`);
    // sin protección gana: es la que cuenta para el riesgo
    if (!prev || SEX[sub] < prev.value) signs.set(`${date}|sex`, { date, kind: 'sex', value: SEX[sub] });
  } else if (/pregnancy/i.test(category) && PREG[sub]) {
    const prev = signs.get(`${date}|preg`);
    if (!prev || PREG[sub] < prev.value) signs.set(`${date}|preg`, { date, kind: 'preg', value: PREG[sub] });
  } else if (category === 'Disturber' && ALTER[sub]) orBits('alter', ALTER[sub]);
  else if (/pill|contracept/i.test(category) && PILL[sub]) orBits('pill', PILL[sub]);
}

/** `res.txt` del export de Flo: bloques "Period start date: …" y renglones "N - fecha - fecha - Categoría - Subcategoría -" */
function parseFloText(raw: string): FloImport {
  const periods: Period[] = [];
  const symptoms = new Map<string, { date: string; name: string }>();
  const signs = new Map<string, Sign>();
  let start: string | null = null;
  for (const line of raw.split(/\r?\n/)) {
    const ps = /^Period start date:\s*(\d{4}-\d{2}-\d{2})/.exec(line);
    if (ps) start = ps[1];
    const pe = /^Period end date:\s*(\d{4}-\d{2}-\d{2})?/.exec(line);
    if (pe && start) {
      periods.push({ start, end: pe[1] && pe[1] >= start ? pe[1] : null });
      start = null;
    }
    const ev = /^\d+ - (\d{4}-\d{2}-\d{2})[^-]* - \d{4}-\d{2}-\d{2}[^-]* - (\w+) - (\w+)/.exec(line);
    if (ev) readEvent({ date: ev[1], category: ev[2], sub: ev[3] }, symptoms, signs);
  }
  return { periods: mergePeriods(periods), symptoms: [...symptoms.values()], signs: [...signs.values()] };
}

export function parseFloExport(raw: string): FloImport {
  if (!/^\s*[[{]/.test(raw)) return parseFloText(raw);
  const root = JSON.parse(raw) as unknown;
  const periods: Period[] = [];
  const symptoms = new Map<string, { date: string; name: string }>();
  const signs = new Map<string, Sign>();

  const walk = (node: unknown, path: string) => {
    if (Array.isArray(node)) return node.forEach((n) => walk(n, path));
    if (!node || typeof node !== 'object') return;
    // partes del export que no son síntomas: datos del reloj/teléfono (sueño "in_bed", pasos), chequeador de síntomas, comunidad, sesiones
    if (/wearables|symptomchecker|social|sessions|pii|wellbeing/i.test(path)) return;
    const o = node as Record<string, unknown>;

    // export v2 de Flo: { date, category: 'Symptom', subcategory: 'TenderBreasts' }
    if (typeof o.category === 'string' && typeof o.subcategory === 'string') {
      const date = toDay(o.local_date ?? o.date);
      if (date) readEvent({ date, category: o.category, sub: o.subcategory }, symptoms, signs);
      return;
    }
    const start = toDay(pick(o, START_KEYS));
    const end = toDay(pick(o, END_KEYS));
    if (start && /period|cycle|menstr/i.test(path)) {
      periods.push({ start, end: end && end >= start ? end : null });
    } else {
      const date = toDay(pick(o, DATE_KEYS));
      const name = pick(o, NAME_KEYS);
      if (date && typeof name === 'string' && name.trim() && !SKIP.test(name.trim())) {
        const clean = name.trim().replace(/_/g, ' ').toLowerCase();
        symptoms.set(`${date}|${clean}`, { date, name: clean });
      }
    }
    for (const [k, v] of Object.entries(o)) if (v && typeof v === 'object') walk(v, `${path}.${k}`);
  };
  walk(root, '');

  return { periods: mergePeriods(periods), symptoms: [...symptoms.values()], signs: [...signs.values()] };
}

/** Los síntomas más frecuentes en una fase, con en qué porcentaje de los ciclos aparecieron */
export function topSymptoms(
  phase: PhaseKey,
  list: { date: string; name: string }[],
  periods: Period[],
  pred: Prediction | null,
  limit = 4,
): { name: string; cycles: number }[] {
  const merged = mergePeriods(periods);
  const starts = merged.map((p) => p.start);
  const cycleOf = (d: string) => starts.filter((s) => s <= d).length;
  const byName = new Map<string, Set<number>>();
  for (const s of list) {
    if (phaseOnMerged(s.date, merged, pred) !== phase) continue;
    const set = byName.get(s.name) ?? new Set<number>();
    set.add(cycleOf(s.date));
    byName.set(s.name, set);
  }
  return [...byName.entries()]
    .map(([name, cycles]) => ({ name, cycles: cycles.size }))
    .filter((x) => x.cycles >= 2)
    .sort((a, b) => b.cycles - a.cycles || a.name.localeCompare(b.name, 'es'))
    .slice(0, limit);
}

/**
 * Lo importado de Flo (etiquetas ya traducidas) + lo anotado en rem (claves de Flo → etiqueta legible),
 * unificado por día y etiqueta: un "cólicos" de Flo y uno anotado el mismo día cuentan una vez.
 */
export function withManual(flo: { date: string; name: string }[], manual: { date: string; key: string }[]) {
  const out = new Map<string, { date: string; name: string }>();
  for (const s of flo) out.set(`${s.date}|${s.name}`, s);
  for (const m of manual) {
    // relaciones, test de embarazo, anticonceptivos y alteraciones no son síntomas (la libido sí)
    if (!isSymptomKey(m.key)) continue;
    const name = floSymptomLabel(m.key);
    out.set(`${m.date}|${name}`, { date: m.date, name });
  }
  return [...out.values()];
}

/** Aviso al importar (FAS-09): cada cosa por separado; los tests de ovulación y lo demás solo si hubo */
export function floImportSummary(data: FloImport): string {
  const days = (kind: Sign['kind']) => new Set(data.signs.filter((s) => s.kind === kind).map((s) => s.date)).size;
  const tests = days('lh');
  const extras = [
    days('sex') && t('cycle.settings.floSex', { count: days('sex') }),
    days('preg') && t('cycle.settings.floPreg', { count: days('preg') }),
    days('pill') && t('cycle.settings.floPill', { count: days('pill') }),
    days('alter') && t('cycle.settings.floAlter', { count: days('alter') }),
  ].filter(Boolean) as string[];
  const also = extras.length ? t('cycle.settings.floExtras', { list: joinList(extras) }) : '';
  const line = t('cycle.settings.floCounts', {
    periods: t('cycle.settings.floPeriods', { count: data.periods.length }),
    symptoms: t('cycle.settings.floSymptomCount', { count: data.symptoms.length }),
    mucus: t('cycle.settings.floMucus', { count: days('mucus') }),
    spotting: t('cycle.settings.floSpotting', { count: days('spotting') }),
  });
  return `${line}${tests ? t('cycle.settings.floTests', { count: tests }) : ''}${also}${t('cycle.settings.floKeepsManual')}`;
}

/** "a, b y c" */
function joinList(xs: string[]) {
  return xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')}${t('cycle.settings.floAnd')}${xs[xs.length - 1]}`;
}
