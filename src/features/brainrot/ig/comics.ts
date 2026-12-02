import { AppState } from 'react-native';
import { create } from 'zustand';
import { getKvJson, setKv } from '@/db';
import type { IgApi } from './IgBridge';
import type { IgPerson } from './inbox';
import type { ViewerItem } from './media';
import { loadUserPosts } from './profile';

/**
 * Cómics (IG-20): un par de cuentas elegidas y sus posts que todavía no viste en rem.
 * Visto = por cuenta: hasta qué post (fecha) viste todo, más los más nuevos que ya abriste sueltos.
 * Todo vive en kv: las cuentas, lo visto y lo último leído (para el puntito sin pedir nada).
 */

/** Las cuentas elegidas, lo visto y lo último leído sobreviven a cerrar sesión (`resetIgData` los conserva, v3.28) */
const PEOPLE = 'ig_comics_people';
const SEEN = 'ig_comics_seen';
const CACHE = 'ig_comics_cache';

/** Se relee como mucho cada 10 min */
export const COMICS_STALE_MS = 10 * 60_000;
/** Al elegir una cuenta, cuentan como nuevos sus posts de las últimas 2 semanas */
const FRESH_S = 14 * 24 * 3600;
/** Cuántos posts sueltos abiertos se recuerdan por cuenta */
const OPENED_MAX = 40;

/** Lo visto de una cuenta: todo hasta `at` (taken_at, s) y además estos posts (pk) más nuevos */
export interface ComicSeen {
  at: number;
  opened: string[];
}

/** Un post de cómics: `cover` es la portada en ~1080 px (no la más grande: la lista pesaba demasiado, v3.28) */
export type ComicItem = ViewerItem & { cover?: string | null };

interface ComicsCache {
  /** última lectura completa (ms) */
  at: number;
  posts: Record<string, ComicItem[]>;
}

interface ComicsStore {
  people: IgPerson[];
  posts: Record<string, ComicItem[]>;
  seen: Record<string, ComicSeen>;
  at: number;
  hydrated: boolean;
  /** cuentas que se están leyendo y las que fallaron (con el motivo) */
  busy: Record<string, true>;
  errors: Record<string, string>;
}

export const useComics = create<ComicsStore>(() => ({ people: [], posts: {}, seen: {}, at: 0, hydrated: false, busy: {}, errors: {} }));

/** Lo guardado en el teléfono (al abrir la tab: así el puntito se calcula sin pedir nada) */
export function hydrateComics(nowMs = Date.now()) {
  if (useComics.getState().hydrated) return;
  const cache = getKvJson<ComicsCache>(CACHE, { at: 0, posts: {} });
  const people = getKvJson<IgPerson[]>(PEOPLE, []);
  const stored = getKvJson<Record<string, ComicSeen>>(SEEN, {});
  // una cuenta elegida sin nada visto (p. ej. lo visto se borró al cerrar sesión antes de v3.28) no muestra
  // sus 12 posts como nuevos: cuenta como recién elegida (las últimas 2 semanas)
  const missing = people.filter((p) => !stored[p.id]);
  const seen = missing.length ? { ...stored, ...Object.fromEntries(missing.map((p) => [p.id, freshSeen(nowMs)])) } : stored;
  useComics.setState({ people, seen, posts: cache.posts, at: cache.at, hydrated: true });
  if (missing.length) saveSeen();
}

export function resetComics() {
  // una carga en curso (de antes de cerrar sesión) ya no guarda nada: pisaría las cuentas elegidas con []
  generation++;
  // lo visto pendiente se escribe (sobrevive a cerrar sesión)
  flushComicsSeen();
  useComics.setState({ people: [], posts: {}, seen: {}, at: 0, hydrated: false, busy: {}, errors: {} });
}

const savePosts = () => {
  const { at, posts } = useComics.getState();
  setKv(CACHE, JSON.stringify({ at, posts }));
};
const saveSeen = () => {
  clearSeenTimer();
  setKv(SEEN, JSON.stringify(useComics.getState().seen));
};

/**
 * Mirar cómics en el visor marca cada post al instante en memoria, pero la escritura en kv se agrupa
 * (IG-20: escribir en cada página trababa el deslizar). Se escribe a los 1,5 s quieta o al volver a la lista.
 */
export const SEEN_SAVE_MS = 1500;
let seenTimer: ReturnType<typeof setTimeout> | null = null;
function clearSeenTimer() {
  if (seenTimer) clearTimeout(seenTimer);
  seenTimer = null;
}
function saveSeenSoon() {
  clearSeenTimer();
  seenTimer = setTimeout(saveSeen, SEEN_SAVE_MS);
}
/** Escribe ya lo visto pendiente (al volver a la lista de cómics) */
export function flushComicsSeen() {
  if (seenTimer) saveSeen();
}
// si rem pasa a segundo plano (y Android la cierra), lo visto pendiente no se pierde
const appStateSub = AppState.addEventListener('change', (state) => {
  if (state !== 'active') flushComicsSeen();
});
// en desarrollo, al recargar el módulo en caliente no queda un oyente por cada versión vieja
if (__DEV__) (module as unknown as { hot?: { dispose: (cb: () => void) => void } } | undefined)?.hot?.dispose(() => appStateSub.remove());

/** Lo visto de una cuenta recién elegida: lo de hace más de 2 semanas ya no cuenta como nuevo */
export const freshSeen = (nowMs = Date.now()): ComicSeen => ({ at: Math.floor(nowMs / 1000) - FRESH_S, opened: [] });

/** Elegir o sacar una cuenta: se guarda al instante */
export function setComicPeople(list: IgPerson[], nowMs = Date.now()) {
  const { seen, posts } = useComics.getState();
  const ids = new Set(list.map((p) => p.id));
  const nextSeen = Object.fromEntries(list.map((p) => [p.id, seen[p.id] ?? freshSeen(nowMs)]));
  const nextPosts = Object.fromEntries(Object.entries(posts).filter(([id]) => ids.has(id)));
  useComics.setState({ people: list, seen: nextSeen, posts: nextPosts });
  setKv(PEOPLE, JSON.stringify(list));
  saveSeen();
  savePosts();
}

/** Más nuevo primero; los fijados del perfil van por su fecha (no arriba de todo) */
export const byNewest = <T extends ViewerItem>(posts: T[]) => [...posts].sort((a, b) => (b.takenAt ?? 0) - (a.takenAt ?? 0));

const isSeen = (p: ViewerItem, s: ComicSeen | undefined) => (p.takenAt ?? 0) <= (s?.at ?? 0) || (!!p.pk && !!s?.opened.includes(p.pk));

/** Los posts que no viste en rem, el más nuevo primero */
export const unseenPosts = <T extends ViewerItem>(posts: T[] | undefined, seen: ComicSeen | undefined) => byNewest((posts ?? []).filter((p) => !isSeen(p, seen)));

/** Hay algo nuevo en alguna de las cuentas elegidas (para el puntito) */
export const hasNewComics = (people: IgPerson[], posts: Record<string, ViewerItem[]>, seen: Record<string, ComicSeen>) =>
  people.some((p) => unseenPosts(posts[p.id], seen[p.id]).length > 0);

/**
 * Marca un post como visto. Si con eso viste todos los nuevos hasta él (del más viejo al más nuevo),
 * la fecha de "visto hasta" avanza y la lista de sueltos se achica.
 */
export function withOpened(seen: ComicSeen | undefined, post: ViewerItem, posts: ViewerItem[]): ComicSeen {
  const s: ComicSeen = { at: seen?.at ?? 0, opened: [...(seen?.opened ?? [])] };
  if (!post.pk || isSeen(post, s)) return s;
  s.opened.push(post.pk);
  const pending = [...posts].filter((p) => (p.takenAt ?? 0) > s.at).sort((a, b) => (a.takenAt ?? 0) - (b.takenAt ?? 0));
  for (const p of pending) {
    if (!p.pk || !s.opened.includes(p.pk)) break;
    s.at = p.takenAt ?? s.at;
  }
  const byPk = new Map(posts.map((p) => [p.pk, p]));
  s.opened = s.opened.filter((pk) => (byPk.get(pk)?.takenAt ?? Infinity) > s.at).slice(-OPENED_MAX);
  return s;
}

/**
 * Lo abriste en el visor: deja de figurar como nuevo. `now` (mantener apretado "ya lo leí", v3.28) lo escribe ya
 * en vez de agruparlo con los demás.
 */
export function markComicSeen(userId: string, post: ViewerItem, now = false) {
  const { seen, posts } = useComics.getState();
  const next = withOpened(seen[userId], post, posts[userId] ?? []);
  if (JSON.stringify(next) === JSON.stringify(seen[userId])) return;
  useComics.setState({ seen: { ...seen, [userId]: next } });
  if (now) saveSeen();
  else saveSeenSoon();
}

let running: Promise<void> | null = null;
/** Sube con cada `resetComics` (cerrar sesión) */
let generation = 0;
/** Último intento (aunque haya fallado): si no se pudo leer, se espera 1 min antes de reintentar solo */
let triedAt = 0;
const RETRY_MS = 60_000;

/** Lee los últimos posts de cada cuenta elegida (de a una), si pasaron 10 min o `force` */
export function loadComics(ig: IgApi, force = false): Promise<void> {
  hydrateComics();
  // forzado (p. ej. recién elegiste una cuenta): la carga en curso usa la lista vieja, así que después va otra
  if (running) return force ? running.then(() => loadComics(ig, true)) : running;
  const gen = generation;
  const { people, at } = useComics.getState();
  if (!people.length || (!force && (Date.now() - at < COMICS_STALE_MS || Date.now() - triedAt < RETRY_MS))) return Promise.resolve();
  triedAt = Date.now();
  running = (async () => {
    let ok = 0;
    for (const p of people) {
      if (gen !== generation) return;
      useComics.setState((s) => ({ busy: { ...s.busy, [p.id]: true } }));
      try {
        const r = await loadUserPosts(ig, p.username);
        // si mientras tanto la sacaste, no vuelve
        if (!useComics.getState().people.some((x) => x.id === p.id)) continue;
        useComics.setState((s) => {
          const { [p.id]: _, ...errors } = s.errors;
          const people = r.avatar ? s.people.map((x) => (x.id === p.id ? { ...x, avatar: r.avatar } : x)) : s.people;
          return { posts: { ...s.posts, [p.id]: r.items }, errors, people };
        });
        ok++;
      } catch (e) {
        useComics.setState((s) => ({ errors: { ...s.errors, [p.id]: e instanceof Error ? e.message : String(e) } }));
      } finally {
        useComics.setState((s) => {
          const { [p.id]: _, ...busy } = s.busy;
          return { busy };
        });
      }
    }
    if (gen !== generation) return;
    // si no se pudo leer ninguna, se reintenta la próxima vez (no se esperan 10 min)
    if (ok) useComics.setState({ at: Date.now() });
    setKv(PEOPLE, JSON.stringify(useComics.getState().people));
    savePosts();
  })().finally(() => {
    running = null;
  });
  return running;
}
