import { t as tr } from '@/i18n';
import type { QuotedTweet, Tweet } from './types';

/**
 * Lector de las respuestas JSON que x.com descarga para sí mismo (HomeTimeline, HomeLatestTimeline,
 * TweetDetail). rem no hace pedidos propios: escucha los de la página dentro de la WebView.
 * Trae todo de una: fotos con tamaño, cita, contadores y si le diste like/RT.
 */

type Json = Record<string, any>;

const MONTHS: Record<string, number> = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

/** "Wed Oct 10 20:19:24 +0000 2018" → ISO (Hermes no siempre entiende ese formato) */
export function xDate(s: string | undefined): string | null {
  const m = (s ?? '').match(/^\w{3} (\w{3}) (\d{1,2}) (\d{2}):(\d{2}):(\d{2}) \+0000 (\d{4})$/);
  if (!m || MONTHS[m[1]] === undefined) return null;
  return new Date(Date.UTC(Number(m[6]), MONTHS[m[1]], Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]))).toISOString();
}

/**
 * El resultado puede venir envuelto ("TweetWithVisibilityResults"). Desde nov 2026 x.com manda
 * casi todo fuera de `legacy` (details, counts, perspective, media_entities2): alcanza con que tenga id.
 */
const unwrap = (r: Json | undefined): Json | null => {
  if (!r) return null;
  if (r.tweet && (r.__typename === 'TweetWithVisibilityResults' || !r.rest_id)) return unwrap(r.tweet);
  if (r.__typename === 'TweetTombstone' || r.__typename === 'TweetUnavailable') return null;
  return r.rest_id || r.legacy?.id_str ? r : null;
};

const idOf = (t: Json): string => String(t.rest_id ?? t.legacy?.id_str ?? '');

/** Fecha del tweet: `details.created_at_ms` (nuevo) o `legacy.created_at` */
function timeOf(t: Json): string | null {
  const ms = Number(t.details?.created_at_ms);
  if (ms > 0) return new Date(ms).toISOString();
  return xDate(t.legacy?.created_at);
}

/** Contadores y tu like/RT/guardado: `counts`/`perspective` (nuevos) o `legacy` */
function countsOf(t: Json) {
  const l = t.legacy ?? {};
  const c = t.counts ?? {};
  const p = t.perspective ?? {};
  return {
    replyCount: c.reply_count ?? l.reply_count,
    retweetCount: c.retweet_count ?? l.retweet_count,
    likeCount: c.favorite_count ?? l.favorite_count,
    liked: !!(p.favorited ?? l.favorited),
    retweeted: !!(p.retweeted ?? l.retweeted),
    bookmarked: !!(p.bookmarked ?? l.bookmarked),
  };
}

/** El tweet retwitteado, si este es un retweet (X cambió la clave varias veces) */
const retweetedOf = (t: Json): Json | null =>
  unwrap(
    t.legacy?.retweeted_status_results?.result ??
      t.legacy?.retweeted_status_result?.result ??
      t.retweeted_tweet_results?.result ??
      t.retweeted_status_results?.result ??
      t.retweeted_status_result?.result,
  );

function userOf(t: Json) {
  const u = t.core?.user_results?.result ?? {};
  // X movió nombre y avatar de "legacy" a "core"/"avatar" en 2025: se leen los dos
  return {
    name: u.core?.name ?? u.legacy?.name ?? '',
    handle: u.core?.screen_name ?? u.legacy?.screen_name ?? '',
    avatar: u.avatar?.image_url ?? u.legacy?.profile_image_url_https ?? null,
  };
}

/** Texto completo (los tweets largos vienen en note_tweet), sin el link t.co de la foto y con links visibles */
function textOf(t: Json): string {
  const note = t.note_tweet?.note_tweet_results?.result;
  const legacy = t.legacy ?? {};
  const details = t.details ?? {};
  let text: string = note?.text ?? details.full_text ?? legacy.full_text ?? '';
  const range = details.display_text_range ?? legacy.display_text_range;
  if (!note && Array.isArray(range)) {
    const [a, b] = range as [number, number];
    text = Array.from(text).slice(a, b).join('');
  }
  const urls: Json[] = (note?.entity_set?.urls ?? t.url_entities ?? legacy.entities?.urls ?? []) as Json[];
  for (const u of urls) if (u.url && u.display_url) text = text.split(u.url).join(u.display_url);
  for (const m of mediaList(t)) if (m.url) text = text.split(m.url).join('');
  return text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
}

/** Fotos y videos: `media_entities2` (nuevo) o `legacy.extended_entities`; solo los que traen la imagen */
function mediaList(t: Json): Json[] {
  const lists: unknown[] = [t.media_entities2, t.legacy?.extended_entities?.media, t.legacy?.entities?.media];
  for (const l of lists) {
    const ok = Array.isArray(l) ? (l as Json[]).filter((m) => m?.media_url_https) : [];
    if (ok.length) return ok;
  }
  return [];
}

/** El MP4 más liviano que se ve bien (hasta ~1 Mbps); los gifs vienen con una sola variante */
export function bestMp4(variants: Json[] | undefined): string | null {
  const mp4 = (variants ?? []).filter((v) => v.content_type === 'video/mp4' && v.url);
  if (!mp4.length) return null;
  const sorted = [...mp4].sort((a, b) => (a.bitrate ?? 0) - (b.bitrate ?? 0));
  const fit = sorted.filter((v) => (v.bitrate ?? 0) <= 1_100_000);
  return (fit.length ? fit[fit.length - 1] : sorted[0]).url;
}

function mediaOf(t: Json) {
  // todas: X deja hasta 20 fotos por post (nov 2026); la tarjeta muestra 4 y "+N"
  const media = mediaList(t);
  return {
    media: media.map((m) => `${m.media_url_https}?name=medium`),
    mediaRatios: media.map((m) => (m.original_info?.height ? m.original_info.width / m.original_info.height : 16 / 10)),
    hasVideo: media.some((m) => m.type !== 'photo'),
    videos: media.map((m) => {
      if (m.type === 'photo') return null;
      const url = bestMp4(m.video_info?.variants);
      return url ? { url, gif: m.type === 'animated_gif', durationMs: m.video_info?.duration_millis } : null;
    }),
  };
}

function quotedOf(t: Json): QuotedTweet | null {
  const q = unwrap(t.quoted_tweet_results?.result ?? t.quoted_status_result?.result);
  if (!q) return null;
  const u = userOf(q);
  const id = idOf(q);
  return {
    id,
    url: `https://x.com/${u.handle || 'i'}/status/${id}`,
    name: u.name,
    handle: u.handle,
    avatar: u.avatar,
    text: textOf(q),
    time: timeOf(q),
    media: mediaOf(q).media,
    videos: mediaOf(q).videos,
    lang: q.legacy?.lang ?? q.details?.lang,
  };
}

/** Un tweet del JSON. Si es un repost, se muestra el original con "Fulana reposteó" */
function tweetOf(raw: Json | undefined): Tweet | null {
  const outer = unwrap(raw);
  if (!outer) return null;
  const rt = retweetedOf(outer);
  const t = rt ?? outer;
  const id = idOf(t);
  if (!id) return null;
  const u = userOf(t);
  const l = t.legacy ?? {};
  return {
    id,
    url: `https://x.com/${u.handle || 'i'}/status/${id}`,
    name: u.name,
    handle: u.handle,
    avatar: u.avatar,
    text: textOf(t),
    time: timeOf(t),
    ...mediaOf(t),
    social: rt ? tr('x.reposted', { name: userOf(outer).name || tr('x.someone') }) : null,
    retweetedBy: rt ? userOf(outer).handle || null : null,
    // el id del retweet sirve para ordenar por cuándo se retwitteó
    sortId: rt ? idOf(outer) : undefined,
    quoted: quotedOf(t),
    replies: '',
    retweets: '',
    likes: '',
    ...countsOf(t),
    enriched: true,
    inReplyToId: t.reply_to_results?.rest_id ?? l.in_reply_to_status_id_str ?? null,
    inReplyToHandle: t.reply_to_user_results?.result?.core?.screen_name ?? l.in_reply_to_screen_name ?? null,
    lang: l.lang ?? t.details?.lang,
  };
}

/** Bloques que no son parte de la lista (recomendados, "a quién seguir") */
const SKIP_ENTRY = /^(tweetdetailrelatedtweets|who-to-follow|promoted|superhero|pinned-timelines)/;

/** El contenido de una entrada o de un ítem de módulo: `itemContent` (viejo) o `content` (nov 2026) */
const contentOf = (c: Json | undefined): Json | null => {
  if (!c) return null;
  const inner = c.itemContent ?? c.item_content ?? c.content;
  return inner && typeof inner === 'object' ? inner : null;
};

/**
 * Todas las entradas de las instrucciones, incluidos los ítems de módulos (conversaciones) y los que
 * se suman a un módulo ya mostrado (`TimelineAddToModule` con `moduleItems`, p. ej. al pedir más respuestas)
 */
function itemsOf(instructions: Json[]): Json[] {
  const out: Json[] = [];
  for (const ins of instructions ?? []) {
    for (const it of (ins.moduleItems ?? ins.module_items ?? []) as Json[]) {
      const inner = contentOf(it.item);
      if (inner) out.push(inner);
    }
    const entries: Json[] = ins.entries ?? (ins.entry ? [ins.entry] : []);
    for (const e of entries) {
      if (SKIP_ENTRY.test(String(e.entryId ?? e.entry_id ?? ''))) continue;
      const c = e.content ?? {};
      const ic = contentOf(c);
      if (ic) out.push(ic);
      for (const it of (c.items ?? []) as Json[]) {
        const inner = contentOf(it.item);
        if (inner) out.push(inner);
      }
    }
  }
  return out;
}

const isTweetItem = (ic: Json) => ic.itemType === 'TimelineTweet' || ic.__typename === 'TimelineTweet' || (!ic.itemType && !!ic.tweet_results);

function tweetsOf(instructions: Json[]): Tweet[] {
  const seen = new Set<string>();
  const out: Tweet[] = [];
  for (const ic of itemsOf(instructions)) {
    if (!isTweetItem(ic) || ic.promotedMetadata || ic.promoted_metadata) continue; // publicidad afuera
    const t = tweetOf(ic.tweet_results?.result);
    if (t && !seen.has(t.id)) {
      seen.add(t.id);
      out.push(t);
    }
  }
  return out;
}

/**
 * Las instrucciones de la lista, estén donde estén: primero en las rutas conocidas y si X las movió,
 * la primera lista `instructions` que aparezca en el JSON.
 */
export function findInstructions(json: unknown, depth = 0): Json[] | null {
  if (!json || typeof json !== 'object' || depth > 12) return null;
  const o = json as Json;
  if (Array.isArray(o.instructions)) return o.instructions as Json[];
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (v && typeof v === 'object') {
      const r = findInstructions(v, depth + 1);
      if (r) return r;
    }
  }
  return null;
}

/** Inicio ("Para vos" o "Siguiendo") */
export function parseTimeline(json: Json): Tweet[] {
  const d = json?.data ?? {};
  const home = d.home?.home_timeline_urt ?? d.home_timeline?.home_timeline_urt ?? d.home_timeline_urt;
  return tweetsOf(home?.instructions ?? findInstructions(d) ?? []);
}

/** Tus guardados (x.com/i/bookmarks) */
export function parseBookmarks(json: Json): Tweet[] {
  return tweetsOf(json?.data?.bookmark_timeline_v2?.timeline?.instructions ?? findInstructions(json?.data) ?? []);
}

/** Página de un tweet: el tweet, sus respuestas y el cursor para pedir más (null = no hay más) */
export function parseThread(json: Json, id: string): { tweet: Tweet | null; replies: Tweet[]; cursor: string | null } {
  const d = json?.data ?? {};
  const instructions: Json[] = d.threaded_conversation_with_injections_v2?.instructions ?? findInstructions(d) ?? [];
  const all = tweetsOf(instructions);
  // el tweet solo también puede venir aparte (TweetResultByRestId); si es un retweet, se pidió por el id
  // del retweet y se muestra el original
  const raw = d.tweet_result_by_rest_id?.result ?? d.tweetResult?.result;
  const alone = tweetOf(raw);
  const aloneId = raw ? idOf(unwrap(raw) ?? {}) : '';
  const tweet = all.find((t) => t.id === id || t.sortId === id) ?? (alone && (alone.id === id || aloneId === id) ? alone : null);
  return { tweet, replies: all.filter((t) => t.id !== id && t.id !== tweet?.id), cursor: threadCursor(instructions) };
}

const cursorOf = (c: Json | undefined): { type: string; value: string } | null => {
  const type = c?.cursorType ?? c?.cursor_type;
  return type && c?.value ? { type: String(type), value: String(c.value) } : null;
};

/**
 * Cursor para la página siguiente de un hilo: el de abajo (`Bottom`) o, si no hay, el de "mostrar más
 * respuestas" del final (`ShowMore…`), como hace la web al bajar. Los de adentro de una conversación no:
 * esos abren una rama.
 */
export function threadCursor(instructions: Json[]): string | null {
  let more: string | null = null;
  for (const ins of instructions ?? []) {
    const entries: Json[] = ins.entries ?? (ins.entry ? [ins.entry] : []);
    for (const e of entries) {
      const c = cursorOf(e.content) ?? cursorOf(contentOf(e.content) ?? undefined);
      if (!c) continue;
      if (c.type === 'Bottom') return c.value;
      if (/^ShowMore/.test(c.type) && !more) more = c.value;
    }
  }
  return more;
}

/** Junta varias páginas en orden, sin repetir */
export function mergePages(pages: Tweet[][]): Tweet[] {
  const seen = new Set<string>();
  return pages.flat().filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true)));
}

/** Respuestas como árbol: las directas al tweet y, colgando de cada una, la cadena que le responde */
export interface ReplyNode {
  tweet: Tweet;
  children: ReplyNode[];
}

export function threadTree(rootId: string, replies: Tweet[]): ReplyNode[] {
  const byId = new Map(replies.map((t) => [t.id, { tweet: t, children: [] as ReplyNode[] }]));
  const top: ReplyNode[] = [];
  for (const t of replies) {
    const node = byId.get(t.id)!;
    const parent = t.inReplyToId ? byId.get(t.inReplyToId) : undefined;
    if (parent && t.inReplyToId !== rootId) parent.children.push(node);
    else top.push(node);
  }
  return top;
}

/** Perfil de X: datos de la cuenta (UserByScreenName) */
export interface XProfile {
  handle: string;
  name: string;
  bio: string;
  avatar: string | null;
  banner: string | null;
  followers: number;
  following: number;
  posts: number;
  location: string;
  url: string | null;
}

export function parseUser(json: Json): XProfile | null {
  const d = json?.data ?? {};
  const u = d.user?.result ?? d.user_result_by_screen_name?.result ?? d.user_result?.result;
  // la página nueva manda también una versión mínima del usuario (sin nombre): esa no sirve
  if (!u || !(u.core?.name ?? u.legacy?.name)) return null;
  // X pasa estos datos de "legacy" a campos propios; se leen los dos formatos
  const l = u.legacy ?? {};
  const avatar: string | null = u.avatar?.image_url ?? l.profile_image_url_https ?? null;
  const bio = u.profile_bio ?? {};
  let text: string = bio.description ?? l.description ?? '';
  const urls: Json[] = bio.entities?.description?.urls ?? l.entities?.description?.urls ?? [];
  for (const x of urls) if (x.url) text = text.split(x.url).join(x.display_url ?? x.expanded_url ?? '');
  const banner: string | null = u.banner?.image_url ?? l.profile_banner_url ?? null;
  const site: string | null = u.website?.url || bio.entities?.url?.urls?.[0]?.expanded_url || l.entities?.url?.urls?.[0]?.expanded_url || null;
  return {
    handle: u.core?.screen_name ?? l.screen_name ?? '',
    name: u.core?.name ?? l.name ?? '',
    bio: text.trim(),
    // la foto grande: X la da chica (_normal), la misma URL sirve en 400x400
    avatar: avatar ? avatar.replace('_normal', '_400x400') : null,
    banner: banner ? `${banner}/1500x500` : null,
    followers: u.relationship_counts?.followers ?? l.followers_count ?? 0,
    following: u.relationship_counts?.following ?? l.friends_count ?? 0,
    posts: u.tweet_counts?.tweets ?? l.statuses_count ?? 0,
    location: u.location?.location ?? l.location ?? '',
    url: site,
  };
}

/** Cursor para pedir la página siguiente de una lista (null = no hay más) */
export function bottomCursor(instructions: Json[]): string | null {
  for (const ins of instructions ?? []) {
    const entries: Json[] = ins.entries ?? (ins.entry ? [ins.entry] : []);
    for (const e of entries) {
      const c = e.content ?? {};
      if ((c.cursorType ?? c.cursor_type) === 'Bottom' && c.value) return c.value;
      // a veces viene adentro de un ítem
      const ic = c.itemContent ?? c.content;
      if ((ic?.cursorType ?? ic?.cursor_type) === 'Bottom' && ic.value) return ic.value;
    }
  }
  return null;
}

/**
 * Tweets de un perfil (UserTweets, UserOriginalsTimeline o UserRepostsTimeline), el fijado primero.
 * Los retweets traen el tweet original con `retweetedBy`. `cursor` sirve para pedir la página siguiente.
 */
export function parseUserTweets(json: Json): { tweets: Tweet[]; pinnedId: string | null; cursor: string | null } {
  const r = json?.data?.user?.result ?? json?.data?.user_result_by_screen_name?.result;
  const tl = r?.timeline?.timeline ?? r?.timeline_v2?.timeline;
  const instructions: Json[] = tl?.instructions ?? findInstructions(json?.data) ?? [];
  // el fijado viene en su propia instrucción (TimelinePinEntry) o marcado con socialContext "Pin"
  const pinContent = (i: Json) => contentOf(i.entry?.content);
  const isPin = (i: Json) =>
    (i.type ?? i.__typename) === 'TimelinePinEntry' ||
    pinContent(i)?.socialContext?.contextType === 'Pin' ||
    pinContent(i)?.social_context?.context_type === 'Pin';
  const pin = instructions.find(isPin);
  const pinned = pin ? tweetOf(pinContent(pin)?.tweet_results?.result) : null;
  const rest = tweetsOf(instructions.filter((i) => !isPin(i)));
  return {
    tweets: pinned ? [pinned, ...rest.filter((t) => t.id !== pinned.id)] : rest,
    pinnedId: pinned?.id ?? null,
    cursor: bottomCursor(instructions),
  };
}

/** La dirección del pedido UserTweets con otro cursor (para traer la página siguiente) */
export function withCursor(url: string, cursor: string): string {
  const [base, query = ''] = url.split('?');
  const params = query.split('&').filter(Boolean);
  const out = params.map((p) => {
    const [k, v = ''] = p.split('=');
    if (k !== 'variables') return p;
    const vars = JSON.parse(decodeURIComponent(v)) as Json;
    return `variables=${encodeURIComponent(JSON.stringify({ ...vars, cursor }))}`;
  });
  return `${base}?${out.join('&')}`;
}

/** Una respuesta GraphQL de x.com, capturada de la red o del HTML de la página */
export interface Captured {
  op: string;
  text: string;
  /** dirección del pedido (para pedir la página siguiente con otro cursor) */
  url?: string;
}

/** Un string de JS desde `i` (justo después de la comilla) hasta la comilla que lo cierra */
function readJsString(s: string, i: number): string | null {
  let j = i;
  while (j < s.length) {
    const c = s[j];
    if (c === '\\') j += 2;
    else if (c === '"') break;
    else j++;
  }
  if (j >= s.length) return null;
  const raw = s.slice(i, j);
  try {
    return JSON.parse(`"${raw}"`) as string;
  } catch {
    return raw.replace(/\\(.)/g, '$1');
  }
}

/**
 * Desde nov 2026 x.com arma el hilo, el perfil y los guardados en el servidor: las respuestas GraphQL
 * vienen dentro del HTML (`{kind:1,requestId:N,key:"<queryId>{variables}",result:{kind:"Result.Ok",value:"<json>"}}`)
 * y el nombre de cada pedido en `{requestId:N,key:"…",name:"Op"}`. Se sacan de ahí.
 */
export function ssrPayloads(html: string): Captured[] {
  const names = new Map<string, string>();
  for (const m of html.matchAll(/requestId:(\d+),key:"(?:[^"\\]|\\.)*",name:"(\w+)"/g)) names.set(m[1], m[2]);
  const out: Captured[] = [];
  const re = /requestId:(\d+),key:"((?:[^"\\]|\\.)*)",result:(?:\$R\[\d+\]=)?\{kind:"Result\.Ok",value:"/g;
  for (const m of html.matchAll(re)) {
    const text = readJsString(html, (m.index ?? 0) + m[0].length);
    if (!text) continue;
    const op = names.get(m[1]) ?? '?';
    const key = readJsString(`${m[2]}"`, 0) ?? '';
    const qid = key.match(/^([\w-]+)(\{.*\})$/);
    out.push({ op, text, url: qid ? opUrl(qid[1], op, qid[2]) : undefined });
  }
  return out;
}

/**
 * Los pedidos que la página armó en el servidor, aunque su respuesta no haya llegado entera: el nombre y
 * la clave (queryId + variables) vienen antes que el resultado. Sirve para pedir lo mismo por la API.
 */
export function ssrRequests(html: string): { op: string; url: string }[] {
  const out: { op: string; url: string }[] = [];
  for (const m of html.matchAll(/requestId:\d+,key:"((?:[^"\\]|\\.)*)",name:"(\w+)"/g)) {
    const key = readJsString(`${m[1]}"`, 0) ?? '';
    const qid = key.match(/^([\w-]+)(\{.*\})$/);
    if (qid) out.push({ op: m[2], url: opUrl(qid[1], m[2], qid[2]) });
  }
  return out;
}

/** Dirección de un pedido GraphQL de x.com (las variables tal cual, en JSON) */
export function opUrl(queryId: string, op: string, vars: string | Json): string {
  const v = typeof vars === 'string' ? vars : JSON.stringify(vars);
  return `https://api.x.com/graphql/${queryId}/${op}?variables=${encodeURIComponent(v)}`;
}

/** El mismo pedido con otra operación (mismas variables): de los originales de un perfil a sus retweets */
export function swapOp(url: string, queryId: string, op: string): string {
  return url.replace(/\/graphql\/[\w-]+\/\w+(?=\?|$)/, `/graphql/${queryId}/${op}`);
}

/**
 * Junta dos listas de un perfil (posts y retweets) de la más nueva a la más vieja.
 * Un retweet cuenta desde que se retwitteó (`sortId`), no desde que se escribió el original.
 */
export function mergeByTime(a: Tweet[], b: Tweet[]): Tweet[] {
  const key = (t: Tweet) => BigInt((t.sortId ?? t.id).replace(/\D/g, '') || '0');
  return mergePages([a, b]).sort((x, y) => (key(y) > key(x) ? 1 : key(y) < key(x) ? -1 : 0));
}

/** Link para compartir: solo usuario e id, sin ?s=, &t= ni ningún otro parámetro de seguimiento */
export function cleanTweetUrl(handle: string, id: string): string {
  const user = handle.replace(/^@/, '').replace(/[^A-Za-z0-9_]/g, '') || 'i';
  return `https://x.com/${user}/status/${id.replace(/\D/g, '')}`;
}
