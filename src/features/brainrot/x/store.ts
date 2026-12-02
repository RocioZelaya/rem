import { create } from 'zustand';
import { notify } from '@/components/sheets/dialogs';
import { getKvJson, setKv } from '@/db';
import { t } from '@/i18n';
import { enrich, fetchMany } from './syndication';
import { applyToggle } from './toggle';
import { DEFAULT_NO_TRANSLATE, needsTranslation, parseTranslation, type Translation } from './translate';
import type { XApi, XError } from './XBridge';
import type { Tweet, XFeedResult, XToggle } from './types';

interface XStore {
  tweets: Record<string, Tweet>;
  feed: string[];
  /** cuándo se leyó el inicio por última vez (ms) */
  fetchedAt: number;
  /** lectura en curso (la que arranca al abrir la app), para no pedir dos veces */
  inflight: Promise<XFeedResult> | null;
  /** el único video que se está reproduciendo */
  playingId: string | null;
  setPlaying: (id: string | null) => void;
  setFeed: (list: Tweet[]) => void;
  upsert: (t: Tweet) => void;
  /** traducciones al idioma de la app por id de tweet (también de los citados) */
  translations: Record<string, Translation>;
  /** tweets traducidos que se están mirando en el idioma original */
  showOriginal: Record<string, boolean>;
  toggleOriginal: (id: string) => void;
  /** idiomas que no se traducen (códigos base, "en") */
  noTranslate: string[];
}

const FEED_CACHE = 'x_feed_cache';
const TRANSLATIONS = 'x_translations';
/** Cuántas traducciones se guardan entre visitas */
const MAX_TRANSLATIONS = 300;
const NO_TRANSLATE = 'x_no_translate';

/** El feed guardado de la última visita (sin red) */
export const cachedFeed = () => getKvJson<Tweet[]>(FEED_CACHE, []);

/** Tope de tweets en memoria: perfiles, hilos y feeds viejos se iban sumando para siempre */
const TWEETS_MAX = 600;

/** Saca los tweets más viejos (salvo los de `keep`) cuando se pasa del tope */
export function pruneTweets(tweets: Record<string, Tweet>, keep: ReadonlySet<string>, max = TWEETS_MAX) {
  const ids = Object.keys(tweets);
  if (ids.length <= max) return tweets;
  let extra = ids.length - max;
  const out: Record<string, Tweet> = {};
  for (const id of ids) {
    if (extra > 0 && !keep.has(id)) {
      extra--;
      continue;
    }
    out[id] = tweets[id];
  }
  return out;
}

/** Tweets en memoria: el feed y la sheet de un tweet leen del mismo lugar */
export const useXStore = create<XStore>((set) => ({
  tweets: {},
  feed: [],
  fetchedAt: 0,
  inflight: null,
  playingId: null,
  setPlaying: (id) => set({ playingId: id }),
  setFeed: (list) => {
    set((s) => ({
      tweets: pruneTweets({ ...s.tweets, ...Object.fromEntries(list.map((t) => [t.id, t])) }, new Set(list.map((t) => t.id))),
      feed: list.map((t) => t.id),
      fetchedAt: Date.now(),
    }));
    // el último feed se guarda para mostrarlo al instante la próxima vez
    setKv(FEED_CACHE, JSON.stringify(list));
  },
  upsert: (t) => set((s) => ({ tweets: pruneTweets({ ...s.tweets, [t.id]: t }, new Set([...s.feed, t.id])) })),
  translations: {},
  showOriginal: {},
  toggleOriginal: (id) => set((s) => ({ showOriginal: { ...s.showOriginal, [id]: !s.showOriginal[id] } })),
  noTranslate: DEFAULT_NO_TRANSLATE,
}));

/** Cambia qué idiomas no se traducen (se guarda y se ve al instante en los tweets ya traducidos) */
export function setNoTranslate(list: string[]) {
  useXStore.setState({ noTranslate: list });
  setKv(NO_TRANSLATE, JSON.stringify(list));
  // lo que se descartó antes ahora puede traducirse
  triedTranslation.clear();
}

let translationsLoaded = false;
/** Trae las traducciones guardadas (no al importar: la base todavía no está abierta) */
export function hydrateTranslations() {
  if (translationsLoaded) return;
  translationsLoaded = true;
  useXStore.setState((s) => ({
    translations: { ...getKvJson<Record<string, Translation>>(TRANSLATIONS, {}), ...s.translations },
    noTranslate: getKvJson<string[]>(NO_TRANSLATE, DEFAULT_NO_TRANSLATE),
  }));
}

/** Ids que ya se intentaron traducir en esta sesión (X no traduce todo: no se insiste) */
const triedTranslation = new Set<string>();

/** Traduce en segundo plano los tweets (y citas) en otro idioma; si falla, se ven en el original */
export async function translateTweets(api: XApi, given: Tweet[]) {
  hydrateTranslations();
  // el idioma puede llegar con los datos públicos: se espera a tenerlos
  await enrichTweets(given.map((t) => t.id));
  const { translations, tweets, noTranslate } = useXStore.getState();
  const list = given.map((t) => tweets[t.id] ?? t);
  const ids = [
    ...new Set(
      list
        .flatMap((t) => [
          needsTranslation(t.lang, noTranslate) ? t.id : null,
          t.quoted?.id && needsTranslation(t.quoted.lang, noTranslate) ? t.quoted.id : null,
        ])
        .filter((id): id is string => !!id && !translations[id] && !triedTranslation.has(id)),
    ),
  ].slice(0, 40);
  if (!ids.length) return;
  if (triedTranslation.size > 2000) triedTranslation.clear();
  ids.forEach((id) => triedTranslation.add(id));
  try {
    const raw = await api.translate(ids);
    const found = Object.fromEntries(
      Object.entries(raw)
        .map(([id, json]) => [id, parseTranslation(json)] as const)
        .filter((e): e is [string, Translation] => !!e[1]),
    );
    if (!Object.keys(found).length) return;
    // en memoria, el mismo tope que en la base (antes crecía sin límite)
    const all = Object.fromEntries(Object.entries({ ...useXStore.getState().translations, ...found }).slice(-MAX_TRANSLATIONS));
    useXStore.setState({ translations: all });
    setKv(TRANSLATIONS, JSON.stringify(all));
  } catch {
    // sin traducción se muestra el original
    ids.forEach((id) => triedTranslation.delete(id));
  }
}

/** Like/RT/guardado optimista: se ve al instante y se revierte si X no lo confirma */
export async function toggleTweet(api: XApi, tweet: Tweet, action: XToggle) {
  const { upsert } = useXStore.getState();
  const optimistic = applyToggle(tweet, action);
  upsert(optimistic);
  try {
    // De la confirmación solo se toma el estado: en la página del tweet X no muestra los contadores en los botones
    const confirmed = await api.toggle(tweet, action);
    const now = useXStore.getState().tweets[tweet.id] ?? optimistic;
    if (confirmed) {
      // si X confirmó por el aviso (sin el artículo), vale lo que se pidió
      const pick = <K extends 'liked' | 'retweeted' | 'bookmarked'>(k: K) => (confirmed[k] === undefined ? optimistic[k] : confirmed[k]);
      upsert({ ...now, liked: pick('liked'), retweeted: pick('retweeted'), bookmarked: pick('bookmarked') });
    }
  } catch (e) {
    // Se vuelve al estado anterior sin perder lo que llegó mientras tanto (fotos, cita)
    const now = useXStore.getState().tweets[tweet.id] ?? tweet;
    upsert({ ...now, liked: tweet.liked, retweeted: tweet.retweeted, bookmarked: tweet.bookmarked, likeCount: tweet.likeCount, retweetCount: tweet.retweetCount });
    const err = e as XError;
    notify(
      t('x.toggleFailed.title'),
      err.code === 'login'
        ? t('x.toggleFailed.login')
        : t('x.toggleFailed.body', { reason: err.code === 'timeout' ? t('x.toggleFailed.timeout') : err.message || t('x.toggleFailed.notConfirmed') }),
    );
  }
}

/** Completa tweets ya guardados con los datos públicos (fotos, cita, contadores) a medida que llegan */
export function enrichTweets(ids: string[]) {
  const pending = ids.filter((id) => !useXStore.getState().tweets[id]?.enriched);
  return fetchMany(pending, (id, synd) => {
    const cur = useXStore.getState().tweets[id];
    if (cur && synd) useXStore.getState().upsert(enrich(cur, synd));
  });
}

/** Un inicio leído hace menos de esto se muestra sin volver a pedirlo */
export const FEED_FRESH_MS = 10 * 60 * 1000;

/**
 * Lee el inicio de X (o se suma a la lectura que ya está en curso) y lo guarda en el store.
 * No toca el racionador: eso lo hace la pantalla cuando la usuaria mira los tweets.
 */
export function fetchFeed(api: XApi, limit: number): Promise<XFeedResult> {
  const st = useXStore.getState();
  if (st.inflight) return st.inflight;
  const p = api
    .feed(limit)
    .finally(() => useXStore.setState({ inflight: null }));
  useXStore.setState({ inflight: p });
  return p;
}
