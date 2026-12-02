import { all, first, restore, run, snapshot, tx } from './index';
import type { ItemRow, NoteKind, NoteRow, PaperStyle } from './types';
import { newId } from '@/lib/random';
import type { Rule } from '@/lib/recurrence';

export interface NoteInput {
  id?: string;
  kind: NoteKind;
  title: string;
  body: string;
  /** mostrar en fases (NOT-09) */
  inPhases: boolean;
  paper_style: PaperStyle;
  /** Solo checklists: fijar en dailies con esta regla */
  /** remindAt: hora del aviso diario ("HH:mm") o null sin aviso */
  pinned?: { rule: Rule; start: string; remindAt?: string | null } | null;
  /** Diario y sueños: día de la entrada */
  entry_date?: string | null;
  /** Sueños: fue lúcido */
  lucid?: boolean;
}

export interface ItemInput {
  id?: string;
  text: string;
  done: boolean;
  /** Regla propia del ítem; null = hereda la de la checklist */
  rule?: Rule | null;
  ruleStart?: string | null;
}

/** Los papelitos del corcho (el diario y los sueños tienen su propia vista) */
const PAPER_KINDS = "('note', 'checklist')";

export const notes = {
  /** Ocultar o mostrar el contenido en la vista previa (se recuerda) */
  /** hora del aviso de una checklist fijada ("HH:mm") o null */
  setRemindAt: (id: string, at: string | null) => run('UPDATE notes SET remind_at = ? WHERE id = ?', [at, id]),
  setHidden: (id: string, hidden: boolean) => run('UPDATE notes SET hidden = ? WHERE id = ?', [hidden ? 1 : 0, id]),
  list(kind?: NoteKind): NoteRow[] {
    if (kind === 'diary' || kind === 'dream') {
      return all<NoteRow>('SELECT * FROM notes WHERE kind = ? ORDER BY entry_date DESC, updated_at DESC', [kind]);
    }
    return kind
      ? all<NoteRow>('SELECT * FROM notes WHERE kind = ? ORDER BY sort, updated_at DESC', [kind])
      : all<NoteRow>(`SELECT * FROM notes WHERE kind IN ${PAPER_KINDS} ORDER BY sort, updated_at DESC`);
  },
  /** Todo lo de notas (para buscar): papelitos en su orden y después el diario, lo más nuevo primero */
  all: () => all<NoteRow>(`SELECT * FROM notes ORDER BY kind IN ${PAPER_KINDS} DESC, sort, entry_date DESC, updated_at DESC`),
  /** Textos de los ítems de todas las checklists, por nota */
  allItems(): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const i of all<Pick<ItemRow, 'note_id' | 'text'>>('SELECT note_id, text FROM checklist_items ORDER BY sort')) (out[i.note_id] ??= []).push(i.text);
    return out;
  },
  /** Checklists fijadas en dailies */
  pinned: () => all<NoteRow>("SELECT * FROM notes WHERE kind = 'checklist' AND pinned_daily = 1 ORDER BY sort"),
  /** Lo que se muestra en fases (cada pantalla filtra por la fase calculada, NOT-09): papelitos en su orden y después el diario */
  inPhases: () =>
    all<NoteRow>(`SELECT * FROM notes WHERE in_phases = 1 ORDER BY kind IN ${PAPER_KINDS} DESC, sort, entry_date DESC, updated_at DESC`),
  /** Entradas de diario o sueños de un día */
  journalOn: (date: string) => all<NoteRow>("SELECT * FROM notes WHERE kind IN ('diary', 'dream') AND entry_date = ?", [date]),
  get: (id: string) => first<NoteRow>('SELECT * FROM notes WHERE id = ?', [id]),
  items: (noteId: string) => all<ItemRow>('SELECT * FROM checklist_items WHERE note_id = ? ORDER BY sort', [noteId]),

  save(n: NoteInput, items?: ItemInput[]): string {
    const id = n.id ?? newId();
    const now = Date.now();
    const pinned = n.kind === 'checklist' && n.pinned ? 1 : 0;
    const rule = pinned && n.pinned ? JSON.stringify(n.pinned.rule) : null;
    const start = pinned && n.pinned ? n.pinned.start : null;
    // sin remindAt (undefined) se conserva el aviso que ya tenía: editar la nota no lo borra
    const keepRemind = () => (n.id ? (first<{ remind_at: string | null }>('SELECT remind_at FROM notes WHERE id = ?', [n.id])?.remind_at ?? null) : null);
    const remindAt = pinned && n.pinned ? (n.pinned.remindAt === undefined ? keepRemind() : n.pinned.remindAt) : null;
    const lucid = n.lucid ? 1 : 0;
    tx(() => {
      if (n.id) {
        run(
          'UPDATE notes SET kind=?, title=?, body=?, in_phases=?, paper_style=?, pinned_daily=?, rule=?, rule_start=?, remind_at=?, entry_date=?, lucid=?, updated_at=? WHERE id=?',
          [n.kind, n.title, n.body, n.inPhases ? 1 : 0, n.paper_style, pinned, rule, start, remindAt, n.entry_date ?? null, lucid, now, id],
        );
      } else {
        // las notas nuevas van primero
        run('UPDATE notes SET sort = sort + 1');
        run(
          'INSERT INTO notes (id,kind,title,body,in_phases,paper_style,pinned_daily,rule,rule_start,remind_at,entry_date,lucid,sort,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0,?,?)',
          [id, n.kind, n.title, n.body, n.inPhases ? 1 : 0, n.paper_style, pinned, rule, start, remindAt, n.entry_date ?? null, lucid, now, now],
        );
      }
      if (items) {
        // se conservan los ids existentes para no perder lo tachado hoy en dailies
        const keep = items.filter((i) => i.id).map((i) => i.id!);
        const old = all<{ id: string }>('SELECT id FROM checklist_items WHERE note_id = ?', [id]);
        for (const o of old) if (!keep.includes(o.id)) run('DELETE FROM checklist_items WHERE id = ?', [o.id]);
        items.forEach((it, i) => {
          const itemRule = it.rule ? JSON.stringify(it.rule) : null;
          const itemStart = it.rule ? (it.ruleStart ?? start ?? null) : null;
          if (it.id) {
            run('UPDATE checklist_items SET text=?, done=?, sort=?, rule=?, rule_start=? WHERE id=?', [
              it.text,
              it.done ? 1 : 0,
              i,
              itemRule,
              itemStart,
              it.id,
            ]);
          } else {
            run('INSERT INTO checklist_items (id,note_id,text,done,sort,rule,rule_start) VALUES (?,?,?,?,?,?,?)', [
              newId(),
              id,
              it.text,
              it.done ? 1 : 0,
              i,
              itemRule,
              itemStart,
            ]);
          }
        });
      }
    });
    return id;
  },

  /** Guarda el orden manual después de arrastrar */
  reorder: (ids: string[]) => tx(() => ids.forEach((id, i) => run('UPDATE notes SET sort = ? WHERE id = ?', [i, id]))),

  toggleItem: (itemId: string, done: boolean) => run('UPDATE checklist_items SET done = ? WHERE id = ?', [done ? 1 : 0, itemId]),

  /** Borra la nota con sus ítems y su historial de dailies; devuelve cómo deshacerlo */
  remove(id: string): () => void {
    const LOG = "kind = 'item' AND ref_id IN (SELECT id FROM checklist_items WHERE note_id = ?)";
    // en este orden se restauran: primero la nota, después lo que cuelga de ella
    const snaps = [snapshot('notes', 'id = ?', [id]), snapshot('checklist_items', 'note_id = ?', [id]), snapshot('daily_log', LOG, [id])];
    tx(() => {
      run(`DELETE FROM daily_log WHERE ${LOG}`, [id]);
      run('DELETE FROM checklist_items WHERE note_id = ?', [id]);
      run('DELETE FROM notes WHERE id = ?', [id]);
    });
    return () => restore(snaps);
  },
};
