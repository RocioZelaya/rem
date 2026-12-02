import { all, first, restore, run, snapshot, tx } from './index';
import { notes } from './notes';
import type { ItemRow, MedRow, NoteRow } from './types';
import { newId } from '@/lib/random';
import { EVERY_DAY, occursOn, parseRule, type Rule } from '@/lib/recurrence';
import { t } from '@/i18n';

/**
 * Lista diaria: medicamentos + checklists fijadas que tocan ese día.
 * Lo tachado se guarda en daily_log por fecha, así que al día siguiente vuelve a aparecer solo.
 */
/** 'plant' no se guarda en daily_log: tacharla es regarla (plant_waterings) */
export type DailyKind = 'med' | 'item' | 'quest' | 'plant';

export interface DailyEntry {
  kind: DailyKind;
  id: string;
  label: string;
  done: boolean;
}

export interface DailyGroup {
  key: string;
  /** null para el grupo de medicamentos (lo titula la tarjeta) */
  title: string | null;
  rule: Rule | null;
  start: string | null;
  entries: DailyEntry[];
}

const dueOn = (rule: string | null, start: string | null, date: string) =>
  !rule || occursOn(parseRule(rule), start ?? date, date);

function doneSet(date: string) {
  const rows = all<{ kind: DailyKind; ref_id: string }>('SELECT kind, ref_id FROM daily_log WHERE date = ?', [date]);
  return new Set(rows.map((r) => `${r.kind}:${r.ref_id}`));
}

/**
 * Ítems de una checklist fijada que tocan en `date`: los que tienen regla propia siguen la suya,
 * el resto hereda la de la checklist (todos los días si no tiene).
 */
export function dueItems(note: Pick<NoteRow, 'rule' | 'rule_start'>, items: ItemRow[], date: string): ItemRow[] {
  const noteDue = dueOn(note.rule ?? JSON.stringify(EVERY_DAY), note.rule_start, date);
  return items.filter((i) => (i.rule ? dueOn(i.rule, i.rule_start ?? note.rule_start, date) : noteDue));
}

export const daily = {
  forDay(date: string): DailyGroup[] {
    const done = doneSet(date);
    const groups: DailyGroup[] = [];

    const medList = meds.list().filter((m) => dueOn(m.rule, m.rule_start, date));
    groups.push({
      key: 'meds',
      title: null,
      rule: null,
      start: null,
      entries: medList.map((m) => ({ kind: 'med', id: m.id, label: m.name, done: done.has(`med:${m.id}`) })),
    });

    for (const n of notes.pinned()) {
      const items = dueItems(n, notes.items(n.id), date);
      if (items.length === 0) continue;
      const mixed = items.some((i) => i.rule);
      groups.push({
        key: n.id,
        title: n.title || t('common.untitledList'),
        // con ítems de frecuencias distintas no se muestra una sola regla
        rule: mixed ? null : parseRule(n.rule),
        start: n.rule_start,
        entries: items.map((i) => ({ kind: 'item', id: i.id, label: i.text, done: done.has(`item:${i.id}`) })),
      });
    }
    return groups;
  },

  /** Fechas en las que se marcó algo de ese tipo (para rachas) */
  doneDates: (kind: DailyKind) => new Set(all<{ date: string }>('SELECT date FROM daily_log WHERE kind = ?', [kind]).map((r) => r.date)),

  setDone: (kind: DailyKind, id: string, date: string, isDone: boolean) =>
    isDone
      ? run('INSERT OR IGNORE INTO daily_log (kind, ref_id, date, done_at) VALUES (?,?,?,?)', [kind, id, date, Date.now()])
      : run('DELETE FROM daily_log WHERE kind = ? AND ref_id = ? AND date = ?', [kind, id, date]),
};

export const meds = {
  list: () => all<MedRow>('SELECT id, name, sort, rule, rule_start, remind_at FROM medications ORDER BY sort, name'),
  add(name: string, rule: Rule = EVERY_DAY, start: string | null = null) {
    const max = first<{ m: number | null }>('SELECT MAX(sort) AS m FROM medications')?.m ?? 0;
    run('INSERT INTO medications (id, name, sort, rule, rule_start) VALUES (?,?,?,?,?)', [
      newId(), name.trim(), max + 1, rule.freq === 'daily' && rule.interval === 1 && !rule.until ? null : JSON.stringify(rule), start,
    ]);
  },
  update(id: string, patch: { name?: string; rule?: Rule; start?: string | null; remindAt?: string | null }) {
    if (patch.name !== undefined) run('UPDATE medications SET name = ? WHERE id = ?', [patch.name.trim(), id]);
    if (patch.remindAt !== undefined) run('UPDATE medications SET remind_at = ? WHERE id = ?', [patch.remindAt, id]);
    if (patch.rule !== undefined) {
      const isDaily = patch.rule.freq === 'daily' && patch.rule.interval === 1 && !patch.rule.until;
      run('UPDATE medications SET rule = ?, rule_start = ? WHERE id = ?', [isDaily ? null : JSON.stringify(patch.rule), patch.start ?? null, id]);
    }
  },
  /** Borra el remedio y su historial; devuelve cómo deshacerlo */
  remove(id: string): () => void {
    const snaps = [snapshot('medications', 'id = ?', [id]), snapshot('daily_log', "kind = 'med' AND ref_id = ?", [id])];
    tx(() => {
      run('DELETE FROM medications WHERE id = ?', [id]);
      run("DELETE FROM daily_log WHERE kind = 'med' AND ref_id = ?", [id]);
    });
    return () => restore(snaps);
  },
};
