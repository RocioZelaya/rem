import { parseFridgleDay, type FridgleDay } from '@/features/fridgle/parse';
import { all, first, run, tx } from './index';

interface Row {
  day_key: string;
  day_number: number | null;
  date: string;
  sentence: string;
  finalized: number;
  json: string;
}

const toDay = (r: Row): FridgleDay => ({
  dayKey: r.day_key,
  date: r.date,
  dayNumber: r.day_number,
  sentence: r.sentence,
  finalized: !!r.finalized,
  json: r.json,
});

/** Poemas de Fridgle: lo que se juega en rem y la historia traída de la web */
export const fridgle = {
  list: () => all<Row>('SELECT * FROM fridgle_days WHERE sentence <> \'\' ORDER BY date DESC').map(toDay),
  on(date: string): FridgleDay | null {
    const r = first<Row>('SELECT * FROM fridgle_days WHERE date = ?', [date]);
    return r ? toDay(r) : null;
  },
  /** Todas las claves crudas, para volver a ponerlas en el localStorage del juego */
  raw: () => Object.fromEntries(all<Row>('SELECT day_key, json FROM fridgle_days').map((r) => [r.day_key, r.json])),
  /** Guarda lo que manda el juego; devuelve cuántos días cambiaron */
  save(entries: Record<string, string>): number {
    let changed = 0;
    tx(() => {
      for (const [key, raw] of Object.entries(entries)) {
        const d = parseFridgleDay(key, raw);
        if (!d) continue;
        const cur = first<{ json: string; sentence: string; finalized: number }>('SELECT json, sentence, finalized FROM fridgle_days WHERE day_key = ?', [key]);
        if (cur?.json === raw) continue;
        // un poema ya armado no se pisa con un estado vacío o a medio hacer (reinicio del juego, formato nuevo)
        if (cur && (cur.finalized || cur.sentence) && !d.sentence) continue;
        if (cur?.finalized && !d.finalized) continue;
        run('INSERT OR REPLACE INTO fridgle_days (day_key,day_number,date,sentence,finalized,json) VALUES (?,?,?,?,?,?)', [
          d.dayKey, d.dayNumber, d.date, d.sentence, d.finalized ? 1 : 0, d.json,
        ]);
        changed++;
      }
    });
    return changed;
  },
  /**
   * Importa poemas desde un archivo: el mapa clave → JSON del localStorage del juego (lo que arma "guardar copia").
   * No pisa poemas ya armados (ver save). Devuelve cuántos días cambiaron.
   */
  importJson(text: string): number {
    const data: unknown = JSON.parse(text);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('bad-format');
    const entries = Object.fromEntries(Object.entries(data as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string'));
    return fridgle.save(entries);
  },
};
