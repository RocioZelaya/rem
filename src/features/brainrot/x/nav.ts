import { closeSheet, useSheetStore } from '@/components/sheets/store';
import { getXAccount, sameHandle } from './account';
import { safePush } from '@/lib/nav';

/**
 * Abre el perfil de alguien de X (X-19): el tuyo va a "mi perfil", el resto a x-user.
 * Si se toca desde un hilo, las sheets se cierran antes de navegar (NAV-05).
 */
export function openXUser(handle: string | null | undefined, hint?: { name?: string | null; avatar?: string | null }) {
  const h = (handle ?? '').replace(/^@/, '').trim();
  if (!h) return;
  useSheetStore.getState().stack.forEach((e) => closeSheet(e.id));
  if (sameHandle(h, getXAccount()?.handle)) safePush('/x-profile');
  // nombre y foto del tweet tocado: el encabezado se ve completo mientras X contesta
  else safePush({ pathname: '/x-user', params: { handle: h, name: hint?.name ?? '', avatar: hint?.avatar ?? '' } });
}
