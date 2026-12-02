import { all, first, restore, run, snapshot } from './index';
import type { EventKind, EventOccurrence, EventRow } from './types';
import { newId } from '@/lib/random';
import { occurrences, parseRule, type Rule } from '@/lib/recurrence';

const exdatesOf = (e: EventRow): string[] => (e.exdates ? (JSON.parse(e.exdates) as string[]) : []);

export interface EventInput {
  id?: string;
  title: string;
  notes: string | null;
  date: string;
  time: string | null;
  kind: EventKind;
  rule: Rule;
  /** minutos antes para avisar; null = sin aviso */
  remind: number | null;
}

export const events = {
  get: (id: string) => first<EventRow>('SELECT * FROM events WHERE id = ?', [id]),

  /** Ocurrencias (incluidas las repeticiones) entre dos días, ordenadas por día y hora */
  between(from: string, to: string): EventOccurrence[] {
    const rows = all<EventRow>(
      `SELECT * FROM events
       WHERE (rule IS NULL AND date BETWEEN ? AND ?)
          OR (rule IS NOT NULL AND date <= ?)`,
      [from, to, to],
    );
    const out: EventOccurrence[] = [];
    for (const e of rows) {
      const rule = parseRule(e.rule);
      for (const on of occurrences(rule, e.date, from, to, exdatesOf(e))) {
        out.push({ ...e, on, recurring: rule.freq !== 'none' });
      }
    }
    return out.sort((a, b) => a.on.localeCompare(b.on) || (a.time ?? '').localeCompare(b.time ?? ''));
  },

  save(e: EventInput): string {
    const rule = e.rule.freq === 'none' ? null : JSON.stringify(e.rule);
    if (e.id) {
      run('UPDATE events SET title=?, notes=?, date=?, time=?, kind=?, rule=?, remind=? WHERE id=?', [
        e.title, e.notes, e.date, e.time, e.kind, rule, e.remind, e.id,
      ]);
      return e.id;
    }
    const id = newId();
    run('INSERT INTO events (id,title,notes,date,time,duration_min,kind,rule,exdates,remind,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [
      id, e.title, e.notes, e.date, e.time, null, e.kind, rule, null, e.remind, Date.now(),
    ]);
    return id;
  },

  /** Saca un solo día de una serie; devuelve cómo deshacerlo */
  skipDay(id: string, day: string): () => void {
    const e = events.get(id);
    if (!e) return () => {};
    const before = exdatesOf(e);
    const list = [...new Set([...before, day])];
    run('UPDATE events SET exdates = ? WHERE id = ?', [JSON.stringify(list), id]);
    return () => run('UPDATE events SET exdates = ? WHERE id = ?', [JSON.stringify(before), id]);
  },

  /** Borra el evento (toda la serie); devuelve cómo deshacerlo */
  remove(id: string): () => void {
    const snap = snapshot('events', 'id = ?', [id]);
    run('DELETE FROM events WHERE id = ?', [id]);
    return () => restore([snap]);
  },
};
