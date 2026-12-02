import { all, first, getKv, getKvJson, restore, run, setKv, snapshot, tx } from './index';
import type { PeriodRow } from './types';
import { addDaysKey } from '@/lib/dates';
import { newId } from '@/lib/random';
import type { Sign } from '@/features/cycle/predict';

export const periods = {
  list: () => all<PeriodRow>('SELECT id, start_date, end_date, source, hc_key FROM cycle_periods ORDER BY start_date'),
  get: (id: string) => first<PeriodRow>('SELECT id, start_date, end_date, source, hc_key FROM cycle_periods WHERE id = ?', [id]),
  addManual(start: string, end: string | null): string {
    const id = newId();
    run('INSERT INTO cycle_periods (id,start_date,end_date,source) VALUES (?,?,?,?)', [id, start, end, 'manual']);
    return id;
  },
  /** La regla en curso: empezó hace poco y todavía no tiene fin */
  open: (today: string) =>
    first<PeriodRow>(
      'SELECT id, start_date, end_date, source, hc_key FROM cycle_periods WHERE end_date IS NULL AND start_date <= ? AND start_date >= ? ORDER BY start_date DESC',
      [today, addDaysKey(today, -OPEN_DAYS)],
    ),
  /**
   * Corrige inicio y fin. Una de Flo o Health Connect pasa a ser "a mano" y conserva su marca (hc_key, único):
   * así esa regla de Flo no vuelve a entrar en la próxima sincronización aunque la hayas movido de fecha.
   * Devuelve cómo deshacerlo.
   */
  edit(id: string, start: string, end: string | null): () => void {
    const snap = snapshot('cycle_periods', 'id = ?', [id]);
    run("UPDATE cycle_periods SET start_date = ?, end_date = ?, source = 'manual' WHERE id = ?", [start, end, id]);
    return () => restore([snap]);
  },
  /**
   * Borra una regla; devuelve cómo deshacerlo. Si vino de Flo o Health Connect (aunque después se haya corregido
   * a mano) queda descartada: la próxima sincronización no la vuelve a traer. Deshacer la vuelve a aceptar.
   */
  remove(id: string): () => void {
    const snap = snapshot('cycle_periods', 'id = ?', [id]);
    const row = first<PeriodRow>('SELECT id, start_date, end_date, source, hc_key FROM cycle_periods WHERE id = ?', [id]);
    const prevDismissed = getKv(DISMISSED_KEY);
    if (row && (row.hc_key || row.source !== 'manual')) {
      const list = getKvJson<Dismissed[]>(DISMISSED_KEY, []);
      list.push({ key: row.hc_key ?? row.start_date, start: row.start_date, end: row.end_date });
      setKv(DISMISSED_KEY, JSON.stringify(list));
    }
    run('DELETE FROM cycle_periods WHERE id = ?', [id]);
    return () => {
      restore([snap]);
      if (prevDismissed !== getKv(DISMISSED_KEY)) setKv(DISMISSED_KEY, prevDismissed ?? '[]');
    };
  },
  /** Reemplaza los períodos de Health Connect sin tocar las cargas manuales */
  replaceFromHealthConnect: (list: { start: string; end: string | null }[]) => replacePeriods('hc', list),
  /** Igual, para los que vienen del export de Flo */
  replaceFromFlo: (list: { start: string; end: string | null }[]) => replacePeriods('flo', list),
};

/** Una regla abierta (sin fin) cuenta como "en curso" hasta este máximo de días */
const OPEN_DAYS = 12;

/** Lo cargado a mano gana: se descarta lo que llega de afuera y se superpone (±3 días) con una regla manual */
export function overlapsManual(p: { start: string; end: string | null }, manual: { start_date: string; end_date: string | null }[]) {
  const end = p.end ?? p.start;
  return manual.some((m) => p.start <= addDaysKey(m.end_date ?? addDaysKey(m.start_date, OPEN_DAYS), 3) && end >= addDaysKey(m.start_date, -3));
}

/** Reglas de afuera que borraste: no vuelven a entrar (kv, para que deshacer pueda devolverlas) */
const DISMISSED_KEY = 'cycle_dismissed_periods';
export interface Dismissed {
  /** hc_key original (el inicio que mandó Flo) */
  key: string;
  start: string;
  end: string | null;
}

/** Una regla de afuera que ya borraste: misma marca o superpuesta (±3 días, igual que FAS-07) con una borrada */
export function isDismissed(p: { start: string; end: string | null }, dismissed: Dismissed[]) {
  return (
    dismissed.some((d) => d.key === p.start) ||
    overlapsManual(
      p,
      dismissed.map((d) => ({ start_date: d.start, end_date: d.end })),
    )
  );
}

function replacePeriods(source: 'hc' | 'flo', list: { start: string; end: string | null }[]) {
  const dismissed = getKvJson<Dismissed[]>(DISMISSED_KEY, []);
  tx(() => {
    run('DELETE FROM cycle_periods WHERE source = ?', [source]);
    // las de Flo corregidas a mano conservan su hc_key: INSERT OR IGNORE las saltea
    const manual = all<{ start_date: string; end_date: string | null }>("SELECT start_date, end_date FROM cycle_periods WHERE source = 'manual'");
    for (const p of list) {
      if (overlapsManual(p, manual) || isDismissed(p, dismissed)) continue;
      run('INSERT OR IGNORE INTO cycle_periods (id,start_date,end_date,source,hc_key) VALUES (?,?,?,?,?)', [
        newId(),
        p.start,
        p.end,
        source,
        p.start,
      ]);
    }
  });
}

/** Señales del ciclo (test LH, temperatura, flujo cervical, manchado) */
export const signs = {
  /**
   * Las señales para la predicción. Lo anotado a mano en rem gana: el mismo día y tipo, se descarta lo que vino de
   * Flo, Health Connect o el reloj (moco y manchado cuentan como un solo tipo, "flujo").
   */
  list: () =>
    all<Sign>(
      `SELECT date, kind, value FROM cycle_signs s
       WHERE source = 'manual' OR NOT EXISTS (
         SELECT 1 FROM cycle_signs m WHERE m.source = 'manual' AND m.date = s.date
           AND (m.kind = s.kind OR (m.kind IN ('mucus','spotting') AND s.kind IN ('mucus','spotting'))))
       ORDER BY date`,
    ),
  /**
   * Lo que vino de afuera un día (Flo o Health Connect) que no es síntoma: relaciones, test de embarazo, anticonceptivos
   * y alteraciones (FAS-15). Si ese día anotaste el mismo tipo en rem, gana lo tuyo.
   */
  importedExtras: (date: string) =>
    all<Sign>(
      `SELECT date, kind, MIN(value) AS value FROM cycle_signs s
       WHERE date = ? AND source != 'manual' AND kind IN ('sex','preg','pill','alter')
         AND NOT EXISTS (SELECT 1 FROM cycle_signs m WHERE m.source = 'manual' AND m.date = s.date AND m.kind = s.kind)
       GROUP BY kind ORDER BY kind`,
      [date],
    ),
  /** Reemplaza las de una fuente ('hc', 'flo', 'fitbit'); con `from`, solo desde ese día (lo más viejo se conserva) */
  replace(source: string, list: Sign[], from = '') {
    tx(() => {
      run('DELETE FROM cycle_signs WHERE source = ? AND date >= ?', [source, from]);
      for (const s of list)
        run('INSERT OR REPLACE INTO cycle_signs (date,kind,value,source) VALUES (?,?,?,?)', [s.date, s.kind, s.value, source]);
    });
  },
};

/** Síntomas del export de Flo (nombre tal como viene) */
export const symptoms = {
  replace(list: { date: string; name: string }[]) {
    tx(() => {
      run('DELETE FROM flo_symptoms');
      for (const s of list) run('INSERT OR IGNORE INTO flo_symptoms (date,name) VALUES (?,?)', [s.date, s.name]);
    });
  },
  list: () => all<{ date: string; name: string }>('SELECT date, name FROM flo_symptoms ORDER BY date'),
};

/**
 * Lo anotado a mano en rem un día (FAS-14): los síntomas (claves = subcategorías de Flo) en `symptom_logs` y las
 * señales (moco, manchado, test, temperatura) en `cycle_signs` con source 'manual'. Importar Flo o sincronizar
 * nunca lo toca.
 */
export const dayLogs = {
  get(date: string): { keys: string[]; signs: Sign[] } {
    return {
      keys: all<{ key: string }>('SELECT key FROM symptom_logs WHERE date = ? ORDER BY key', [date]).map((r) => r.key),
      signs: all<Sign>("SELECT date, kind, value FROM cycle_signs WHERE source = 'manual' AND date = ? ORDER BY kind", [date]),
    };
  },
  /** Reemplaza lo de ese día (sin nada, lo borra) */
  save(date: string, keys: string[], list: Sign[]) {
    tx(() => {
      run('DELETE FROM symptom_logs WHERE date = ?', [date]);
      for (const k of keys) run('INSERT OR IGNORE INTO symptom_logs (date,key) VALUES (?,?)', [date, k]);
      run("DELETE FROM cycle_signs WHERE source = 'manual' AND date = ?", [date]);
      for (const s of list) run('INSERT OR REPLACE INTO cycle_signs (date,kind,value,source) VALUES (?,?,?,?)', [date, s.kind, s.value, 'manual']);
    });
  },
  /** Todos los síntomas anotados (para "lo que solés sentir") */
  symptoms: () => all<{ date: string; key: string }>('SELECT date, key FROM symptom_logs ORDER BY date'),
};
