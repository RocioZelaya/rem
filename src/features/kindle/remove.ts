import { getKvJson, setKv } from '@/db';
import { books, fileNames, kindleFiles } from '@/db/kindle';
import { getConnection, getRoots, KINDLE_PATHS } from './connection';
import { addTombstone, deleteTargets, DELETES_KEY, forgetName, readTombstones, reconcile, useless, withoutDeleted, type Tombstone } from './deletes';
import { deviceAvailable, KindleChanged, KindleMissing, KindleOffline, removeFromKindle } from './device';
import type { ReadingData } from './scan';

/**
 * KIN-08: borrar un libro desde rem. Se saca de rem en el momento y, si el Kindle responde, se borra el archivo y su
 * progreso/subrayados de KOReader (`.sdr`); si no, queda pendiente y se borra en la próxima sincronización.
 */

export type RemoveOutcome =
  /** borrado en el Kindle (o ya no estaba) */
  | { kind: 'deleted' }
  /** el Kindle no responde (o todavía no se sabe dónde está): se borra al sincronizar */
  | { kind: 'pending' }
  /** falló otra cosa: se reintenta al sincronizar */
  | { kind: 'failed' }
  /** la ruta no está en las carpetas con libros: solo se sacó de rem */
  | { kind: 'local' }
  /** en esa ruta hay otro archivo (o no se pudo confirmar que sea el mismo): solo se sacó de rem */
  | { kind: 'changed' };

export const getTombstones = () => readTombstones(getKvJson<unknown>(DELETES_KEY, []));
const saveTombstones = (list: Tombstone[]) => setKv(DELETES_KEY, JSON.stringify(list));
/** Cuántos libros faltan borrar del Kindle */
export const pendingDeletes = () => getTombstones().filter((t) => t.pending).length;

/** Hay Kindle configurado (no quiere decir que conteste) */
export const canReachKindle = () => deviceAvailable && !!getConnection().host;
const canTry = canReachKindle;

/** Ya no falta borrarlo; si no esconde nada de las estadísticas (los sin leer), se olvida */
const markDone = (t: Tombstone) =>
  saveTombstones(
    getTombstones().flatMap((x) => {
      if (!(x.at === t.at && x.path === t.path && x.md5 === t.md5)) return [x];
      const done = { ...x, pending: false };
      return useless(done) ? [] : [done];
    }),
  );

/** KIN-08: rem vuelve a mandar un archivo con este nombre: no se borra en la próxima sincronización */
export const forgetDeletedName = (name: string) => {
  const list = getTombstones();
  const next = forgetName(list, name);
  if (next.length !== list.length || next.some((t, i) => t !== list[i])) saveTombstones(next);
};

/** Intenta borrar en el Kindle el libro de una lápida; true si ya no está ahí */
async function tryRemove(t: Tombstone): Promise<RemoveOutcome> {
  if (!t.path) return { kind: 'pending' };
  const target = deleteTargets(t.path, getRoots(), KINDLE_PATHS.docsettings);
  // fuera de las carpetas con libros nunca se borra: queda solo sacado de rem
  if (!target) {
    markDone(t);
    return { kind: 'local' };
  }
  if (!canTry()) return { kind: 'pending' };
  try {
    await removeFromKindle(target, { md5: t.md5, size: t.size ?? null });
    markDone(t);
    return { kind: 'deleted' };
  } catch (e) {
    if (e instanceof KindleMissing) {
      markDone(t);
      return { kind: 'deleted' };
    }
    if (e instanceof KindleChanged) {
      markDone(t);
      return { kind: 'changed' };
    }
    return e instanceof KindleOffline ? { kind: 'pending' } : { kind: 'failed' };
  }
}

/** Borra un libro de la biblioteca (leyendo, terminado, abandonado) en rem y en el Kindle */
export async function removeBook(id: string): Promise<RemoveOutcome> {
  const b = books.get(id);
  if (!b) return { kind: 'deleted' };
  const t: Tombstone = { path: b.file_path, md5: b.md5, title: b.title, at: Date.now(), pending: true };
  saveTombstones(addTombstone(getTombstones(), t));
  books.remove(id);
  return tryRemove(t);
}

/** Borra un libro sin leer en rem y en el Kindle */
export async function removeUnread(path: string): Promise<RemoveOutcome> {
  const t: Tombstone = { path, md5: null, title: null, at: Date.now(), pending: true, size: kindleFiles.find(path)?.size ?? null };
  saveTombstones(addTombstone(getTombstones(), t));
  kindleFiles.drop(path);
  fileNames.remove(path);
  return tryRemove(t);
}

/**
 * Al sincronizar (el Kindle ya respondió): acomoda las lápidas con lo que vino, borra lo pendiente y devuelve los datos
 * sin los libros borrados, más cuántos se borraron ahora. Si el Kindle deja de responder, para.
 */
export async function applyDeletes(data: ReadingData): Promise<{ data: ReadingData; deleted: number }> {
  const before = getTombstones();
  if (!before.length) return { data, deleted: 0 };
  const list = reconcile(before, data.summaries, data.sidecars, data.files);
  saveTombstones(list);
  let deleted = 0;
  // lo escaneado es de antes de borrar: lo que se borra ahora tampoco entra
  const gone = new Set<string>();
  for (const t of list.filter((x) => x.pending && x.path)) {
    const r = await tryRemove(t);
    if (r.kind === 'deleted') {
      deleted++;
      gone.add(t.path!);
    }
    if (r.kind === 'pending') break;
  }
  const out = withoutDeleted(data, getTombstones());
  return {
    data: gone.size ? { ...out, files: out.files.filter((f) => !gone.has(f.path)), sidecars: out.sidecars.filter((s) => !(s.file && gone.has(s.file))) } : out,
    deleted,
  };
}
