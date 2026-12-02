import type { NoteRow } from '@/db/types';
import { normalize, searchTerms } from '@/lib/text';

/**
 * Notas, checklists, diario y sueños que contienen todas las palabras buscadas (sin tildes,
 * coincidencia parcial) en el título, el texto o los ítems. Las ocultas solo se buscan por título.
 */
export function searchNotes<T extends Pick<NoteRow, 'id' | 'title' | 'body' | 'hidden'>>(
  list: T[],
  itemsByNote: Record<string, string[]>,
  query: string,
): T[] {
  const terms = searchTerms(query);
  if (!terms.length) return [];
  return list.filter((n) => {
    const text = normalize(n.hidden ? n.title : [n.title, n.body, ...(itemsByNote[n.id] ?? [])].join('\n'));
    return terms.every((t) => text.includes(t));
  });
}
