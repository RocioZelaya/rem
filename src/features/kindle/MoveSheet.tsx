import { toast } from '@/components/UndoToast';
import { confirm } from '@/components/sheets/dialogs';
import { books, fileNames, kindleFiles } from '@/db/kindle';
import { t } from '@/i18n';
import { getRoots } from './connection';
import { KindleOffline, kindleMessage, moveOnKindle, type MoveResult } from './device';
import { pickKindleFolder } from './FolderSheet';
import { dirOf, safeFolder } from './names';
import { canReachKindle } from './remove';
import { prettyFolder } from './scan';
import { syncKindle } from './sync';

/**
 * KIN-12: mover libros entre carpetas del Kindle. Solo con el Kindle a mano por Wi-Fi (no queda pendiente): mueve el
 * libro, su `.sdr` y su carpeta en docsettings (`moveOnKindle`), actualiza rem y vuelve a sincronizar.
 */

export interface MoveItem {
  /** ruta del libro en el Kindle */
  path: string;
  /** id del libro en la biblioteca (los "sin leer" no tienen) */
  bookId?: string | number;
}

/** Lo que cambió en rem después de mover (sin esperar a la sincronización) */
export function applyMoves(items: MoveItem[], moved: MoveResult['moved']) {
  for (const m of moved) {
    const item = items.find((i) => i.path === m.from);
    if (item?.bookId != null) books.moved(String(item.bookId), m.to);
    books.movedPath(m.from, m.to);
    kindleFiles.moved(m.from, m.to);
    fileNames.moved(m.from, m.to);
  }
}

/** "3 movidos" o "3 movidos, 1 salteado" */
export const movedText = (r: MoveResult) =>
  r.skipped ? t('kindleOrg.move.doneSkipped', { moved: r.moved.length, count: r.skipped }) : t('kindleOrg.move.done', { count: r.moved.length });

async function run(items: MoveItem[], target: string) {
  if (!safeFolder(target, getRoots())) {
    toast(t('kindleOrg.move.outside'));
    return;
  }
  const folder = prettyFolder(target);
  const ok = await confirm({
    title: t('kindleOrg.move.confirmTitle', { count: items.length, folder }),
    message: t('kindleOrg.move.confirmMessage'),
    confirmLabel: t('kindleOrg.move.confirm'),
  });
  if (!ok) return;
  toast(t('kindleOrg.move.moving', { count: items.length }));
  try {
    const r = await moveOnKindle(
      items.map((i) => i.path),
      target,
    );
    applyMoves(items, r.moved);
    toast(movedText(r));
    if (r.moved.length) syncKindle().catch(() => undefined);
  } catch (e) {
    toast(e instanceof KindleOffline ? t('kindleOrg.move.offline') : t('kindleOrg.move.failed', { message: kindleMessage(e) }));
  }
}

/**
 * Abre el explorador de carpetas del Kindle, confirma "¿mover N libros a …?", mueve y avisa "N movidos, M salteados".
 * Sin Kindle configurado avisa que hay que conectarlo (no queda pendiente).
 */
export function openMoveSheet(items: MoveItem[]): void {
  const list = items.filter((i) => !!i.path);
  if (!list.length) {
    toast(t('kindleOrg.move.noPath'));
    return;
  }
  if (!canReachKindle()) {
    toast(t('kindleOrg.move.offline'));
    return;
  }
  pickKindleFolder({
    start: dirOf(list[0].path),
    title: t('kindleOrg.move.title'),
    pickLabel: t('kindleOrg.move.pick'),
    note: t('kindleOrg.move.count', { count: list.length }),
    onPick: (target) => {
      run(list, target).catch(() => undefined);
    },
  });
}
