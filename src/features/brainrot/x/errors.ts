import { getKvJson, setKv } from '@/db';
import { t, type MsgKey } from '@/i18n';

/**
 * Por qué falló la lectura de x.com (X-20). Se guarda el último en kv `x_last_error`
 * para poder ver qué pasó cuando X cambia su página, y se muestra en la tarjeta de error.
 */
export type XReason = 'login' | 'timeout' | 'offline' | 'empty' | 'unreadable' | 'http' | 'script';

/** Lo que la página de x.com vio: operaciones capturadas, respuestas del HTML y la dirección */
export interface XDiag {
  ops?: string[];
  ssr?: number;
  url?: string;
}

export interface XLastError {
  /** qué se estaba haciendo: feed, thread, profile… */
  step: string;
  reason: XReason;
  /** el error tal cual (en castellano, del script) */
  detail?: string;
  /** operaciones GraphQL que la página llegó a pedir */
  ops: string[];
  url: string | null;
  /** ISO */
  at: string;
}

export const X_LAST_ERROR = 'x_last_error';

/** Motivo a partir del error que manda el script ("login", "timeout", "sin conexión", "X respondió 404"…) */
export function reasonOf(raw: string | undefined): XReason {
  if (raw === 'login') return 'login';
  if (raw === 'timeout') return 'timeout';
  if (raw === 'sin conexión') return 'offline'; // i18n-ok: texto que manda el script
  if (raw && /^X respondió \d+$/.test(raw)) return 'http'; // i18n-ok: texto que manda el script
  return 'script';
}

export function saveXError(step: string, reason: XReason, diag?: XDiag | null, detail?: string) {
  const e: XLastError = { step, reason, detail, ops: diag?.ops ?? [], url: diag?.url ?? null, at: new Date().toISOString() };
  try {
    setKv(X_LAST_ERROR, JSON.stringify(e));
  } catch {
    // sin base todavía (tests, arranque): alcanza con el aviso
  }
  if (__DEV__) console.warn('[x] falló', step, reason, detail ?? '', e.ops.join(','), e.url ?? ''); // i18n-ok: log de desarrollo
  return e;
}

export const getXLastError = () => getKvJson<XLastError | null>(X_LAST_ERROR, null);

/** El motivo en el idioma de la app */
export const reasonText = (reason: XReason) => t(`x.reason.${reason}` as MsgKey);
