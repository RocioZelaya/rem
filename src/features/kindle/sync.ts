import { setKv } from '@/db';
import { books, kindleFiles } from '@/db/kindle';
import type { AmazonEntry } from './amazon';
import { KINDLE_PATHS } from './connection';
import type { Tombstone } from './deletes';
import { pullReadingData } from './device';
import { pushPendingNames } from './edits';
import { applyDeletes, getTombstones } from './remove';

/** Cuándo fue la última sincronización (la sola al entrar a lecturas espera 6 h desde acá) */
export const KINDLE_AUTO = 'kindle_auto_sync_at';

/** KIN-08: lo borrado desde rem tampoco vuelve desde el lector de Amazon (por su ruta, o por su título si no tenía md5) */
export const amazonWithoutDeleted = (list: AmazonEntry[], tombs: Tombstone[]) => {
  const paths = new Set(tombs.flatMap((t) => (t.path ? [t.path] : [])));
  const titles = new Set(tombs.flatMap((t) => (!t.md5 && t.title ? [t.title] : [])));
  return list.filter((e) => !paths.has(e.path) && !(e.title && titles.has(e.title)));
};

/**
 * Trae estadísticas, sidecars (progreso, reseñas, subrayados), lo leído en el lector de Amazon y la lista de libros del
 * Kindle, y los guarda. Antes de guardar, borra en el Kindle lo que se borró desde rem (KIN-08). Después manda los
 * títulos/autores editados que estaban pendientes (KIN-07): recién ahí se sabe la ruta de cada libro.
 */
export async function syncKindle() {
  // KIN-08: lo borrado desde rem se borra ahora en el Kindle y no vuelve a entrar
  const { data, deleted } = await applyDeletes(await pullReadingData());
  const r = books.importFromKindle(data.summaries, data.sidecars);
  // KIN-02: después de KOReader, para no duplicar lo que ya vino de ahí
  const amazon = books.importAmazon(amazonWithoutDeleted(data.amazon ?? [], getTombstones()));
  const unread = kindleFiles.save({ ...data, sidecarTitles: data.sidecars.flatMap((s) => (s.title ? [s.title] : [])) }, KINDLE_PATHS.docsettings);
  setKv(KINDLE_AUTO, String(Date.now()));
  const names = await pushPendingNames().catch(() => 0);
  return { ...r, added: r.added + amazon.added, unread, truncated: data.truncated, names, deleted, amazonCompleted: amazon.completed };
}
