import { getKv, setKv, useQuery } from '@/db';
import type { XAccount } from './types';

/** La cuenta de X que la usuaria confirmó después del login */
const KEY = 'x_account';
/** Muestra la WebView de X en una esquina para ver qué hace rem */
export const X_DEBUG = 'x_debug';

export function getXAccount(): XAccount | null {
  try {
    const raw = getKv(KEY);
    return raw ? (JSON.parse(raw) as XAccount) : null;
  } catch {
    return null;
  }
}

export const saveXAccount = (a: XAccount | null) => setKv(KEY, a ? JSON.stringify(a) : '');

export const useXAccount = () => useQuery(getXAccount);

/** Compara usuarios de X sin importar mayúsculas ni la @ */
export const sameHandle = (a?: string | null, b?: string | null) =>
  !!a && !!b && a.replace(/^@/, '').toLowerCase() === b.replace(/^@/, '').toLowerCase();
