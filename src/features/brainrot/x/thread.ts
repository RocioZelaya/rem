import { KNOWN_QUERY_IDS, OPS, TWEET_DETAIL_VARS } from './scripts';
import { mergePages, opUrl, parseThread, ssrPayloads, ssrRequests, type Captured } from './timeline';
import type { ThreadMore, Tweet } from './types';

/**
 * Lectura del hilo de un tweet a partir de lo que vio la página (X-08). Aparte de XBridge para poder
 * probarla con lo capturado en vivo.
 */

/** Todas las respuestas de una familia: las de la red y las que vinieron armadas en el HTML */
export function collect(r: { json?: Captured[]; ssr?: string[] }, family: RegExp): Captured[] {
  const fromNet = (r.json ?? []).filter((c) => family.test(c.op));
  // juntos: el nombre de cada pedido y su respuesta pueden venir en <script> distintos
  const fromHtml = ssrPayloads((r.ssr ?? []).join('\n')).filter((c) => family.test(c.op));
  // lo del HTML es la primera página; lo de la red, las que pidió la página al bajar
  return [...fromHtml, ...fromNet];
}

/** JSON.parse + lector, sin romper si una respuesta vino cortada */
export function safeParse<T>(text: string, read: (j: Record<string, unknown>) => T): T | null {
  try {
    return read(JSON.parse(text));
  } catch {
    return null;
  }
}

/** Lo que manda threadScript */
export interface ThreadPage {
  json?: Captured[];
  ssr?: string[];
  /** el tweet leído del artículo de la página (respaldo si el JSON no se entiende) */
  tweet: Tweet | null;
  replies?: Tweet[];
}

export interface ThreadRead {
  tweet: Tweet | null;
  replies: Tweet[];
  more: ThreadMore | null;
  /** se leyó un TweetDetail con el tweet: el hilo vino de verdad (aunque sin respuestas) */
  detail: boolean;
  /** el tweet salió del JSON (no del artículo) */
  fromJson: boolean;
  /** X dijo que el tweet no está (borrado, cuenta privada, retenido) */
  gone: boolean;
  /** dirección del TweetDetail para pedir el hilo por la API si la página no lo trajo entero */
  detailUrl: string;
  /** operaciones del hilo que llegaron (para el último error) */
  ops: string[];
}

const GONE = /^(TweetTombstone|TweetUnavailable)$/;

/** Si la respuesta dice que el tweet no está (en vez de traerlo) */
function goneIn(j: Record<string, any>): boolean {
  const box = j?.data?.tweet_result_by_rest_id ?? j?.data?.tweetResult;
  // sin `result`: x.com no tiene ese tweet (nov 2026 manda solo el id)
  if (box && typeof box === 'object' && !box.result) return true;
  return !!box?.result && GONE.test(String(box.result.__typename ?? ''));
}

/** El TweetDetail de respaldo (sin cursor) con las variables que usa la web */
export const fallbackDetailUrl = (tweetId: string) =>
  opUrl(KNOWN_QUERY_IDS.TweetDetail, 'TweetDetail', { ...TWEET_DETAIL_VARS, focalTweetId: tweetId });

export function readThread(r: ThreadPage, tweetId: string): ThreadRead {
  const json = collect(r, OPS.thread);
  const parsed = json.map((c) => ({ c, p: safeParse(c.text, (j) => parseThread(j, tweetId)) }));
  const parts = parsed.map((x) => x.p).filter((x) => !!x);
  const fromJson = parts.find((p) => p.tweet)?.tweet ?? null;
  const detail = parsed.some((x) => /^TweetDetail/.test(x.c.op) && x.p?.tweet);
  let replies = mergePages(parts.map((p) => p.replies));
  if (!fromJson && r.tweet && !replies.length) replies = r.replies ?? [];
  // el cursor de la última página de TweetDetail (la del HTML es la primera; la de la red, la que pidió al bajar)
  const last = [...parsed].reverse().find((x) => /^TweetDetail/.test(x.c.op) && x.p && x.c.url);
  const more = last?.p?.cursor && last.c.url ? { query: last.c.url, cursor: last.p.cursor } : null;
  // el pedido que armó la página, aunque su respuesta haya llegado cortada; si no, el conocido
  const known = json.find((c) => /^TweetDetail/.test(c.op) && c.url)?.url ?? ssrRequests((r.ssr ?? []).join('\n')).find((q) => /^TweetDetail/.test(q.op))?.url;
  return {
    tweet: fromJson ?? r.tweet ?? null,
    replies,
    more,
    detail,
    fromJson: !!fromJson,
    gone: !fromJson && json.some((c) => safeParse(c.text, goneIn)),
    detailUrl: known ?? fallbackDetailUrl(tweetId),
    ops: json.map((c) => c.op),
  };
}

/**
 * Páginas de TweetDetail pedidas por la API (threadMoreScript): el tweet (si vino), las respuestas y el
 * cursor siguiente. `cursor` es el del pedido (null = primera página). null si ninguna se entendió.
 */
export function readDetailPages(
  texts: string[],
  tweetId: string,
  query: string,
  cursor: string | null,
): { tweet: Tweet | null; replies: Tweet[]; more: ThreadMore | null; gone: boolean } | null {
  const pages = texts.map((t) => safeParse(t, (j) => parseThread(j, tweetId))).filter((x) => !!x);
  if (!pages.length) return null;
  const next = pages[pages.length - 1].cursor;
  // mismo cursor que el pedido o ninguno: se llegó al final
  // (el script corta cuando una página repite su cursor: también cuentan los de las páginas anteriores)
  const used = new Set([cursor, ...pages.slice(0, -1).map((p) => p.cursor)]);
  const tweet = pages.find((p) => p.tweet)?.tweet ?? null;
  return {
    tweet,
    replies: mergePages(pages.map((p) => p.replies)),
    more: next && !used.has(next) ? { query, cursor: next } : null,
    gone: !tweet && texts.some((t) => /"__typename":"Tweet(Tombstone|Unavailable)"/.test(t)),
  };
}
