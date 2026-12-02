import { useContext, useEffect, useState } from 'react';
import { t } from '@/i18n';
import { toast } from '../UndoToast';
import { SheetContext } from './context';
import { confirm } from './dialogs';
import { closeSheet } from './store';

/*
 * Que nada escrito se pierda: si una sheet con cambios se cierra sin tocar guardar
 * (deslizar, tocar afuera, atrás de Android), se guarda sola si se puede; si no, se pregunta.
 */

export interface DismissGuard {
  /** hay cambios sin guardar */
  dirty: boolean;
  /** lo mismo que el botón "guardar"; null si el borrador todavía no se puede guardar */
  save: (() => void) | null;
  /** aviso corto al guardarse sola ("nota guardada") */
  saved: string;
}

const guards = new Map<number, DismissGuard>();

export const setGuard = (id: number, g: DismissGuard) => guards.set(id, g);
export const dropGuard = (id: number) => guards.delete(id);

/** Con cambios que no se pueden guardar no se deja deslizar para cerrar (ahí no se puede preguntar) */
export const isLocked = (g: DismissGuard | undefined) => !!g && g.dirty && !g.save;

function saveDraft(g: DismissGuard | undefined): boolean {
  if (!g?.dirty || !g.save) return false;
  g.save();
  toast(g.saved);
  return true;
}

/** Cierre "suave" (tocar afuera, atrás): guarda, pregunta o cierra según el borrador */
export async function dismissSheet(id: number) {
  const g = guards.get(id);
  if (isLocked(g)) {
    const ok = await confirm({
      title: t('money.sheets.discardTitle'),
      message: t('money.sheets.discardMsg'),
      confirmLabel: t('money.sheets.discard'),
      destructive: true,
    });
    if (!ok) return;
  } else {
    saveDraft(g);
  }
  closeSheet(id);
}

/** La sheet ya se cerró deslizando: si había algo para guardar, se guarda */
export const saveOnDismiss = (id: number) => saveDraft(guards.get(id));

/** true si `value` cambió desde que se abrió la sheet */
export function useDirty(value: unknown): boolean {
  const now = JSON.stringify(value);
  const [initial] = useState(now);
  return now !== initial;
}

/** Registra cómo guardar el borrador de esta sheet si se cierra sin el botón */
export function useDismissGuard(guard: DismissGuard) {
  const ctx = useContext(SheetContext);
  useEffect(() => {
    ctx?.setGuard(guard);
  });
}
