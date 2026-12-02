import type { IgMessage, IgThreadDetail } from './parse';

/**
 * Lo que se guarda de los chats en memoria y en el teléfono: que no crezca sin tope mientras rem queda abierta.
 * Funciones puras (sin estado) para poder probarlas.
 */

/** Pasa `id` al final (lo más recién usado); devuelve una lista nueva */
export function touchOrder(order: readonly string[], id: string): string[] {
  return [...order.filter((x) => x !== id), id];
}

/** Qué ids sacar (los usados hace más tiempo primero) para quedarse con `max`; los de `keep` no se sacan nunca */
export function lruEvict(order: readonly string[], max: number, keep: ReadonlySet<string>): string[] {
  let extra = order.length - max;
  const out: string[] = [];
  for (const id of order) {
    if (extra <= 0) break;
    if (keep.has(id)) continue;
    out.push(id);
    extra--;
  }
  return out;
}

/** Los `max` mensajes más nuevos; si se recortó, el cursor de los anteriores ya no sirve (se vuelve a pedir desde el principio) */
export function trimThread(d: IgThreadDetail, max: number): IgThreadDetail {
  return d.messages.length > max ? { ...d, messages: d.messages.slice(-max), older: null } : d;
}

const sameList = (a: readonly string[] | undefined, b: readonly string[] | undefined) => {
  const x = a ?? [];
  const y = b ?? [];
  return x.length === y.length && x.every((v, i) => v === y[i]);
};

/** Lo que puede cambiar en un mensaje ya leído: el texto, la foto (las direcciones vienen firmadas y vencen) y las reacciones.
 *  La cita (`reply`), el autor y el código de un reel no cambian para el mismo id. */
const sameMessage = (a: IgMessage, b: IgMessage) => a === b || (a.id === b.id && a.at === b.at && a.kind === b.kind && a.from === b.from && a.text === b.text && a.media === b.media && sameList(a.reactions, b.reactions));

/** Comparación barata de dos lecturas del mismo chat (en vez de pasar los dos a JSON) */
export function sameThread(a: IgThreadDetail, b: IgThreadDetail): boolean {
  if (a === b) return true;
  if (
    a.messages.length !== b.messages.length ||
    a.older !== b.older ||
    a.title !== b.title ||
    a.handle !== b.handle ||
    a.fbid !== b.fbid ||
    a.me !== b.me ||
    a.canSend !== b.canSend
  )
    return false;
  // del más nuevo al más viejo: lo que cambia suele estar abajo
  for (let i = a.messages.length - 1; i >= 0; i--) if (!sameMessage(a.messages[i], b.messages[i])) return false;
  return true;
}

/** Solo las claves de `keep` (null si no hay nada que sacar: así no se reescribe) */
export function pickKeys<T>(rec: Record<string, T>, keep: (key: string) => boolean): Record<string, T> | null {
  const entries = Object.entries(rec);
  const kept = entries.filter(([k]) => keep(k));
  return kept.length === entries.length ? null : Object.fromEntries(kept);
}

/** Lo avisado (`ig_notified`): por id de chat o por `name:<nombre>`; quedan solo los de la bandeja de ahora */
export function pruneNotified(rec: Record<string, number>, ids: ReadonlySet<string>, names: ReadonlySet<string>): Record<string, number> | null {
  return pickKeys(rec, (k) => (k.startsWith('name:') ? names.has(k.slice(5)) : ids.has(k)));
}

/** Las filas `prefix<id>` cuyo id no está en `ids` */
export function staleKeys(keys: readonly string[], prefix: string, ids: ReadonlySet<string>): string[] {
  return keys.filter((k) => k.startsWith(prefix) && !ids.has(k.slice(prefix.length)));
}

/** Saca de un Map lo anotado hace más de `ttl` ms */
export function sweepOlder<K>(map: Map<K, { at: number }>, now: number, ttl: number) {
  for (const [k, v] of map) if (now - v.at >= ttl) map.delete(k);
}

/** Saca de un Map las claves que no están en `keep` */
export function keepOnly<K, V>(map: Map<K, V>, keep: ReadonlySet<K>) {
  for (const k of map.keys()) if (!keep.has(k)) map.delete(k);
}
