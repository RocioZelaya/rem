import { create } from 'zustand';
import { all, getKvJson, run, setKv } from '@/db';
import { msg, t } from '@/i18n';
import { offlineThreadingId, type GqlOp } from './gql';
import { IgError } from './error';
import type { IgApi } from './IgBridge';
import {
  isOwnPreview,
  mergeMessages,
  parseInbox,
  parseOlder,
  parseStories,
  parseThread,
  type IgMessage,
  type IgStoryItem,
  type IgStoryReel,
  type IgThread,
  type IgThreadDetail,
} from './parse';
import { getIgWeb } from './session';
import { notifyIgThreads, pruneIgNotified } from '@/features/notify/ig';
import { keepOnly, lruEvict, pickKeys, sameThread, staleKeys, sweepOlder, touchOrder, trimThread } from './threadCache';

export type { IgMessage, IgStoryItem, IgStoryReel, IgThread, IgThreadDetail };

export interface IgPerson {
  id: string;
  username: string;
  name: string;
  avatar: string | null;
}

/* ---------- fechas ---------- */

const hhmm = (d: Date) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
const dayStart = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);

/** Hace cuánto, corto: "ahora", "5 min", "3 h", "2 d", "4 sem" */
export function agoLabel(at: number, now = Date.now()): string {
  if (!at) return '';
  const min = Math.floor((now - at) / 60000);
  if (min < 1) return t('ig.ago.now');
  if (min < 60) return t('ig.ago.min', { n: min });
  const h = Math.floor(min / 60);
  if (h < 24) return t('ig.ago.hours', { n: h });
  const d = Math.floor(h / 24);
  return d < 7 ? t('ig.ago.days', { n: d }) : t('ig.ago.weeks', { n: Math.floor(d / 7) });
}

/** Separador de fecha del chat: "hoy 14:05", "ayer 21:10", "vie 30 oct 18:00" (con año si no es este) */
export function stampLabel(at: number, now = Date.now()): string {
  const d = new Date(at);
  const days = Math.round((dayStart(now) - dayStart(at)) / 86400000);
  if (days === 0) return t('ig.stamp.today', { time: hhmm(d) });
  if (days === 1) return t('ig.stamp.yesterday', { time: hhmm(d) });
  const year = d.getFullYear() !== new Date(now).getFullYear() ? ` ${d.getFullYear()}` : '';
  const { days: dayNames, months } = msg().ig.stamp;
  return t('ig.stamp.date', {
    day: dayNames[d.getDay()],
    date: d.getDate(),
    month: months[d.getMonth()],
    year,
    time: hhmm(d),
  });
}

/** Línea de tiempo del chat: mensajes y separadores de fecha */
export type IgTimelineRow = { kind: 'stamp'; t: string; key: string } | { kind: 'msg'; m: IgMessage; key: string; showName: boolean };

/** Entre dos mensajes que pasó más de esto (o cambió el día) va un separador con la fecha, como en Instagram */
const GAP_MS = 60 * 60 * 1000;

export function timeline(d: IgThreadDetail, now = Date.now()): IgTimelineRow[] {
  const rows: IgTimelineRow[] = [];
  let lastAt = 0;
  let lastFrom = '';
  for (const m of d.messages) {
    if (!lastAt || m.at - lastAt > GAP_MS || dayStart(m.at) !== dayStart(lastAt)) {
      rows.push({ kind: 'stamp', t: stampLabel(m.at, now), key: `s${m.id}` });
      lastFrom = '';
    }
    // se muestra quién habla cuando cambia la persona, y siempre arriba de un reel o post compartido
    const shared = m.kind === 'clip' || m.kind === 'post' || m.kind === 'story';
    const who = m.user ?? m.from;
    rows.push({
      kind: 'msg',
      m,
      key: m.id,
      showName: !m.mine && m.kind !== 'info' && (who !== lastFrom || shared),
    });
    lastFrom = m.kind === 'info' ? '' : who;
    lastAt = m.at;
  }
  return rows;
}

/** Reacciones de una burbuja: las que muestra Instagram más la que acabás de mandar desde rem (sin repetir) */
export function bubbleReactions(fromPage: string[] | undefined, mine: string | undefined): string[] {
  const list = [...(fromPage ?? [])];
  // "❤" y "❤️ 2" son la misma: se compara sin el selector de variante ni el número
  const bare = (r: string) => r.replace(/️/g, '').replace(/[\s\d]+$/, '');
  if (mine && !list.some((r) => bare(r) === bare(mine))) list.push(mine);
  return list;
}

/* ---------- estado en memoria + caché local ---------- */

const INBOX_CACHE = 'ig_inbox_v2';
const PEOPLE = 'ig_story_people';
/** Por chat, el momento (ms) del mensaje más nuevo que viste en rem */
const THREAD_SEEN = 'ig_thread_seen';

interface IgStore {
  inbox: IgThread[];
  inboxAt: number;
  threads: Record<string, IgThreadDetail>;
  stories: Record<string, IgStoryReel>;
  storiesAt: number;
  /** Último intento (aunque haya fallado): evita reintentar en loop */
  inboxTriedAt: number;
  storiesTriedAt: number;
  /** Qué se está leyendo ahora (`inbox`, `stories`, `thread:<id>`, `older:<id>`) */
  busy: Record<string, true>;
}

export const useIgStore = create<IgStore>(() => ({
  // la caché se carga al abrir la tab (hydrateInbox): al importar este módulo la base todavía no está abierta
  inbox: [],
  inboxAt: 0,
  threads: {},
  stories: {},
  storiesAt: 0,
  inboxTriedAt: 0,
  storiesTriedAt: 0,
  busy: {},
}));

/** Marca qué se está leyendo mientras corre `fn` (para las rueditas) */
async function tracking<T>(key: string, fn: () => Promise<T>): Promise<T> {
  useIgStore.setState((s) => ({ busy: { ...s.busy, [key]: true } }));
  try {
    return await fn();
  } finally {
    useIgStore.setState((s) => {
      const { [key]: _, ...rest } = s.busy;
      return { busy: rest };
    });
  }
}

/**
 * Cómics (IG-20; los mismos nombres que en `comics.ts`): las cuentas elegidas, lo visto y lo último leído
 * sobreviven a cerrar sesión (v3.28: borrar lo visto hacía que todos los posts volvieran a ser nuevos)
 */
export const COMICS_KEEP = ['ig_comics_people', 'ig_comics_seen', 'ig_comics_cache'] as const;

/** Al cerrar sesión no queda nada de esa cuenta (chats, guardados, colecciones, lo visto) */
export function resetIgData() {
  useIgStore.setState({
    inbox: [],
    inboxAt: 0,
    threads: {},
    stories: {},
    storiesAt: 0,
    inboxTriedAt: 0,
    storiesTriedAt: 0,
    busy: {},
  });
  threadOrder = [];
  prefetchedAt.clear();
  newestKnown.clear();
  pendingOtid.clear();
  // quiénes elegiste (stories y cómics) y lo visto en cómics se conserva; lo leído y lo visto de esa cuenta, no
  run("DELETE FROM kv WHERE key LIKE 'ig\\_%' ESCAPE '\\' AND key NOT IN (?, ?, ?, ?)", [PEOPLE, ...COMICS_KEEP]);
  import('./comics').then((m) => m.resetComics()).catch(() => {});
}

let oldCachesCleared = false;

/** Muestra la última bandeja guardada mientras se lee la nueva */
export function hydrateInbox() {
  // las cachés de antes de v3.11 (leídas del HTML) ya no sirven
  if (!oldCachesCleared) {
    oldCachesCleared = true;
    run("DELETE FROM kv WHERE key = 'ig_inbox_cache' OR key LIKE 'ig\\_thread:%' ESCAPE '\\'");
  }
  if (useIgStore.getState().inbox.length) return;
  const cached = getKvJson<IgThread[]>(INBOX_CACHE, []);
  if (cached.length) useIgStore.setState({ inbox: cached });
}

export const getStoryPeople = () => getKvJson<IgPerson[]>(PEOPLE, []);
export const saveStoryPeople = (list: IgPerson[]) => setKv(PEOPLE, JSON.stringify(list));

export const getThreadSeen = () => getKvJson<Record<string, number>>(THREAD_SEEN, {});

/** Anota que viste el chat hasta este mensaje; solo avanza */
export function markThreadSeen(id: string, at: number) {
  const seen = getThreadSeen();
  if ((seen[id] ?? 0) >= at) return;
  setKv(THREAD_SEEN, JSON.stringify({ ...seen, [id]: at }));
}

/** Sin leer en rem: Instagram dice que hay algo nuevo y es posterior a lo que viste en rem */
export const isUnread = (t: IgThread, seen: Record<string, number>) => t.unread && t.lastMsgAt > (seen[t.id] ?? 0);

const SEEN = 'ig_story_seen';
/** Las stories duran 24 h: lo visto hace más de 2 días ya no sirve */
const SEEN_KEEP_S = 48 * 3600;

/** Por persona (id), el taken_at (en segundos) de la story más nueva que viste en rem */
export const getStorySeen = () => getKvJson<Record<string, number>>(SEEN, {});

/** Anota que viste esta story; solo avanza (volver atrás no la "desve") */
export function markStorySeen(userId: string, takenAt: number, now = Date.now()) {
  const seen = getStorySeen();
  if ((seen[userId] ?? 0) >= takenAt) return;
  const min = now / 1000 - SEEN_KEEP_S;
  const kept = Object.fromEntries(Object.entries(seen).filter(([, t]) => t >= min));
  setKv(SEEN, JSON.stringify({ ...kept, [userId]: takenAt }));
}

const newest = (r: IgStoryReel) => Math.max(0, ...r.items.map((x) => x.takenAt));
/** Ya viste hasta su story más nueva */
export const isReelSeen = (r: IgStoryReel, seen: Record<string, number>) => (seen[r.userId] ?? 0) >= newest(r);

/** Las stories que muestra la fila: solo las que no viste, la más nueva primero */
export const unseenReels = (stories: Record<string, IgStoryReel>, seen: Record<string, number>) =>
  Object.values(stories)
    .filter((r) => !isReelSeen(r, seen))
    .sort((a, b) => newest(b) - newest(a));

/** Deja en la fila solo las stories de estas personas (destildar saca al instante) */
export function keepStoriesOf(ids: string[]) {
  const keep = new Set(ids);
  useIgStore.setState((s) => ({
    stories: Object.fromEntries(Object.entries(s.stories).filter(([id]) => keep.has(id))),
  }));
}

/**
 * Lo que mueve la página escondida (abrir un post para tocar su botón) va de a uno:
 * cada operación espera a que termine la anterior. Las consultas GraphQL no la mueven y no esperan.
 */
let chain: Promise<unknown> = Promise.resolve();
export function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn);
  chain = run.catch(() => undefined);
  return run;
}

/** La página escondida se recarga una sola vez aunque fallen varios pedidos juntos (y no más de una vez cada 15 s) */
let reloading: Promise<void> | null = null;
let reloadedAt = 0;
function reloadPage(ig: IgApi): Promise<void> {
  if (reloading) return reloading;
  if (Date.now() - reloadedAt < 15000) return Promise.resolve();
  reloading = exclusive(() => ig.goto('/direct/inbox/', { full: true })).finally(() => {
    reloadedAt = Date.now();
    reloading = null;
  });
  return reloading;
}

/**
 * GraphQL con un reintento: si Instagram rechaza el pedido (los tokens de la página vencen a las horas),
 * se recarga instagram.com y se prueba otra vez. Si tardó o es la sesión, no se insiste.
 */
export async function gql<T>(ig: IgApi, op: GqlOp, variables: Record<string, unknown>): Promise<T> {
  try {
    return await ig.gql<T>(op, variables);
  } catch (e) {
    if (e instanceof IgError && (e.code === 'login' || e.code === 'timeout' || e.code === 'rate')) throw e;
    await reloadPage(ig);
    return ig.gql<T>(op, variables);
  }
}

/* ---------- bandeja ---------- */

/** La web manda un id de dispositivo inventado; se usa el mismo mientras rem está abierta */
const DEVICE = `${Date.now().toString(16)}-rem`;
const INBOX_FLAGS = {
  __relay_internal__pv__IGDIsProfessionalAccountGKrelayprovider: true,
  __relay_internal__pv__IGDPinnedThreadsRenderEnabledGKrelayprovider: true,
  __relay_internal__pv__IGDMaxUnreadMessagesCountrelayprovider: 5,
  __relay_internal__pv__IGDThreadListActionsEnabledGKrelayprovider: true,
};
/** Cuántos chats se traen (de a ~15 por página) y cuántas páginas como mucho */
const INBOX_MAX = 60;
const INBOX_PAGES = 5;

let inboxQueued: Promise<IgThread[]> | null = null;

/** Lee la bandeja completa (hasta 60 chats). Solo toca el estado si algo cambió: así la lista no parpadea */
export const loadInbox = (ig: IgApi) => {
  // si ya hay una lectura en curso, no se pide otra
  if (inboxQueued) return inboxQueued;
  useIgStore.setState({ inboxTriedAt: Date.now() });
  const run = tracking('inbox', async () => {
    const first = parseInbox(
      await gql(ig, 'PolarisDirectInboxMobileQuery', {
        device_id_for_iris_subscription: DEVICE,
        ...INBOX_FLAGS,
      }),
    );
    let list = first.threads;
    let cursor = first.cursor;
    // Instagram dijo que no hay más páginas: la lista está entera (sirve para limpiar lo de chats que ya no están)
    let exhausted = !first.cursor;
    for (let page = 1; cursor && first.mailbox && list.length < INBOX_MAX && page < INBOX_PAGES; page++) {
      const next = parseInbox(
        await gql(ig, 'IGDThreadListOffMsysPaginationQuery', {
          cursor,
          count: 20,
          folder: 'INBOX',
          id: first.mailbox,
          newer_than_timestamp_ms: null,
          ...INBOX_FLAGS,
        }),
      );
      const added = next.threads.filter((t) => !list.some((x) => x.id === t.id));
      list = [...list, ...added];
      // si Instagram repite la página, no se sigue pidiendo
      exhausted = !next.cursor;
      cursor = added.length && next.cursor !== cursor ? next.cursor : null;
    }
    list.sort((a, b) => b.at - a.at);
    const s = useIgStore.getState();
    if (JSON.stringify(list) !== JSON.stringify(s.inbox)) {
      useIgStore.setState({ inbox: list });
      setKv(INBOX_CACHE, JSON.stringify(list));
    }
    useIgStore.setState({ inboxAt: Date.now() });
    notifyIgThreads(
      list.map((t) => ({
        id: t.id,
        key: t.id,
        name: t.name,
        preview: t.preview,
        lastMsgAt: t.lastMsgAt,
        incoming: t.unread && !isOwnPreview(t.preview),
      })),
    ).catch(() => {});
    if (exhausted || list.length >= INBOX_MAX) pruneOutside(list);
    prefetchThreads(ig, list);
    return list;
  });
  inboxQueued = run;
  run.then(
    () => (inboxQueued = null),
    () => (inboxQueued = null),
  );
  return run;
};

/**
 * Junta una página de la bandeja leída por otro lado (la revisión de avisos de NTF-04, cada minuto y sin la
 * página escondida) con la que se muestra: así la lista se actualiza aunque la página escondida esté recargando.
 * Solo si la app ya tiene una bandeja (no arma una nueva con 15 chats) y solo toca el estado si algo cambió.
 */
export function mergeInboxPage(page: IgThread[]): boolean {
  const s = useIgStore.getState();
  if (!s.inbox.length || !page.length) return false;
  const merged = mergeThreads(s.inbox, page);
  if (sameInbox(merged, s.inbox)) return false;
  useIgStore.setState({ inbox: merged });
  setKv(INBOX_CACHE, JSON.stringify(merged));
  return true;
}

/** Las direcciones de las fotos vienen firmadas y cambian en cada lectura: no cuentan como cambio */
const withoutAvatars = (list: IgThread[]) => JSON.stringify(list.map(({ avatar: _, ...t }) => t));
export const sameInbox = (a: IgThread[], b: IgThread[]) => a.length === b.length && withoutAvatars(a) === withoutAvatars(b);

/** Lo nuevo reemplaza al chat con el mismo id (o se agrega), ordenado por último movimiento; una lectura más vieja
 * que lo que ya se muestra (llegó tarde) no lo pisa */
export function mergeThreads(list: IgThread[], page: IgThread[]): IgThread[] {
  const byId = new Map(page.map((t) => [t.id, t]));
  const kept = list.map((t) => {
    const n = byId.get(t.id);
    return n && n.at >= t.at ? n : t;
  });
  const added = page.filter((t) => !list.some((x) => x.id === t.id));
  return [...kept, ...added].sort((a, b) => b.at - a.at).slice(0, INBOX_MAX);
}

/* ---------- chats ---------- */

const THREAD_PREFIX = 'ig_thread_v2:';
const threadKey = (id: string) => `${THREAD_PREFIX}${id}`;
/** Lo que se guarda en el teléfono por chat (los más nuevos); en memoria queda todo lo leído mientras el chat está abierto */
const KEEP_MESSAGES = 300;
/** Cuántos chats quedan en memoria (los usados hace menos); el resto se lee del teléfono al abrirlo */
const MEM_THREADS = 10;
/** Los chats en memoria, del usado hace más tiempo al más reciente */
let threadOrder: string[] = [];
/** Chats abiertos en pantalla (cuántas veces): no se sacan de memoria */
const held = new Map<string, number>();

/** Saca de memoria los chats usados hace más tiempo (nunca los abiertos) */
function evictThreads() {
  const evict = lruEvict(threadOrder, MEM_THREADS, new Set(held.keys()));
  if (!evict.length) return;
  const gone = new Set(evict);
  threadOrder = threadOrder.filter((x) => !gone.has(x));
  useIgStore.setState((s) => ({ threads: Object.fromEntries(Object.entries(s.threads).filter(([id]) => !gone.has(id))) }));
}

/**
 * El chat está en pantalla: no sale de memoria hasta que se cierra. Al cerrarlo, en memoria quedan solo sus
 * mensajes más nuevos (como en el teléfono) y deja lugar si hay chats de más. Devuelve cómo soltarlo.
 */
export function holdThread(id: string): () => void {
  held.set(id, (held.get(id) ?? 0) + 1);
  threadOrder = touchOrder(threadOrder, id);
  return () => {
    const n = (held.get(id) ?? 1) - 1;
    if (n > 0) return void held.set(id, n);
    held.delete(id);
    const d = useIgStore.getState().threads[id];
    if (d && d.messages.length > KEEP_MESSAGES) useIgStore.setState((s) => ({ threads: { ...s.threads, [id]: trimThread(d, KEEP_MESSAGES) } }));
    evictThreads();
  };
}

/**
 * Después de leer la bandeja entera: lo guardado de chats que ya no están (filas de cada chat, lo visto,
 * lo avisado, lo precargado) se borra. Los chats abiertos no se tocan.
 */
function pruneOutside(list: IgThread[]) {
  const ids = new Set(list.map((t) => t.id));
  for (const id of held.keys()) ids.add(id);
  const rows = all<{ key: string }>("SELECT key FROM kv WHERE key LIKE 'ig\\_thread\\_v2:%' ESCAPE '\\'").map((r) => r.key);
  const stale = staleKeys(rows, THREAD_PREFIX, ids);
  if (stale.length) run(`DELETE FROM kv WHERE key IN (${stale.map(() => '?').join(',')})`, stale);
  const seen = pickKeys(getThreadSeen(), (id) => ids.has(id));
  if (seen) setKv(THREAD_SEEN, JSON.stringify(seen));
  pruneIgNotified(ids, new Set(list.map((t) => t.name)));
  keepOnly(prefetchedAt, ids);
  keepOnly(newestKnown, ids);
}

/** Hasta cuántos mensajes se traen para llegar a lo último que viste */
const CATCH_UP_MAX = 150;

const newestAt = (d: IgThreadDetail | undefined) => d?.messages[d.messages.length - 1]?.at ?? 0;
/** El mensaje más nuevo guardado de cada chat (aunque ya no esté en memoria): la precarga no relee el teléfono */
const newestKnown = new Map<string, number>();
const knownNewestAt = (id: string) => {
  const mem = useIgStore.getState().threads[id];
  if (mem) return newestAt(mem);
  const known = newestKnown.get(id);
  if (known !== undefined) return known;
  const at = newestAt(cachedThread(id));
  newestKnown.set(id, at);
  return at;
};

/** Lo último que se leyó de un chat (de la memoria o del teléfono), para mostrarlo al instante */
export function cachedThread(id: string): IgThreadDetail | undefined {
  const d = useIgStore.getState().threads[id] ?? getKvJson<IgThreadDetail | null>(threadKey(id), null);
  // las cachés de antes de v3.11 no traen ids de mensajes: no sirven
  return d?.fbid ? d : undefined;
}

function saveThread(id: string, d: IgThreadDetail) {
  threadOrder = touchOrder(threadOrder, id);
  const before = useIgStore.getState().threads[id];
  if (before && sameThread(before, d)) return;
  useIgStore.setState((s) => ({ threads: { ...s.threads, [id]: d } }));
  evictThreads();
  newestKnown.set(id, newestAt(d));
  if (!d.messages.length) return;
  // en el teléfono van los más nuevos; si se recortó, el cursor ya no sirve (al abrirlo se vuelve a pedir desde el principio)
  setKv(threadKey(id), JSON.stringify(trimThread(d, KEEP_MESSAGES)));
}

const olderPage = async (ig: IgApi, d: IgThreadDetail) =>
  parseOlder(
    await gql(ig, 'IGDMessageListOffMsysQuery', {
      after: d.older,
      before: null,
      first: 20,
      last: null,
      id: d.fbid,
      newer_than_message_id: null,
      older_than_message_id: null,
      __relay_internal__pv__IGDInitialMessagePageCountrelayprovider: 20,
    }),
    d.me,
  );

/** Junta lo leído con lo que hay ahora (no con lo de antes de pedir: mientras tanto pudieron cargarse más viejos) */
function joinWithSaved(id: string, d: IgThreadDetail): IgThreadDetail {
  const now = cachedThread(id);
  const touches = now && (d.messages[0]?.at ?? 0) <= newestAt(now);
  return touches
    ? {
        ...d,
        messages: mergeMessages(now.messages, d.messages),
        older: now.older ?? d.older,
      }
    : d;
}

/** Lecturas de chats en curso: abrirlo, la relectura cada 10 s y la precarga comparten la misma */
const threadQueued = new Map<string, Promise<IgThreadDetail>>();

/**
 * Lee el chat: los 20 mensajes más nuevos y, si ya lo habías visto, los anteriores hasta llegar
 * a lo último que viste en rem o a lo guardado (como mucho 150). Se junta con lo que ya había, sin repetir.
 * Leerlo así no lo marca como visto en Instagram.
 */
export function loadThread(ig: IgApi, id: string): Promise<IgThreadDetail> {
  const queued = threadQueued.get(id);
  if (queued) return queued;
  const run = tracking(`thread:${id}`, async () => {
    const fresh = parseThread(
      await gql(ig, 'IGDThreadDetailQuery', {
        min_uq_seq_id: null,
        thread_fbid: id,
        __relay_internal__pv__IGDEnableOffMsysChatThemesQErelayprovider: false,
        __relay_internal__pv__IGDInitialMessagePageCountrelayprovider: 20,
      }),
    );
    if (!fresh) throw new Error(t('ig.errors.noThread'));
    // hasta dónde ir para atrás: lo guardado o lo último que viste (un chat nunca abierto no se recorre)
    const reach = Math.max(getThreadSeen()[id] ?? 0, newestAt(cachedThread(id)));
    let d = fresh;
    // lo más nuevo se muestra ya (si no hay un hueco con lo guardado); el resto se agrega a medida que llega
    if (!reach || (d.messages[0]?.at ?? 0) <= reach) saveThread(id, joinWithSaved(id, d));
    // tope de páginas y corte si Instagram repite el cursor o una página no suma mensajes (ítems que no se muestran)
    for (let pages = 0; reach && d.older && pages < 10 && d.messages.length < CATCH_UP_MAX && (d.messages[0]?.at ?? 0) > reach; pages++) {
      let page: Awaited<ReturnType<typeof olderPage>>;
      try {
        page = await olderPage(ig, d);
      } catch {
        // si falla una página vieja, lo nuevo igual se guarda (lo anterior se completa al subir, IG-16)
        break;
      }
      const before = d.messages.length;
      const sameCursor = JSON.stringify(page.older) === JSON.stringify(d.older);
      d = {
        ...d,
        messages: mergeMessages(page.messages, d.messages),
        older: page.older,
      };
      if (sameCursor || d.messages.length === before) break;
    }
    const joined = joinWithSaved(id, d);
    saveThread(id, joined);
    return joined;
  });
  threadQueued.set(id, run);
  run.then(
    () => threadQueued.delete(id),
    () => threadQueued.delete(id),
  );
  return run;
}

/** Trae una página de mensajes más viejos (al llegar arriba de todo en el chat) */
export async function loadOlder(ig: IgApi, id: string) {
  const d = cachedThread(id);
  if (!d?.older || useIgStore.getState().busy[`older:${id}`]) return;
  await tracking(`older:${id}`, async () => {
    const page = await olderPage(ig, d);
    const now = cachedThread(id) ?? d;
    saveThread(id, {
      ...now,
      messages: mergeMessages(page.messages, now.messages),
      older: page.older,
    });
  });
}

/** Cuántos chats con mensajes nuevos se leen solos después de cada bandeja (mirando los primeros de la lista) */
const PREFETCH_MAX = 8;
const PREFETCH_LOOK = 15;
let prefetching = false;

/**
 * Los chats con mensajes que todavía no están guardados se leen en segundo plano, de a uno:
 * al entrar ya están al día. No los marca como vistos en Instagram.
 */
// hasta qué mensaje ya se intentó precargar cada chat: si la vista previa trae un mensaje que el chat no guarda
// (sin id), no se vuelve a leer el mismo chat cada minuto
const prefetchedAt = new Map<string, number>();

async function prefetchThreads(ig: IgApi, list: IgThread[]) {
  if (prefetching) return;
  prefetching = true;
  try {
    const stale = list
      .slice(0, PREFETCH_LOOK)
      .filter((t) => t.lastMsgAt > knownNewestAt(t.id) && prefetchedAt.get(t.id) !== t.lastMsgAt)
      .slice(0, PREFETCH_MAX);
    // si uno falla, se corta: los demás fallarían igual y cada falla puede recargar la página escondida
    for (const t of stale) {
      if (
        !(await loadThread(ig, t.id).then(
          () => true,
          () => false,
        ))
      )
        break;
      prefetchedAt.set(t.id, t.lastMsgAt);
    }
  } finally {
    prefetching = false;
  }
}

/** El id que piden los cambios (mandar, reaccionar) */
const fbidOf = (id: string) => useIgStore.getState().threads[id]?.fbid || useIgStore.getState().inbox.find((t) => t.id === id)?.fbid || id;

/** Lo que dice el error cuando la página de Instagram se recargó con un pedido en vuelo */
export const igReloaded = () => t('ig.errors.reloaded');
const wasReloaded = (e: unknown) => e instanceof IgError && e.code === 'offline' && e.message === igReloaded();

/**
 * Id de cada mensaje que se está mandando, por chat (o story) y texto: si falla y se reintenta el
 * mismo texto se manda con el mismo id, que es lo que usa Instagram para no duplicarlo.
 */
const pendingOtid = new Map<string, { otid: string; at: number }>();
/** Pasado este rato, el mismo texto ya es un mensaje nuevo (no un reintento) */
const RETRY_MS = 10 * 60_000;
export function otidFor(key: string, now = Date.now()): string {
  // los que pasaron el rato de reintento ya no sirven (si no, cada texto que falló quedaba para siempre)
  sweepOlder(pendingOtid, now, RETRY_MS);
  const p = pendingOtid.get(key);
  if (p && now - p.at < RETRY_MS) return p.otid;
  const otid = offlineThreadingId(now);
  pendingOtid.set(key, { otid, at: now });
  return otid;
}
export const sentOtid = (key: string) => pendingOtid.delete(key);

/** El chat ya tiene un mensaje tuyo con ese texto desde que se empezó a mandar (con 30 s de margen por los relojes) */
export const sentSince = (d: IgThreadDetail | null | undefined, text: string, since: number) =>
  !!d?.messages.some((m) => m.mine && m.text.trim() === text.trim() && m.at >= since - 30_000);

/** Manda un mensaje de texto al chat; con `replyTo` (message_id "mid.$…") va como respuesta a ese mensaje (IG-22) */
export async function sendMessage(ig: IgApi, id: string, text: string, replyTo: string | null = null) {
  const key = `dm:${id}|${replyTo ?? ''}|${text}`;
  const since = Date.now();
  try {
    await ig.gql('IGDirectTextSendMutation', textSendVariables(fbidOf(id), text, otidFor(key), replyTo));
  } catch (e) {
    if (!wasReloaded(e)) throw e;
    // la página se recargó con el pedido en vuelo: puede que haya salido igual, se mira el chat
    const d = await loadThread(ig, id).catch(() => null);
    if (!sentSince(d, text, since)) throw new IgError('offline', t('ig.errors.reloadedNotSent'));
  }
  sentOtid(key);
}

/**
 * Las variables de `IGDirectTextSendMutation`, como las arma instagram.com (`IGDMAPISendTextMessage`): una respuesta
 * lleva el message_id del mensaje respondido en `reply_to_message_id`; `replied_to_item_id` y
 * `replied_to_client_context` la web los deja en null.
 */
export function textSendVariables(threadFbid: string, text: string, otid: string, replyTo: string | null = null) {
  return {
    commands: null,
    forwarded_from_thread_id: null,
    ig_thread_igid: threadFbid,
    is_forwarded_from_own_message: null,
    mentioned_user_ids: null,
    mentions: null,
    offline_threading_id: otid,
    recipient_igids: null,
    replied_to_client_context: null,
    replied_to_item_id: null,
    reply_to_message_id: replyTo || null,
    sampled: null,
    send_attribution: null,
    text: { sensitive_string_value: text },
  };
}

/** Reacciona con un emoji a un mensaje (o la saca con `remove`) */
export async function reactToMessage(ig: IgApi, id: string, messageId: string, emoji: string, remove = false) {
  await ig.gql('IGDirectReactionSendMutation', {
    input: {
      emoji,
      item_id: '',
      message_id: messageId,
      reaction_status: remove ? 'deleted' : 'created',
      thread_id: fbidOf(id),
    },
  });
}

/* ---------- stories ---------- */

/** Cuánto dura una foto de story */
export const PHOTO_MS = 5000;

/** Lo que le falta a una foto según cuánto avanzó (para seguir desde donde se pausó) */
export const photoRemainingMs = (progress: number, total = PHOTO_MS) => Math.max(0, Math.round(total * (1 - Math.min(Math.max(progress, 0), 1))));

export interface TrayReel {
  id: string | number;
  latest_reel_media?: number;
  user?: { pk?: string | number; username?: string; profile_pic_url?: string };
}

/** Quiénes de tu lista tienen stories que no viste (bandeja de stories de la web) */
async function storiesNow(ig: IgApi, people: IgPerson[], seen: Record<string, number> = {}): Promise<IgPerson[]> {
  if (!people.length) return [];
  const tray = await ig.get<{ tray?: TrayReel[] }>('/api/v1/feed/reels_tray/');
  return peopleWithNewStories(tray.tray ?? [], people, seen);
}

/** De la bandeja, las personas elegidas con alguna story más nueva que la última que viste */
export function peopleWithNewStories(tray: TrayReel[], people: IgPerson[], seen: Record<string, number>): IgPerson[] {
  const latest = new Map(tray.filter((r) => r.latest_reel_media).map((r) => [String(r.user?.pk ?? r.id), r.latest_reel_media!]));
  return people.filter((p) => (latest.get(p.id) ?? 0) > (seen[p.id] ?? 0));
}

/** Stories de las personas elegidas, todas en un pedido (sin marcarlas como vistas) */
export const loadStories = (ig: IgApi) => {
  useIgStore.setState({ storiesTriedAt: Date.now() });
  return tracking('stories', async () => {
    // a quien ya viste no se le piden: vuelve cuando suba algo nuevo
    const who = await storiesNow(ig, getStoryPeople(), getStorySeen());
    const out: Record<string, IgStoryReel> = {};
    if (who.length) {
      const reels = parseStories(
        await gql(ig, 'PolarisStoriesV3ReelPageStandaloneQuery', {
          is_highlight: false,
          media_id: null,
          reel_ids_arr: who.map((p) => p.id),
          __relay_internal__pv__PolarisCommunityNoteStoriesLabelEnabledrelayprovider: false,
        }),
      );
      for (const p of who) {
        const r = reels.find((x) => x.userId === p.id);
        if (r?.items.length) out[p.id] = { ...r, avatar: r.avatar ?? p.avatar };
      }
    }
    // si mientras tanto destildó a alguien, no se lo vuelve a mostrar
    const chosen = new Set(getStoryPeople().map((p) => p.id));
    for (const id of Object.keys(out)) if (!chosen.has(id)) delete out[id];
    useIgStore.setState({ stories: out, storiesAt: Date.now() });
    return out;
  });
};

/** Me gusta en una story (o sacarlo), con el pk como la web; si Instagram lo rechaza, se recarga y se reintenta una vez */
export async function setStoryLiked(ig: IgApi, pk: string, on: boolean) {
  await gql(ig, on ? 'usePolarisStoriesV4LikeMutationLikeMutation' : 'usePolarisStoriesV4LikeMutationUnlikeMutation', { input: { media_id: pk } });
}

/** La story a responder: su pk (solo el número, sin "_<usuario>") y de quién es */
export interface StoryTarget {
  pk: string;
  ownerId: string;
}

/**
 * Las variables de la respuesta, iguales a las que arma instagram.com (`IGDMAPISendStoryShareReply`):
 * `media_id` es el pk de la story; `reel_id` y el destinatario, el id de quien la subió.
 * Antes iba el id completo ("<pk>_<usuario>") e Instagram no la aceptaba.
 */
export const storyReplyVariables = (story: StoryTarget, text: string, otid: string) => ({
  data: {
    is_shh_mode: false,
    media_id: story.pk,
    reaction_emoji: null,
    reel_id: story.ownerId,
    sampled: false,
    share_client_context: otid,
    text: { sensitive_string_value: text },
  },
  send_data: {
    forwarded_from_thread_id: null,
    is_forwarded_from_own_message: null,
    offline_threading_id: otid,
    recipient_users: JSON.stringify([story.ownerId]),
    thread_id: null,
  },
});

/** Responde una story: le llega como mensaje directo a quien la subió */
export async function replyToStory(ig: IgApi, story: StoryTarget, text: string) {
  const key = `story:${story.pk}|${text}`;
  const otid = otidFor(key);
  try {
    // con reintento: si se repite, va con el mismo id y Instagram no la duplica
    await gql(ig, 'IGDirectStoryShareReplyMutation', storyReplyVariables(story, text, otid));
  } catch (e) {
    // no hay un chat fácil de releer: se avisa que puede haber salido (reintentar usa el mismo id)
    if (wasReloaded(e)) throw new IgError('offline', t('ig.errors.reloadedMaybeSent'));
    throw e;
  }
  sentOtid(key);
}

/** Busca entre las cuentas que seguís */
export async function searchFollowing(ig: IgApi, query: string): Promise<IgPerson[]> {
  const acc = getIgWeb();
  if (!acc) return [];
  const q = encodeURIComponent(query.trim());
  const r = await ig.get<{
    users?: {
      pk?: string | number;
      id?: string;
      username: string;
      full_name?: string;
      profile_pic_url?: string;
    }[];
  }>(`/api/v1/friendships/${acc.userId}/following/?count=50${q ? `&query=${q}` : ''}`);
  return (r.users ?? []).map((u) => ({
    id: String(u.pk ?? u.id),
    username: u.username,
    name: u.full_name ?? '',
    avatar: u.profile_pic_url ?? null,
  }));
}
