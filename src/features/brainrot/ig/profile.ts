import { create } from 'zustand';
import { getKvJson, setKv } from '@/db';
import { t } from '@/i18n';
import type { IgApi } from './IgBridge';
import { gql } from './inbox';
import { imageNear, parseProfilePosts, type RawMedia, type ViewerItem } from './media';
import { parseArchiveDays, parseHighlights, parseProfile, parseStories, type IgArchiveDay, type IgHighlight, type IgProfile, type IgStoryItem, type IgStoryReel } from './parse';
import { getIgWeb } from './session';

/**
 * Tu perfil de Instagram (IG-17), tu story activa (IG-06) y tus destacadas (IG-18), con los pedidos de la web.
 * Las destacadas se crean y editan con los mismos pedidos que tiene el código de instagram.com
 * (`highlights/create_reel`, `highlights/<id>/edit_reel`); borrar no está en la web: se le sacan todas las stories.
 */

export type { IgArchiveDay, IgHighlight, IgProfile };

interface ProfileStore {
  profile: IgProfile | null;
  highlights: IgHighlight[];
  posts: ViewerItem[];
  postsNext: string | null;
  /** tu story de ahora (null si no tenés) */
  mine: IgStoryReel | null;
  mineAt: number;
  mineTriedAt: number;
  /** stories de cada destacada ya leída */
  reels: Record<string, IgStoryReel>;
  /** tus stories viejas (archivo), las más nuevas primero, y los días que faltan leer */
  archive: IgStoryItem[];
  archiveDays: IgArchiveDay[] | null;
  archiveRead: number;
  /** qué parte del perfil no se pudo leer (con lo que dijo Instagram); las demás se muestran igual (v3.28) */
  failed: Partial<Record<ProfilePart, string>>;
  /** qué parte se está releyendo sola (reintentar) */
  retrying: Partial<Record<ProfilePart, true>>;
}

/** Las tres partes del perfil, cada una con su pedido */
export type ProfilePart = 'header' | 'highlights' | 'posts';

export const useIgProfile = create<ProfileStore>(() => ({
  profile: null,
  highlights: [],
  posts: [],
  postsNext: null,
  mine: null,
  mineAt: 0,
  mineTriedAt: 0,
  reels: {},
  archive: [],
  archiveDays: null,
  archiveRead: 0,
  failed: {},
  retrying: {},
}));

const CACHE = 'ig_profile';

/** Lo último que se leyó del perfil (para que la foto y las destacadas aparezcan al toque) */
export function hydrateProfile() {
  if (useIgProfile.getState().profile) return;
  const c = getKvJson<{ profile: IgProfile | null; highlights: IgHighlight[] } | null>(CACHE, null);
  // si cambiaste de cuenta, lo guardado es de la otra
  if (c?.profile && c.profile.id === getIgWeb()?.userId) useIgProfile.setState({ profile: c.profile, highlights: c.highlights ?? [] });
}

export function resetIgProfile() {
  useIgProfile.setState({ profile: null, highlights: [], posts: [], postsNext: null, mine: null, mineAt: 0, mineTriedAt: 0, reels: {}, archive: [], archiveDays: null, archiveRead: 0, failed: {}, retrying: {} });
}

const save = () => {
  const { profile, highlights } = useIgProfile.getState();
  setKv(CACHE, JSON.stringify({ profile, highlights }));
};

const me = () => {
  const acc = getIgWeb();
  if (!acc) throw new Error(t('ig.errors.noLogin'));
  return acc;
};

const POST_FLAGS = {
  __relay_internal__pv__PolarisMultiCaptionCarouselEnabledrelayprovider: false,
  __relay_internal__pv__PolarisShortDramaEnabledrelayprovider: true,
  __relay_internal__pv__PolarisSEOIsCrawlerrelayprovider: false,
  __relay_internal__pv__PolarisThreadsStyleCommentsEnabledrelayprovider: false,
  __relay_internal__pv__PolarisReelsRecoDebugOverlayEnabledrelayprovider: false,
};
const PROFILE_FLAGS = {
  __relay_internal__pv__PolarisCannesGuardianExperienceEnabledrelayprovider: true,
  __relay_internal__pv__PolarisCASB976ProfileEnabledrelayprovider: false,
  __relay_internal__pv__PolarisProfileInformTreatmentBannerEnabledrelayprovider: false,
  __relay_internal__pv__PolarisWebSchoolsEnabledrelayprovider: false,
  __relay_internal__pv__PolarisProfileRingsGradientEnabledrelayprovider: true,
  __relay_internal__pv__PolarisRepostsConsumptionEnabledrelayprovider: true,
  __relay_internal__pv__PolarisShortDramaEnabledrelayprovider: true,
};
const POST_DATA = { count: 12, include_reel_media_seen_timestamp: true, include_relationship_info: true, latest_besties_reel_media: true, latest_reel_media: true };

/** Foto, nombre, bio, contadores, destacadas y los primeros posts */
// si el perfil falla, no se reintenta solo antes de un minuto (cada falla puede recargar la página escondida);
// `force` (abrir tu perfil o deslizar para actualizar) lo pide igual
let profileFailedAt = 0;

export async function loadProfile(ig: IgApi, force = false) {
  if (!force && Date.now() - profileFailedAt < 60_000) return;
  try {
    await readProfile(ig);
  } catch (e) {
    profileFailedAt = Date.now();
    throw e;
  }
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Cada parte por separado: si una falla, las otras se muestran igual */
const readPart: Record<ProfilePart, (ig: IgApi) => Promise<Partial<ProfileStore>>> = {
  header: async (ig) => {
    const p = parseProfile(await gql(ig, 'PolarisProfilePageContentQuery', { enable_integrity_filters: true, id: me().userId, ...PROFILE_FLAGS }));
    return p ? { profile: p } : {};
  },
  highlights: async (ig) => ({ highlights: await loadHighlights(ig, false) }),
  posts: async (ig) => {
    const r = parseProfilePosts(await gql(ig, 'PolarisProfilePostsQuery', { data: POST_DATA, username: me().username, ...POST_FLAGS }));
    return { posts: r.items, postsNext: r.cursor };
  },
};

const PROFILE_PARTS: ProfilePart[] = ['header', 'highlights', 'posts'];

/**
 * Lee las tres partes a la vez. Las que fallan quedan en `failed` (con su motivo) y se pueden reintentar solas;
 * solo si fallan todas es un error (v3.28: un `field_exception` en una dejaba el perfil entero en blanco).
 */
async function readProfile(ig: IgApi) {
  me();
  const results = await Promise.allSettled(PROFILE_PARTS.map((part) => readPart[part](ig)));
  const failed: ProfileStore['failed'] = {};
  let next: Partial<ProfileStore> = {};
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') next = { ...next, ...r.value };
    else failed[PROFILE_PARTS[i]] = errorText(r.reason);
  });
  useIgProfile.setState({ ...next, failed });
  if (Object.keys(failed).length < PROFILE_PARTS.length) save();
  else throw (results[0] as PromiseRejectedResult).reason;
}

/** Vuelve a leer solo la parte que falló */
export async function retryProfilePart(ig: IgApi, part: ProfilePart) {
  if (useIgProfile.getState().retrying[part]) return;
  useIgProfile.setState((s) => ({ retrying: { ...s.retrying, [part]: true } }));
  try {
    const value = await readPart[part](ig);
    useIgProfile.setState((s) => {
      const { [part]: _, ...failed } = s.failed;
      return { ...value, failed };
    });
    save();
  } catch (e) {
    useIgProfile.setState((s) => ({ failed: { ...s.failed, [part]: errorText(e) } }));
  } finally {
    useIgProfile.setState((s) => {
      const { [part]: _, ...retrying } = s.retrying;
      return { retrying };
    });
  }
}

/** Ancho de la portada de cómics: alcanza para el ancho de un teléfono */
const COMIC_COVER_PX = 1080;

/**
 * Los últimos 12 posts de cualquier cuenta por su @ (cómics, IG-20), con su foto de perfil; no toca tu perfil.
 * `cover` es la portada en ~1080 px para la lista (el visor sigue usando la más grande).
 */
export async function loadUserPosts(ig: IgApi, username: string) {
  const json = await gql(ig, 'PolarisProfilePostsQuery', { data: POST_DATA, username, ...POST_FLAGS });
  const r = parseProfilePosts(json, username);
  const nodes = ((json as { data?: { xdt_api__v1__feed__user_timeline_graphql_connection?: { edges?: { node?: RawMedia | null }[] } } })?.data
    ?.xdt_api__v1__feed__user_timeline_graphql_connection?.edges ?? [])
    .map((e) => e.node)
    .filter((m): m is RawMedia => !!m);
  // parseProfilePosts arma un item por nodo, en el mismo orden
  const items = r.items.map((i, n) => {
    const m = nodes[n];
    const cover = m ? imageNear(m.carousel_media?.[0] ?? m, COMIC_COVER_PX) : null;
    return cover ? { ...i, cover } : i;
  });
  return { ...r, items };
}

/** Más posts (de a 12) */
export async function loadMorePosts(ig: IgApi) {
  const { postsNext, posts } = useIgProfile.getState();
  if (!postsNext) return;
  const r = parseProfilePosts(
    await gql(ig, 'PolarisProfilePostsTabContentQuery_connection', { after: postsNext, before: null, data: POST_DATA, first: 12, last: null, username: me().username, ...POST_FLAGS }),
  );
  useIgProfile.setState({ posts: [...posts, ...r.items.filter((i) => !posts.some((p) => p.key === i.key))], postsNext: r.cursor });
}

async function loadHighlights(ig: IgApi, store = true) {
  const list = parseHighlights(await gql(ig, 'PolarisProfileStoryHighlightsTrayContentQuery', { user_id: me().userId }));
  if (store) {
    useIgProfile.setState({ highlights: list });
    save();
  }
  return list;
}

/** Stories de una o varias "bandejas" (tu id, `highlight:…` o `archiveDay:…`) en un pedido */
const reelsOf = async (ig: IgApi, ids: string[], highlight: boolean) =>
  parseStories(
    await gql(ig, 'PolarisStoriesV3ReelPageStandaloneQuery', {
      is_highlight: highlight,
      media_id: null,
      reel_ids_arr: ids,
      __relay_internal__pv__PolarisCommunityNoteStoriesLabelEnabledrelayprovider: false,
    }),
  );

/** Tu story de ahora (para el círculo de la fila y el visor) */
export async function loadMine(ig: IgApi) {
  useIgProfile.setState({ mineTriedAt: Date.now() });
  const acc = me();
  const r = (await reelsOf(ig, [acc.userId], false)).find((x) => x.userId === acc.userId);
  const mine = r?.items.length ? { ...r, avatar: r.avatar ?? useIgProfile.getState().profile?.avatar ?? null } : null;
  useIgProfile.setState({ mine, mineAt: Date.now() });
  return mine;
}

/** Las stories de una destacada (se guardan mientras rem está abierta) */
export async function loadHighlightReel(ig: IgApi, id: string, force = false) {
  const now = useIgProfile.getState().reels[id];
  if (now && !force) return now;
  const r = (await reelsOf(ig, [id], true)).find((x) => x.userId === id);
  if (!r) throw new Error(t('ig.errors.noHighlight'));
  const title = useIgProfile.getState().highlights.find((h) => h.id === id)?.title;
  const reel = { ...r, title: r.title ?? title, avatar: r.avatar ?? useIgProfile.getState().profile?.avatar ?? null };
  useIgProfile.setState((s) => ({ reels: { ...s.reels, [id]: reel } }));
  return reel;
}

/** Días del archivo que se leen por pedido */
const ARCHIVE_DAYS = 8;

/** Tus stories viejas (de a unos días); `more` sigue desde donde quedó */
export async function loadArchive(ig: IgApi, more = false) {
  let { archiveDays: days, archiveRead: read, archive } = useIgProfile.getState();
  if (!more || !days) {
    // la web pide los días con su propio fetch (con un fetch común Instagram responde vacío)
    days = parseArchiveDays(
      await ig.run(`var f = window.require('cometAsyncFetch'); return await f('/api/v1/archive/reel/day_shells/', { data: { timezone_offset: ${-new Date().getTimezoneOffset() * 60} }, method: 'GET' });`, 20000),
    );
    read = 0;
    archive = [];
  }
  const batch = days.slice(read, read + ARCHIVE_DAYS);
  const reels = batch.length ? await reelsOf(ig, batch.map((d) => d.id), false) : [];
  const items = reels.flatMap((r) => r.items).sort((a, b) => b.takenAt - a.takenAt);
  useIgProfile.setState({ archiveDays: days, archiveRead: read + batch.length, archive: [...archive, ...items.filter((i) => !archive.some((a) => a.pk === i.pk))] });
}

export const archiveHasMore = (s: ProfileStore) => !s.archiveDays || s.archiveRead < s.archiveDays.length;

/* ---------- crear, editar y borrar destacadas ---------- */

/** POST como lo hace la web (PolarisInstapi agrega los tokens de la página) */
const instapiPost = (ig: IgApi, path: string, body: Record<string, string | undefined>, pathParams: Record<string, string> = {}) =>
  ig.run<{ status?: string }>(
    `var api = window.require('PolarisInstapi');
var body = ${JSON.stringify(body)};
var r = await api.apiPost(${JSON.stringify(path)}, { body: body, path: ${JSON.stringify(pathParams)} });
var d = r && r.data || {};
if (d.status === 'fail') throw new Error(d.message || ${JSON.stringify(t('ig.errors.rejected'))});
return { status: d.status || 'ok' };`,
    30000,
  );

/** Los pedidos de destacadas usan "<pk>_<tu id>" */
const fullId = (pk: string) => `${pk}_${me().userId}`;

/** Destacada nueva con estas stories (la primera es la portada si no se elige otra) */
export async function createHighlight(ig: IgApi, title: string, pks: string[], coverPk = pks[0]) {
  await instapiPost(ig, '/api/v1/highlights/create_reel/', {
    cover: JSON.stringify({ media_id: fullId(coverPk) }),
    media_ids: JSON.stringify(pks.map(fullId)),
    source: 'self_profile',
    title,
  });
  await loadHighlights(ig).catch(() => {});
}

/** Cambia nombre, portada o stories de una destacada */
export async function editHighlight(ig: IgApi, id: string, change: { title: string; coverPk?: string; add?: string[]; remove?: string[] }) {
  await instapiPost(
    ig,
    '/api/v1/highlights/{highlight_reel_id_str}/edit_reel/',
    {
      added_media_ids: JSON.stringify((change.add ?? []).map(fullId)),
      removed_media_ids: JSON.stringify((change.remove ?? []).map(fullId)),
      cover: change.coverPk ? JSON.stringify({ media_id: fullId(change.coverPk) }) : undefined,
      source: 'story_viewer_profile',
      title: change.title,
    },
    { highlight_reel_id_str: id },
  );
  useIgProfile.setState((s) => {
    const reels = { ...s.reels };
    delete reels[id];
    return { reels };
  });
  await loadHighlights(ig).catch(() => {});
}

/**
 * Borra la destacada (las stories siguen en tu archivo). El pedido de borrar de la app no anda desde la web
 * ("useragent mismatch"): se le sacan todas las stories y Instagram la borra sola.
 */
export async function deleteHighlight(ig: IgApi, id: string) {
  const reel = await loadHighlightReel(ig, id, true);
  await instapiPost(
    ig,
    '/api/v1/highlights/{highlight_reel_id_str}/edit_reel/',
    { added_media_ids: '[]', removed_media_ids: JSON.stringify(reel.items.map((i) => fullId(i.pk))), source: 'story_viewer_profile', title: reel.title ?? '' },
    { highlight_reel_id_str: id },
  );
  useIgProfile.setState((s) => ({ highlights: s.highlights.filter((h) => h.id !== id) }));
  save();
}
