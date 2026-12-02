import { all, tx, run } from './index';

/** Métricas de bienestar por día (de Fitbit vía Health Connect) */
export type Metric = 'sleep' | 'steps' | 'rhr' | 'skin';

export interface WellnessRow {
  date: string;
  metric: Metric;
  value: number;
}

export const wellness = {
  list: (from: string, to: string) =>
    all<WellnessRow>('SELECT date, metric, value FROM wellness_days WHERE date >= ? AND date <= ? ORDER BY date', [from, to]),
  /** Reemplaza lo de esos días (lo que se lee de nuevo pisa lo guardado) */
  save(rows: WellnessRow[]) {
    tx(() => {
      for (const r of rows) run('INSERT OR REPLACE INTO wellness_days (date, metric, value) VALUES (?,?,?)', [r.date, r.metric, r.value]);
    });
  },
};
