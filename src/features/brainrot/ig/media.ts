import { create } from 'zustand';
import { getKvJson, setKv } from '@/db';
import { IgError } from './error';
import type { IgApi } from './IgBridge';
import { exclusive, gql } from './inbox';
import { toggleScript } from './pageScripts';
import { candidateNear, parseCollections, THUMB_W, type IgCollection } from './parse';

/** Un reel o post para el visor a pantalla completa (del chat o de guardados) */
export interface ViewerItem {
  key: string;
  /** código de instagram.com/reel/<code> */
  code: string | null;
  /** id numérico del post (sale del código si no viene) */
  pk: string | null;
  video: string | null;
  image: string | null;
  /** la misma foto en chico, para las grillas (el visor usa `image`) */
  thumb?: string | null;
  author: string | null;
  /** quién lo mandó en el chat */
  from: string | null;
  saved?: boolean;
  /** ya tiene tu me gusta */
  liked?: boolean;
  /** chat y mensaje de donde salió: para reaccionar */
  threadId?: string;
  messageId?: string;
  /** momento del mensaje (ms) */
  at?: number;
  /** colección de guardados de donde se abrió */
  collectionId?: string;
  /** no se pudo conseguir el video */
  failed?: boolean;
  /** ya se buscó (si no trajo video, es una foto) */
  resolved?: boolean;
  /** carrusel: todas sus fotos/videos en orden (solo si tiene más de una) */
  slides?: ViewerSlide[];
  /** cuándo se publicó (s) */
  takenAt?: number;
  /** ancho / alto de la primera foto */
  ratio?: number;
  /** fijado arriba del perfil (no cuenta como lo más nuevo) */
  pinned?: boolean;
}

/** Una foto o video de un carrusel */
export interface ViewerSlide {
  image: string | null;
  video: string | null;
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** El código de un post es su id en base64 de Instagram (los privados traen letras de más al final) */
export function shortcodeToPk(code: string): string | null {
  const c = code.length > 11 ? code.slice(0, 11) : code;
  let n = BigInt(0);
  for (const ch of c) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) return null;
    n = n * BigInt(64) + BigInt(i);
  }
  return n.toString();
}

export interface RawMedia {
  pk?: string | number;
  id?: string;
  code?: string;
  has_viewer_saved?: boolean;
  has_liked?: boolean;
  taken_at?: number;
  original_width?: number;
  original_height?: number;
  timeline_pinned_user_ids?: (string | number)[] | null;
  user?: { username?: string; profile_pic_url?: string };
  video_versions?: { url: string }[] | null;
  image_versions2?: { candidates?: { url: string; width?: number }[] };
  carousel_media?: RawMedia[] | null;
}

const imageOf = (m: RawMedia) => m.image_versions2?.candidates?.[0]?.url ?? null;
/**
 * La versión de la foto más chica que igual tenga al menos `width` px de ancho (si ninguna llega, la más grande).
 * Para listas con fotos grandes (cómics, IG-20): la más grande (`image`) pesa de más. Sin anchos, la primera.
 */
export const imageNear = (m: RawMedia, width: number): string | null => candidateNear(m.image_versions2?.candidates, width);

const videoOf = (m: RawMedia) => m.video_versions?.[0]?.url ?? null;

/** Lo que necesita el visor de un post de la API interna (en carruseles, el primer video o la primera foto; y todas en `slides`) */
export function viewerItemOf(m: RawMedia, extra?: Partial<ViewerItem>): ViewerItem {
  const carousel = m.carousel_media ?? [];
  const first = carousel.find((c) => c.video_versions?.length) ?? carousel[0];
  const src = m.video_versions?.length ? m : (first ?? m);
  const cover = carousel[0] ?? m;
  const pk = m.pk != null ? String(m.pk) : (m.id?.split('_')[0] ?? null);
  const w = cover.original_width ?? m.original_width;
  const h = cover.original_height ?? m.original_height;
  return {
    key: pk ?? m.code ?? String(Math.random()),
    code: m.code ?? null,
    pk,
    video: videoOf(src),
    image: imageOf(src) ?? imageOf(m),
    thumb: imageNear(src, THUMB_W) ?? imageNear(m, THUMB_W),
    author: m.user?.username ?? null,
    from: null,
    saved: !!m.has_viewer_saved,
    liked: m.has_liked,
    ...(carousel.length > 1 ? { slides: carousel.map((c) => ({ image: imageOf(c), video: videoOf(c) })) } : {}),
    ...(m.taken_at ? { takenAt: m.taken_at } : {}),
    ...(w && h ? { ratio: w / h } : {}),
    ...(m.timeline_pinned_user_ids?.length ? { pinned: true } : {}),
    ...extra,
  };
}

/**
 * Posts de un perfil (PolarisProfilePostsQuery y su paginación): para la grilla y el visor.
 * Traen todo (video, carrusel): el visor no necesita volver a buscarlos. `avatar` es la foto del dueño del perfil.
 */
export function parseProfilePosts(json: unknown, username?: string): { items: ViewerItem[]; cursor: string | null; avatar: string | null } {
  const c = (json as {
    data?: { xdt_api__v1__feed__user_timeline_graphql_connection?: { edges?: { node?: RawMedia | null }[]; page_info?: { end_cursor?: string | null; has_next_page?: boolean } } };
  })?.data?.xdt_api__v1__feed__user_timeline_graphql_connection;
  const raw = (c?.edges ?? []).map((e) => e.node).filter((m): m is RawMedia => !!m);
  const items = raw.map((m) => viewerItemOf(m, { resolved: true }));
  // en un post compartido (colaboración) el usuario puede ser otro
  const own = raw.find((m) => username && m.user?.username === username) ?? (username ? undefined : raw[0]);
  return { items, cursor: c?.page_info?.has_next_page ? (c.page_info.end_cursor ?? null) : null, avatar: own?.user?.profile_pic_url ?? null };
}

/** Video, foto, si está guardado y si tiene tu me gusta, desde la API interna de la web */
export async function mediaInfo(ig: IgApi, pk: string): Promise<ViewerItem | null> {
  const r = await ig.get<{ items?: RawMedia[] }>(`/api/v1/media/${pk}/info/`);
  return r.items?.[0] ? viewerItemOf(r.items[0]) : null;
}

/** Hace el cambio por GraphQL; si Instagram lo rechaza, abre el post en la página escondida y toca su botón */
async function toggle(ig: IgApi, kind: 'save' | 'like', item: { pk: string | null; code: string | null }, on: boolean) {
  const op = kind === 'save' ? (on ? 'PolarisAPISavePostMutation' : 'PolarisAPIUnsavePostMutation') : on ? 'PolarisAPILikePostMutation' : 'PolarisAPIUnlikePostMutation';
  try {
    // i18n-ok: no se muestra (se cae al plan B de abajo)
    if (!item.pk) throw new Error('sin id');
    await ig.gql(op, { input: { media_id: item.pk } });
  } catch (e) {
    if (e instanceof IgError && e.code === 'login') throw e;
    if (!item.code) throw e;
    await exclusive(async () => {
      try {
        await ig.goto(`/p/${item.code}/`, { full: true });
        await ig.run(toggleScript(kind, on), 30000);
      } finally {
        // la página escondida vuelve a los mensajes: ahí tiene cargadas las consultas de la bandeja y los chats
        await ig.goto('/direct/inbox/').catch(() => {});
      }
    });
  }
}

/** Guardar o sacar de guardados (los mismos de la app de Instagram) */
export async function setSaved(ig: IgApi, item: { pk: string | null; code: string | null }, on: boolean) {
  await toggle(ig, 'save', item, on);
  if (!on) useSavedStore.setState((s) => ({ items: s.items.filter((i) => i.pk !== item.pk) }));
}

/** Me gusta en un reel o post */
export const setLiked = (ig: IgApi, item: { pk: string | null; code: string | null }, on: boolean) => toggle(ig, 'like', item, on);

/* ---------- guardados ---------- */

const SAVED_CACHE = 'ig_saved';

interface SavedStore {
  items: ViewerItem[];
  next: string | null;
  at: number;
}

export const useSavedStore = create<SavedStore>(() => ({ items: [], next: null, at: 0 }));

export function hydrateSaved() {
  if (useSavedStore.getState().items.length) return;
  const cached = getKvJson<ViewerItem[]>(SAVED_CACHE, []);
  if (cached.length) useSavedStore.setState({ items: cached });
}

/** Lee tus guardados (de a una página); `more` sigue desde donde quedó */
export async function loadSaved(ig: IgApi, more = false) {
  const { next, items } = useSavedStore.getState();
  if (more && !next) return;
  const r = await ig.get<{ items?: { media?: RawMedia }[]; more_available?: boolean; next_max_id?: string }>(
    `/api/v1/feed/saved/posts/${more && next ? `?max_id=${encodeURIComponent(next)}` : ''}`,
  );
  const page = (r.items ?? []).map((i) => i.media).filter((m): m is RawMedia => !!m).map((m) => viewerItemOf(m, { saved: true }));
  const list = more ? [...items, ...page.filter((p) => !items.some((i) => i.key === p.key))] : page;
  useSavedStore.setState({ items: list, next: r.more_available ? (r.next_max_id ?? null) : null, at: Date.now() });
  if (!more) setKv(SAVED_CACHE, JSON.stringify(list.slice(0, 60)));
}

/* ---------- colecciones de guardados ---------- */

const COLLECTIONS_CACHE = 'ig_collections';

interface CollectionsStore {
  list: IgCollection[];
  /** posts de cada colección y desde dónde seguir */
  items: Record<string, { items: ViewerItem[]; next: string | null }>;
}

export const useCollections = create<CollectionsStore>(() => ({ list: [], items: {} }));

export function hydrateCollections() {
  if (useCollections.getState().list.length) return;
  const cached = getKvJson<IgCollection[]>(COLLECTIONS_CACHE, []);
  if (cached.length) useCollections.setState({ list: cached });
}

const setCollections = (list: IgCollection[]) => {
  useCollections.setState({ list });
  setKv(COLLECTIONS_CACHE, JSON.stringify(list));
};

/** Las colecciones que creaste en Instagram (con su portada y cuántos posts tienen) */
export async function loadCollections(ig: IgApi) {
  let all: IgCollection[] = [];
  let after: string | null = null;
  // Instagram las da de a 12 (aunque se pidan más); hasta 120
  for (let page = 0; page < 10; page++) {
    const r = parseCollections(await gql(ig, 'PolarisProfileSavedTabContentQuery', { collection_types: ['MEDIA'], first: 12, after }));
    all = [...all, ...r.collections.filter((c) => !all.some((x) => x.id === c.id))];
    after = r.cursor;
    if (!after || !r.collections.length) break;
  }
  setCollections(all);
}

type RawCollectionPage = { data?: { fetch__MediaCollection?: { media?: { edges?: { node?: RawMedia }[]; page_info?: { end_cursor?: string | null; has_next_page?: boolean } } } } };

/** Posts de una colección (de a 24); `more` sigue desde donde quedó */
export async function loadCollection(ig: IgApi, id: string, more = false) {
  const now = useCollections.getState().items[id];
  if (more && !now?.next) return;
  const r = await gql<RawCollectionPage>(ig, 'PolarisSavedCollectionPageWWWQuery', {
    after: more ? now?.next : null,
    collection_id: id,
    first: 24,
    __relay_internal__pv__PolarisShortDramaEnabledrelayprovider: true,
    __relay_internal__pv__PolarisSEOIsCrawlerrelayprovider: false,
  });
  const media = r.data?.fetch__MediaCollection?.media;
  const page = (media?.edges ?? []).map((e) => e.node).filter((m): m is RawMedia => !!m).map((m) => viewerItemOf(m, { saved: true }));
  const items = more && now ? [...now.items, ...page.filter((p) => !now.items.some((i) => i.key === p.key))] : page;
  useCollections.setState((s) => ({
    items: { ...s.items, [id]: { items, next: media?.page_info?.has_next_page ? (media.page_info.end_cursor ?? null) : null } },
  }));
}

export async function createCollection(ig: IgApi, name: string, mediaPks: string[] = []) {
  await ig.gql('PolarisAPICreateCollectionMutation', { input: { added_media_ids: mediaPks, name } });
  // ya se creó: si releer la lista falla, aparece la próxima vez (no se avisa como error, para no crearla dos veces)
  await loadCollections(ig).catch(() => {});
}

export async function renameCollection(ig: IgApi, id: string, name: string) {
  await ig.gql('PolarisAPIEditCollectionMutation', { input: { collection_id: id, name } });
  setCollections(useCollections.getState().list.map((c) => (c.id === id ? { ...c, name } : c)));
}

export async function deleteCollection(ig: IgApi, id: string) {
  await ig.gql('PolarisAPIDeleteCollectionMutation', { input: { collection_id: id } });
  setCollections(useCollections.getState().list.filter((c) => c.id !== id));
}

/** Agrega o saca un post de una colección (agregarlo también lo guarda) */
export async function setInCollection(ig: IgApi, id: string, pk: string, on: boolean) {
  await ig.gql(on ? 'PolarisAPIEditCollectionAddMediaMutation' : 'PolarisAPIEditCollectionRemoveMediaMutation', { input: { collection_id: id, media_id: pk } });
  setCollections(useCollections.getState().list.map((c) => (c.id === id ? { ...c, count: Math.max(0, c.count + (on ? 1 : -1)) } : c)));
  if (!on)
    useCollections.setState((s) => {
      const now = s.items[id];
      return now ? { items: { ...s.items, [id]: { ...now, items: now.items.filter((i) => i.pk !== pk) } } } : {};
    });
}

/* ---------- lo que muestra el visor ---------- */

interface ViewerStore {
  items: ViewerItem[];
  /** se llama con cada post que se mira (cómics: lo marca como visto); el visor lo borra al cerrarse */
  onView?: (item: ViewerItem) => void;
}

/** Quien abre el visor deja acá la lista (reels del chat o guardados) y pasa el índice por la ruta */
export const useViewerStore = create<ViewerStore>(() => ({ items: [] }));

export function patchViewerItem(key: string, patch: Partial<ViewerItem>) {
  useViewerStore.setState((s) => ({ items: s.items.map((i) => (i.key === key ? { ...i, ...patch } : i)) }));
}
