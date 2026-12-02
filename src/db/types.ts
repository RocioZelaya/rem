import type { PhaseKey } from '@/theme/tokens';

export type EventKind = 'evento' | 'cita';

export interface EventRow {
  id: string;
  title: string;
  notes: string | null;
  /** Primer día de la serie (o el único si no se repite) */
  date: string;
  time: string | null;
  duration_min: number | null;
  kind: EventKind;
  /** JSON de Rule o null */
  rule: string | null;
  /** JSON string[] de fechas excluidas de la serie */
  exdates: string | null;
  /** minutos antes para avisar (0 = a la hora); null = sin aviso */
  remind: number | null;
}

/** Una aparición concreta de un evento en un día */
export interface EventOccurrence extends EventRow {
  on: string;
  recurring: boolean;
}

export interface MedRow {
  id: string;
  name: string;
  sort: number;
  rule: string | null;
  rule_start: string | null;
  /** hora del aviso ("HH:mm"); null = sin aviso */
  remind_at: string | null;
}

export type NoteKind = 'note' | 'checklist' | 'diary' | 'dream';
export type PaperStyle = 'torn' | 'ruled' | 'taped' | 'pinned';
export const PAPER_STYLES: PaperStyle[] = ['torn', 'ruled', 'taped', 'pinned'];

export interface NoteRow {
  id: string;
  kind: NoteKind;
  title: string;
  body: string;
  /** sin uso desde v3.24 (la fase se calcula, NOT-09) */
  phase: PhaseKey | null;
  /** 1 = aparece en fases, en la fase del día en que se escribió (NOT-09) */
  in_phases: number;
  paper_style: PaperStyle;
  created_at: number;
  updated_at: number;
  sort: number;
  pinned_daily: number;
  rule: string | null;
  rule_start: string | null;
  entry_date: string | null;
  lucid: number;
  /** 1 = la vista previa no muestra el contenido */
  hidden: number;
  /** checklists fijadas: hora del aviso ("HH:mm"); null = sin aviso */
  remind_at: string | null;
}

export interface ItemRow {
  id: string;
  note_id: string;
  text: string;
  done: number;
  sort: number;
  /** Regla propia (JSON) o null si hereda la de la checklist */
  rule: string | null;
  rule_start: string | null;
}

export interface RecipeRow {
  id: string;
  phase: PhaseKey;
  category: string;
  title: string;
  /** JSON string[] */
  ingredients: string;
  note: string | null;
  favorite: number;
  source: 'seed' | 'import' | 'user';
}
/** Receta tal como la usa la app */
export type Recipe = Omit<RecipeRow, 'ingredients'> & { ingredients: string[] };

// claves guardadas de las categorías del recetario (se muestran con categoryLabel) i18n-ok
export const RECIPE_CATEGORIES = ['Desayunos', 'Sopas y cremas', 'Al horno / sartén', 'Tartas', 'Wraps', 'Ensaladas'];

export interface PeriodRow {
  id: string;
  start_date: string;
  end_date: string | null;
  source: 'hc' | 'flo' | 'manual';
  /** inicio original en Flo/Health Connect (también en una de Flo que corregiste a mano) */
  hc_key: string | null;
}
