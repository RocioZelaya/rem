import { periods } from '@/db/cycle';
import { removePeriod, writePeriod } from './healthConnect';

/**
 * Anotar la regla desde rem: queda en la base y, cuando tiene inicio y fin, se copia a Health Connect
 * (en segundo plano; si no hay permiso de escritura, no pasa nada).
 */

/**
 * Deja Health Connect igual que rem: una regla nacida en rem y cerrada se escribe; si se borró, se reabrió
 * o vino de Flo (Flo ya tiene la suya), se saca la copia de rem.
 */
function mirror(id: string) {
  const p = periods.get(id);
  if (p?.end_date && p.source === 'manual' && !p.hc_key) writePeriod(p.id, p.start_date, p.end_date);
  else removePeriod(id);
}

/** "me vino": abre una regla ese día */
export const startPeriod = (date: string) => periods.addManual(date, null);

/** Corrige inicio y fin (también "terminó" sobre la regla abierta). Devuelve cómo deshacerlo */
export function editPeriod(id: string, start: string, end: string | null): () => void {
  const undo = periods.edit(id, start, end);
  mirror(id);
  return () => {
    undo();
    mirror(id);
  };
}

/** Borra una regla anotada a mano. Devuelve cómo deshacerlo */
export function deletePeriod(id: string): () => void {
  const undo = periods.remove(id);
  mirror(id);
  return () => {
    undo();
    mirror(id);
  };
}
