/**
 * Espera `p` como mucho `ms`; si tarda más, rechaza con `onTimeout()`. Si `p` llega tarde, se le pasa a `late`
 * (p. ej. para cerrar una conexión que ya nadie usa).
 */
export function withTimeout<T>(p: Promise<T>, ms: number, onTimeout: () => Error, late?: (v: T) => void): Promise<T> {
  let done = false;
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => {
      done = true;
      reject(onTimeout());
    }, ms);
    p.then(
      (v) => {
        clearTimeout(t);
        if (done) late?.(v);
        else resolve(v);
      },
      (e) => {
        clearTimeout(t);
        if (!done) reject(e);
      },
    );
  });
}
