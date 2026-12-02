import { books, fileNames, kindleFiles } from '@/db/kindle';
import { getConnection } from './connection';
import { deviceAvailable, KindleMissing, KindleOffline, KindleRenamedOnly, kindleMessage, pushNameEdit, type NameEditResult } from './device';

/**
 * KIN-07: título y autor editados en rem → Kindle. Se guarda en la base primero (queda pendiente) y, si el Kindle
 * responde, se renombra el libro y se escribe su custom_metadata.lua; si no, va en la próxima sincronización.
 */

export type NameOutcome =
  /** renombrado en el Kindle (y metadatos escritos) */
  | { kind: 'renamed' }
  /** el nombre ya era ese, o chocaba con otro archivo: solo se escribieron los metadatos */
  | { kind: 'saved'; clash: boolean }
  /** el Kindle no responde (o no se sabe dónde está el libro todavía): va en la próxima sincronización */
  | { kind: 'pending' }
  /** falló otra cosa: queda pendiente y se reintenta al sincronizar */
  | { kind: 'failed'; message: string };

const outcomeOf = (r: NameEditResult): NameOutcome => (r.renamed ? { kind: 'renamed' } : { kind: 'saved', clash: r.clash });

const canTry = () => deviceAvailable && !!getConnection().host;

const failure = (e: unknown): NameOutcome => (e instanceof KindleOffline ? { kind: 'pending' } : { kind: 'failed', message: kindleMessage(e) });

/** Guarda el título/autor de un libro de la biblioteca y lo intenta mandar al Kindle */
export async function saveBookName(id: string, title: string, author: string | null): Promise<NameOutcome> {
  books.setName(id, title, author);
  const path = books.get(id)?.file_path;
  if (!path || !canTry()) return { kind: 'pending' };
  try {
    const r = await pushNameEdit({ path, title, author });
    books.nameSent(id, r.path);
    return outcomeOf(r);
  } catch (e) {
    if (e instanceof KindleRenamedOnly) books.moved(id, e.path);
    return failure(e);
  }
}

/** Lo mismo para un libro sin leer (sin fila en books: se guarda por su ruta) */
export async function saveFileName(path: string, title: string, author: string | null): Promise<NameOutcome> {
  fileNames.set(path, title, author);
  if (!canTry()) return { kind: 'pending' };
  try {
    const r = await pushNameEdit({ path, title, author });
    fileSent(path, r.path);
    return outcomeOf(r);
  } catch (e) {
    if (e instanceof KindleMissing) fileNames.sent(path, path);
    if (e instanceof KindleRenamedOnly) fileMoved(path, e.path);
    return failure(e);
  }
}

const fileSent = (from: string, to: string, pending = 0) => {
  fileNames.sent(from, to, pending);
  if (from !== to) kindleFiles.moved(from, to);
};

/** Renombrado pero sin metadatos: la ruta nueva, y sigue pendiente */
const fileMoved = (from: string, to: string) => fileSent(from, to, 1);

/**
 * Manda lo pendiente (al sincronizar, con el Kindle ya respondiendo). Devuelve cuántos se mandaron.
 * Si el Kindle deja de responder, para; un sin leer que ya no está en esa ruta deja de reintentarse.
 */
export async function pushPendingNames(): Promise<number> {
  if (!canTry()) return 0;
  let sent = 0;
  const jobs: { path: string; title: string; author: string | null; done: (to: string) => void; moved: (to: string) => void; missing?: () => void }[] = [
    ...books.pendingNames().map((b) => ({
      path: b.file_path!,
      title: b.title_custom!,
      author: b.author_custom,
      done: (to: string) => books.nameSent(b.id, to),
      moved: (to: string) => books.moved(b.id, to),
    })),
    ...fileNames.pending().map((f) => ({
      path: f.path,
      title: f.title,
      author: f.author,
      done: (to: string) => fileSent(f.path, to),
      moved: (to: string) => fileMoved(f.path, to),
      missing: () => fileNames.sent(f.path, f.path),
    })),
  ];
  for (const j of jobs) {
    try {
      const r = await pushNameEdit({ path: j.path, title: j.title, author: j.author });
      j.done(r.path);
      sent++;
    } catch (e) {
      if (e instanceof KindleOffline) break;
      if (e instanceof KindleMissing) j.missing?.();
      if (e instanceof KindleRenamedOnly) j.moved(e.path);
    }
  }
  return sent;
}
