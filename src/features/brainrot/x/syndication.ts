import { decimal, lang, t } from '@/i18n';
import type { QuotedTweet, Tweet } from './types';

/**
 * Datos públicos de un tweet desde cdn.syndication.twimg.com (lo que usan los embeds de X).
 * No necesita sesión y trae fotos con su tamaño, el tweet citado y los contadores reales.
 * Lo que depende de la sesión (si le diste like, quién lo reposteó) sigue saliendo de la página.
 */

interface SyndMedia {
  type: 'photo' | 'video' | 'animated_gif';
  media_url_https: string;
  original_info?: { width: number; height: number };
}

export interface SyndTweet {
  id_str: string;
  text: string;
  display_text_range?: [number, number];
  created_at?: string;
  lang?: string;
  favorite_count?: number;
  conversation_count?: number;
  retweet_count?: number;
  user?: { name: string; screen_name: string; profile_image_url_https?: string };
  entities?: { urls?: { url: string; display_url: string; expanded_url: string }[]; media?: { url: string }[] };
  mediaDetails?: SyndMedia[];
  quoted_tweet?: SyndTweet;
}

/** El token que piden los embeds: se calcula del id (misma fórmula que react-tweet) */
export const token = (id: string) => ((Number(id) / 1e15) * Math.PI).toString(6 ** 2).replace(/(0+|\.)/g, '');

/** Texto visible: sin el link t.co de la foto del final y con los links completos */
export function cleanText(t: SyndTweet): string {
  const chars = Array.from(t.text ?? '');
  const [a, b] = t.display_text_range ?? [0, chars.length];
  let text = chars.slice(a, b).join('');
  for (const u of t.entities?.urls ?? []) text = text.split(u.url).join(u.display_url);
  for (const m of t.entities?.media ?? []) text = text.split(m.url).join('');
  return text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
}

// todas: X deja hasta 20 fotos por post (nov 2026)
const mediaOf = (t: SyndTweet) => (t.mediaDetails ?? []).map((m) => m.media_url_https);
/** Proporción ancho/alto de cada foto, para dibujarla sin recortes raros */
const ratiosOf = (t: SyndTweet) =>
  (t.mediaDetails ?? []).map((m) => (m.original_info?.height ? m.original_info.width / m.original_info.height : 16 / 10));
const hasVideo = (t: SyndTweet) => (t.mediaDetails ?? []).some((m) => m.type !== 'photo');

function quotedOf(q: SyndTweet): QuotedTweet {
  const handle = q.user?.screen_name ?? '';
  return {
    id: q.id_str,
    url: `https://x.com/${handle || 'i'}/status/${q.id_str}`,
    name: q.user?.name ?? handle,
    handle,
    avatar: q.user?.profile_image_url_https ?? null,
    text: cleanText(q),
    time: q.created_at ?? null,
    media: mediaOf(q),
    lang: q.lang,
  };
}

/** Suma lo público a lo leído de la página: fotos, cita y contadores; like/RT y "reposteó" quedan como estaban */
export function enrich(scraped: Tweet, s: SyndTweet | null): Tweet {
  if (!s) return scraped;
  const media = mediaOf(s);
  return {
    ...scraped,
    name: s.user?.name || scraped.name,
    handle: s.user?.screen_name || scraped.handle,
    avatar: s.user?.profile_image_url_https ?? scraped.avatar,
    text: cleanText(s) || scraped.text,
    time: s.created_at ?? scraped.time,
    media: media.length ? media : scraped.media,
    mediaRatios: media.length ? ratiosOf(s) : scraped.mediaRatios,
    hasVideo: hasVideo(s) || scraped.hasVideo,
    quoted: s.quoted_tweet ? quotedOf(s.quoted_tweet) : scraped.quoted,
    likeCount: s.favorite_count ?? scraped.likeCount,
    replyCount: s.conversation_count ?? scraped.replyCount,
    retweetCount: s.retweet_count ?? scraped.retweetCount,
    lang: s.lang ?? scraped.lang,
    enriched: true,
  };
}

/** Caché de tweets públicos, con tope: antes guardaba para siempre el JSON de cada tweet visto */
const cache = new Map<string, Promise<SyndTweet | null>>();
const CACHE_MAX = 200;

/** Pide un tweet (con caché); null si es privado, se borró o no hay conexión */
function fetchTweet(id: string): Promise<SyndTweet | null> {
  let p = cache.get(id);
  if (!p) {
    p = fetch(`https://cdn.syndication.twimg.com/tweet-result?id=${id}&lang=${lang()}&token=${token(id)}`)
      .then((r) => (r.ok ? (r.json() as Promise<SyndTweet>) : null))
      .then((j) => (j && j.id_str ? j : null))
      .catch(() => null);
    cache.set(id, p);
    // el más viejo sale primero (un Map recorre en orden de inserción)
    while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
    // si falló se puede volver a intentar más tarde
    p.then((j) => !j && cache.delete(id));
  }
  return p;
}

/** Pide varios de a `limit` a la vez y avisa cada vez que llega uno */
export async function fetchMany(ids: string[], onEach: (id: string, t: SyndTweet | null) => void, limit = 6) {
  const queue = [...ids];
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) onEach(id, await fetchTweet(id));
  };
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, worker));
}

/** Contadores como los muestra X: 950 · 1,2 mil · 12 mil · 3,4 M (en inglés 1.2K · 12K · 3.4M) */
export function formatCount(n: number | undefined): string {
  if (!n || n < 0) return '';
  if (n < 1000) return String(n);
  const short = (v: number) => (v < 10 ? decimal(v, 1).replace(/[.,]0$/, '') : String(Math.floor(v)));
  if (n < 1_000_000) return t('x.count.thousand', { n: short(n / 1000) });
  return t('x.count.million', { n: short(n / 1_000_000) });
}

/** Número a partir de lo que muestra X ("12", "1.234", "1,2 mil") o de un aria-label ("1234 Me gusta") */
export function parseCount(s: string | null | undefined): number | undefined {
  const m = (s ?? '').match(/(\d[\d.,]*)\s*(mil|k|m)?(?![a-záéíóú])/i);
  if (!m) return undefined;
  const unit = (m[2] ?? '').toLowerCase();
  if (!unit) return Number(m[1].replace(/[.,]/g, ''));
  const v = Number(m[1].replace(',', '.'));
  return Math.round(v * (unit === 'm' ? 1_000_000 : 1000));
}
