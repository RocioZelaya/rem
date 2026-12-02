/** Dos toques al mismo presionable más juntos que esto cuentan como uno (DIS-12) */
export const TAP_THROTTLE_MS = 300;

/** Envuelve onPress para que un toque repetido enseguida (o encolado mientras la app estaba trabada) no se dispare dos veces */
export function throttleTap<A extends unknown[]>(fn: ((...a: A) => void) | null | undefined, last: { at: number }, now = Date.now) {
  if (!fn) return fn;
  return (...a: A) => {
    const t = now();
    if (t - last.at < TAP_THROTTLE_MS) return;
    last.at = t;
    fn(...a);
  };
}
