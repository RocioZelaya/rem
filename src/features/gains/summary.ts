import type { Metric, WellnessRow } from '@/db/wellness';
import { addDaysKey } from '@/lib/dates';
import type { PhaseKey } from '@/theme/tokens';
import { decimal, t, thousands } from '@/i18n';
import { phaseName } from '@/features/cycle/phases';
import { phaseOn, type Period, type Prediction } from '@/features/cycle/predict';

/** Cómo se muestra cada métrica (los textos se leen al usarlos, en el idioma de la app) */
export const METRICS: Record<Metric, { label: string; format: (v: number) => string; diff: (d: number) => string }> = {
  sleep: {
    get label() {
      return t('cycle.body.metrics.sleep');
    },
    // se redondea antes de partir en horas y minutos (si no, 479,6 min se veía "7 h 60")
    format: (m) => t('cycle.body.sleepFormat', { h: Math.floor(Math.round(m) / 60), m: String(Math.round(m) % 60).padStart(2, '0') }),
    diff: (d) => t(d > 0 ? 'cycle.body.sleepMore' : 'cycle.body.sleepLess', { n: Math.round(Math.abs(d)) }),
  },
  steps: {
    get label() {
      return t('cycle.body.metrics.steps');
    },
    format: (n) => thousands(Math.round(n)),
    diff: (d) => t(d > 0 ? 'cycle.body.stepsMore' : 'cycle.body.stepsLess', { n: thousands(Math.round(Math.abs(d))) }),
  },
  rhr: {
    get label() {
      return t('cycle.body.metrics.rhr');
    },
    format: (n) => t('cycle.body.rhrFormat', { n: Math.round(n) }),
    diff: (d) => t(d > 0 ? 'cycle.body.rhrMore' : 'cycle.body.rhrLess', { n: Math.abs(d).toFixed(0) }),
  },
  skin: {
    get label() {
      return t('cycle.body.metrics.skin');
    },
    format: (c) => t('cycle.body.skinFormat', { sign: c > 0 ? '+' : c < 0 ? '−' : '', n: decimal(Math.abs(c), 1) }),
    diff: (d) => t(d > 0 ? 'cycle.body.skinMore' : 'cycle.body.skinLess', { n: decimal(Math.abs(d), 1) }),
  },
};

export const METRIC_ORDER: Metric[] = ['sleep', 'steps', 'rhr', 'skin'];

/** El valor más reciente de cada métrica en los últimos 2 días (el sueño de anoche cuenta para hoy) */
export function latest(rows: WellnessRow[], today: string): Partial<Record<Metric, number>> {
  const from = addDaysKey(today, -1);
  const out: Partial<Record<Metric, number>> = {};
  for (const r of rows) if (r.date >= from && r.date <= today) out[r.metric] = r.value;
  return out;
}

/** Un punto por día de los últimos `days` días (null si ese día no hay dato), con la fase de cada día */
export function series(rows: WellnessRow[], metric: Metric, days: number, today: string, periods: Period[], pred: Prediction | null) {
  const byDay = new Map(rows.filter((r) => r.metric === metric).map((r) => [r.date, r.value]));
  return Array.from({ length: days }, (_, i) => {
    const date = addDaysKey(today, i - days + 1);
    return { date, value: byDay.get(date) ?? null, phase: phaseOn(date, periods, pred) };
  });
}

/** Mínimo de días con dato en una fase para animarse a decir algo */
const MIN_DAYS = 3;

/** Promedio de la métrica en cada fase del ciclo */
export function phaseAverages(rows: WellnessRow[], metric: Metric, periods: Period[], pred: Prediction | null) {
  const acc: Partial<Record<PhaseKey, { sum: number; n: number }>> = {};
  for (const r of rows) {
    if (r.metric !== metric) continue;
    const ph = phaseOn(r.date, periods, pred);
    if (!ph) continue;
    const a = (acc[ph] ??= { sum: 0, n: 0 });
    a.sum += r.value;
    a.n++;
  }
  const out: Partial<Record<PhaseKey, number>> = {};
  for (const [ph, a] of Object.entries(acc) as [PhaseKey, { sum: number; n: number }][]) if (a.n >= MIN_DAYS) out[ph] = a.sum / a.n;
  return out;
}

/** Diferencia mínima para que valga la pena contarla */
const NOTABLE: Record<Metric, number> = { sleep: 15, steps: 800, rhr: 2, skin: 0.2 };

/** La fase que más se aparta de tu promedio, en una frase ("en la lútea dormís 40 min menos"); null si no hay nada notable */
export function insight(metric: Metric, averages: Partial<Record<PhaseKey, number>>): { phase: PhaseKey; text: string } | null {
  const entries = Object.entries(averages) as [PhaseKey, number][];
  if (entries.length < 2) return null;
  const overall = entries.reduce((a, [, v]) => a + v, 0) / entries.length;
  const [phase, value] = entries.reduce((best, e) => (Math.abs(e[1] - overall) > Math.abs(best[1] - overall) ? e : best));
  // la frase dice "que en el resto del ciclo": se compara contra el promedio de las otras fases
  const rest = entries.filter(([p]) => p !== phase);
  const d = value - rest.reduce((a, [, v]) => a + v, 0) / rest.length;
  if (Math.abs(d) < NOTABLE[metric]) return null;
  return { phase, text: t('cycle.body.insight', { phase: phaseName(phase), diff: METRICS[metric].diff(d) }) };
}
