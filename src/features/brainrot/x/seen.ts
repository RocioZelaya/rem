import { getKvJson, setKv } from '@/db';

/**
 * Tweets que ella ya vio en el feed (X-21): al recargar se muestran primero los que no vio.
 * Se guarda poco: id → cuándo se vio (en segundos), con tope de cantidad y de antigüedad.
 */
const KEY = 'x_seen_ids';
export const SEEN_MAX = 1500;
export const SEEN_TTL_MS = 3 * 24 * 60 * 60 * 1000;
/** Se escribe un rato después del último tweet visto, no con cada tarjeta */
const WRITE_DELAY_MS = 4000;

type SeenMap = Record<string, number>;

/** Saca lo de más de 3 días y, si sobran, los más viejos (función pura, para los tests) */
export function pruneSeen(map: SeenMap, now: number, max = SEEN_MAX, ttl = SEEN_TTL_MS): SeenMap {
  const min = Math.floor((now - ttl) / 1000);
  const kept = Object.entries(map).filter(([, at]) => typeof at === 'number' && at >= min);
  if (kept.length > max) kept.sort((a, b) => b[1] - a[1]).length = max;
  return Object.fromEntries(kept);
}

/** Con menos nuevos que esto, se completa con ya vistos (mejor repetir algunos que un feed vacío) */
export const MIN_FEED = 10;

/**
 * De lo que trajo X, solo los que no vio (en el orden de X); si quedan menos de MIN_FEED, se
 * completa con los ya vistos al final. Los retweets traen el id del original, así que un retweet
 * de algo ya visto cuenta como visto.
 */
export function pickFresh<T extends { id: string }>(list: T[], seen: (id: string) => boolean, limit: number, min = MIN_FEED): T[] {
  const fresh: T[] = [];
  const old: T[] = [];
  for (const t of list) (seen(t.id) ? old : fresh).push(t);
  const floor = Math.min(limit, min);
  return fresh.length >= floor ? fresh.slice(0, limit) : [...fresh, ...old.slice(0, floor - fresh.length)];
}

let map: SeenMap | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

/** No al importar: la base todavía no está abierta */
function load(): SeenMap {
  if (!map) map = pruneSeen(getKvJson<SeenMap>(KEY, {}), Date.now());
  return map;
}

export function isSeen(id: string): boolean {
  return id in load();
}

export function seenCount(): number {
  return Object.keys(load()).length;
}

/** Anota tweets vistos; se guarda después (ver `flushSeen`) */
export function markSeen(ids: string[], now = Date.now()) {
  const m = load();
  const at = Math.floor(now / 1000);
  let changed = false;
  for (const id of ids) {
    if (!id || m[id] === at) continue;
    m[id] = at;
    changed = true;
  }
  if (!changed) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(flushSeen, WRITE_DELAY_MS);
}

/** Guarda ya (al irse de la pantalla o al pasar a segundo plano), recortando antes */
export function flushSeen() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!map) return;
  map = pruneSeen(map, Date.now());
  setKv(KEY, JSON.stringify(map));
}

/** Solo para los tests */
export function resetSeenForTests() {
  if (timer) clearTimeout(timer);
  timer = null;
  map = null;
}
