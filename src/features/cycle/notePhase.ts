/* NOT-09: la fase de una nota, diario o sueño sale sola del día en que se escribió */
import type { NoteRow } from '@/db/types';
import { dayKey } from '@/lib/dates';
import type { PhaseKey } from '@/theme/tokens';
import { mergePeriods, phaseOnMerged, type Period, type Prediction } from './predict';

type Written = Pick<NoteRow, 'kind' | 'entry_date' | 'created_at'>;

/** Día en que se escribió: el del diario o sueño, o el día en que se creó la nota */
export const writtenOn = (n: Written) => ((n.kind === 'diary' || n.kind === 'dream') && n.entry_date ? n.entry_date : dayKey(new Date(n.created_at)));

/** Fase del día en que se escribió, con los datos del ciclo de ahora (null si no se puede saber) */
export const notePhase = (n: Written, periods: Period[], pred: Prediction | null): PhaseKey | null =>
  phaseOnMerged(writtenOn(n), mergePeriods(periods), pred);

/** Calculador para muchas notas con las reglas unidas una sola vez */
export function phaseFinder(periods: Period[], pred: Prediction | null) {
  const merged = mergePeriods(periods);
  return (n: Written): PhaseKey | null => phaseOnMerged(writtenOn(n), merged, pred);
}
