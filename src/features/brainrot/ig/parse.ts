/**
 * Lee las respuestas GraphQL de instagram.com y las pasa a lo que muestra rem.
 * Funciones puras (sin la página ni la base): se prueban con respuestas de ejemplo.
 */
import { t } from '@/i18n';
import enIg from '@/i18n/en/ig';
import esIg from '@/i18n/es/ig';

export interface IgThread {
  /** el de la dirección /direct/t/<id>/ */
  id: string;
  /** el que piden los cambios (mandar, reaccionar) */
  fbid: string;
  name: string;
  preview: string;
  /** último movimiento (ms): también cambia con reacciones y avisos */
  at: number;
  /** el último mensaje que rem muestra (ms): con este se compara lo que viste */
  lastMsgAt: number;
  unread: boolean;
  avatar: string | null;
  group: boolean;
}

export type IgMessageKind = 'text' | 'photo' | 'post' | 'clip' | 'story' | 'info';

export interface IgMessage {
  /** id del mensaje en Instagram (sirve para reaccionar) */
  id: string;
  at: number;
  /** nombre de quien lo mandó */
  from: string;
  /** su usuario (sin apodos) */
  user: string | null;
  mine: boolean;
  text: string;
  kind: IgMessageKind;
  media: string | null;
  /** alto / ancho de la foto o portada */
  ratio: number | null;
  /** creador del reel o post compartido */
  author: string | null;
  /** código de instagram.com/reel/<code> o /p/<code> */
  code: string | null;
  reactions: string[];
  /** el mensaje al que responde (IG-22); null si no es una respuesta */
  reply?: IgReply | null;
}

/** Qué era el mensaje respondido, para la cita cuando no tiene texto */
export type IgReplyWhat = 'text' | 'photo' | 'video' | 'reel' | 'post' | 'story' | 'other';

/** La cita de una respuesta: a qué mensaje responde y de quién era */
export interface IgReply {
  /** message_id del mensaje respondido ("mid.$…"): con este se salta a él y se manda la respuesta */
  id: string;
  /** el mensaje respondido es tuyo */
  mine: boolean;
  /** nombre de quien escribió el mensaje respondido */
  from: string;
  /** quien responde se responde a sí mismo */
  self: boolean;
  /** texto del mensaje respondido ('' si era una foto, un reel…) */
  text: string;
  what: IgReplyWhat;
}

export interface IgThreadDetail {
  title: string;
  handle: string;
  fbid: string;
  /** tu id de mensajería (para saber qué mensajes son tuyos en las páginas más viejas) */
  me: string;
  /** del más viejo al más nuevo */
  messages: IgMessage[];
  /** para pedir mensajes más viejos (null: no hay más) */
  older: string | null;
  canSend: boolean;
}

export interface IgStoryItem {
  id: string;
  pk: string;
  takenAt: number;
  image: string | null;
  /** la misma foto en chico, para las grillas (sin ella, `image`) */
  thumb?: string | null;
  video: string | null;
  width: number;
  height: number;
  duration: number | null;
  liked: boolean;
  canReply: boolean;
}

export interface IgStoryReel {
  /** id de la persona (o `highlight:…` en una destacada) */
  userId: string;
  username: string;
  avatar: string | null;
  items: IgStoryItem[];
  /** nombre de la destacada */
  title?: string;
}

export interface IgCollection {
  id: string;
  name: string;
  count: number;
  cover: string | null;
}

/* ---------- formas (parciales) de las respuestas ---------- */

interface RawUser {
  id?: string;
  pk?: string;
  username?: string;
  full_name?: string;
  profile_pic_url?: string;
  interop_messaging_user_fbid?: string;
}

interface RawMessage {
  id?: string;
  message_id?: string;
  timestamp_ms?: string;
  sender_fbid?: string;
  sender?: { name?: string; user_dict?: RawUser | null } | null;
  content_type?: string;
  text_body?: string | null;
  igd_snippet?: string | null;
  content?: {
    __typename?: string;
    text_body?: string;
    xma_text_body?: string;
    text_fragments?: { plaintext?: string }[];
    is_reaction_action_log?: boolean;
    attachments?: {
      preview_cdn_url?: string;
      attachment_cdn_url?: string;
      preview_width?: number;
      preview_height?: number;
    }[];
    xma?: {
      __typename?: string;
      header_title_text?: string | null;
      title_text?: string | null;
      caption_body_text?: string | null;
      eyebrow_text?: string | null;
      target_url?: string | null;
      preview_image?: {
        url?: string;
        width?: number;
        height?: number;
        preview_image_decoration_type?: string;
      } | null;
    } | null;
  } | null;
  reactions?: { reaction?: string; sender_fbid?: string }[];
  /** el mensaje al que responde (viene entero, con la misma forma) */
  replied_to_message_id?: string | null;
  replied_to_message?: RawMessage | null;
}

interface RawThread {
  id?: string;
  thread_key?: string;
  thread_fbid?: string;
  thread_title?: string | null;
  is_group?: boolean;
  thread_subtype?: string;
  last_activity_timestamp_ms?: string;
  marked_as_unread?: boolean;
  users?: RawUser[];
  viewer?: RawUser | null;
  viewer_id?: string;
  thread_image_url?: string | null;
  slide_read_receipts?: {
    participant_fbid?: string;
    watermark_timestamp_ms?: string;
  }[];
  slide_messages?: {
    edges?: { node?: RawMessage }[];
    page_info?: { end_cursor?: string | null; has_next_page?: boolean };
  };
  input_mode?: number;
}

const num = (s: string | number | null | undefined) => Number(s ?? 0) || 0;

/** Código del reel o post en una dirección de instagram.com */
export function codeFromUrl(url: string | null | undefined): string | null {
  const m = (url ?? '').match(/instagram\.com\/(?:reel|reels|p)\/([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : null;
}

/** Qué es cada mensaje y qué se muestra de él */
export function parseMessage(n: RawMessage, viewerFbid: string): IgMessage | null {
  const c = n.content ?? {};
  const type = c.__typename ?? '';
  const mine = !!viewerFbid && n.sender_fbid === viewerFbid;
  const user = n.sender?.user_dict?.username ?? null;
  const base = {
    id: n.message_id ?? n.id ?? '',
    at: num(n.timestamp_ms),
    from: n.sender?.name || user || '',
    user,
    mine,
    media: null as string | null,
    ratio: null as number | null,
    author: null as string | null,
    code: null as string | null,
    reactions: (n.reactions ?? []).map((r) => r.reaction ?? '').filter(Boolean),
    reply: replyOf(n, viewerFbid),
  };
  if (type === 'SlideMessageAdminText') {
    // "x reaccionó 😂 a tu mensaje": la reacción ya se ve en la burbuja
    if (c.is_reaction_action_log) return null;
    const text = (c.text_fragments ?? [])
      .map((f) => f.plaintext ?? '')
      .join('')
      .trim();
    return text ? { ...base, kind: 'info', text } : null;
  }
  if (type === 'SlideMessageImageContent') {
    const a = c.attachments?.[0];
    return {
      ...base,
      kind: 'photo',
      text: '',
      media: a?.preview_cdn_url ?? a?.attachment_cdn_url ?? null,
      ratio: a?.preview_width ? (a.preview_height ?? a.preview_width) / a.preview_width : null,
    };
  }
  // la bandeja trae los mensajes compartidos sin detalle: se usa el resumen de Instagram
  if (type === 'SlideMessageXMAContent' && !c.xma) {
    const written = (c.xma_text_body ?? n.text_body ?? '').trim();
    return {
      ...base,
      kind: 'info',
      text: written || translateSnippet((n.igd_snippet ?? '').trim()) || t('ig.snippet.sentSomething'),
    };
  }
  if (type === 'SlideMessageXMAContent') {
    const x = c.xma ?? {};
    const xt = x.__typename ?? '';
    const written = (c.xma_text_body ?? n.text_body ?? '').trim();
    if (/Placeholder/.test(xt)) {
      // reel borrado o story vencida: se dice qué era y se deja lo que se escribió
      const what = /story/i.test(`${x.eyebrow_text ?? ''} ${x.caption_body_text ?? ''}`) ? t('ig.snippet.storyGone') : t('ig.snippet.contentGone');
      return {
        ...base,
        kind: 'info',
        text: written ? `${written}\n(${what})` : `(${what})`,
      };
    }
    const url = x.target_url ?? '';
    const img = x.preview_image ?? {};
    const isStory = /\/stories\//.test(url) || n.content_type === 'MONTAGE_SHARE_XMA';
    const code = codeFromUrl(url);
    const isClip = /\/reels?\//.test(url) || img.preview_image_decoration_type === 'REEL';
    return {
      ...base,
      kind: isStory ? 'story' : code ? (isClip ? 'clip' : 'post') : 'photo',
      text: isStory ? [x.eyebrow_text ? storyLine(x.eyebrow_text) : '', written].filter(Boolean).join('\n') : written,
      media: img.url ?? null,
      ratio: img.width ? (img.height ?? img.width) / img.width : null,
      author: x.header_title_text ?? null,
      code: isStory ? null : code,
    };
  }
  const text = (c.text_body ?? n.text_body ?? '').trim();
  if (text) return { ...base, kind: 'text', text };
  // algo que rem todavía no sabe mostrar (audio, sticker…): el resumen que da Instagram
  const snippet = (n.igd_snippet ?? '').trim();
  return snippet ? { ...base, kind: 'info', text: translateSnippet(snippet) } : null;
}

/** La cita de una respuesta (IG-22): el mensaje respondido, leído con las mismas reglas que cualquier mensaje */
function replyOf(n: RawMessage, viewerFbid: string): IgReply | null {
  const r = n.replied_to_message;
  const id = n.replied_to_message_id || r?.message_id || r?.id;
  if (!id) return null;
  if (!r) return { id, mine: false, from: '', self: false, text: '', what: 'other' };
  // sin su propia respuesta adentro (no se arma una cita de la cita)
  const p = parseMessage({ ...r, replied_to_message: null, replied_to_message_id: null }, viewerFbid);
  const type = r.content_type ?? '';
  const byKind: Partial<Record<IgMessageKind, IgReplyWhat>> = {
    clip: 'reel',
    post: 'post',
    story: 'story',
    photo: 'photo',
  };
  const what: IgReplyWhat =
    (p && byKind[p.kind]) ??
    // fotos y videos "de una vista" no traen nada que rem lea: se dice qué eran
    (/VIDEO/i.test(type) ? 'video' : /IMAGE|PHOTO/i.test(type) ? 'photo' : p?.text ? 'text' : 'other');
  return {
    id,
    mine: !!viewerFbid && r.sender_fbid === viewerFbid,
    from: r.sender?.name || r.sender?.user_dict?.username || '',
    self: !!r.sender_fbid && r.sender_fbid === n.sender_fbid,
    text: (p?.text ?? '').replace(/\s*\n+\s*/g, ' · ').trim(),
    what,
  };
}

/**
 * Arriba de la cita, como Instagram: "respondiste a Ana", "te respondió", "te respondiste", "se respondió".
 * `fallback`: el nombre del chat, por si Instagram no dice de quién era el mensaje.
 */
export function replyLabel(m: Pick<IgMessage, 'mine' | 'reply'>, fallback = ''): string {
  const r = m.reply;
  if (!r) return '';
  const name = r.from || fallback || t('ig.someone');
  if (m.mine) return r.mine ? t('ig.reply.youSelf') : t('ig.reply.youTo', { name });
  if (r.mine) return t('ig.reply.toYou');
  return r.self ? t('ig.reply.self') : t('ig.reply.to', { name });
}

/** El texto de la cita: lo que decía el mensaje o qué era ("una foto", "un reel") */
export function replySnippet(r: Pick<IgReply, 'text' | 'what'>): string {
  if (r.text) return r.text;
  switch (r.what) {
    case 'photo':
      return t('ig.reply.what.photo');
    case 'video':
      return t('ig.reply.what.video');
    case 'reel':
      return t('ig.reply.what.reel');
    case 'post':
      return t('ig.reply.what.post');
    case 'story':
      return t('ig.reply.what.story');
    default:
      return t('ig.reply.what.other');
  }
}

/** Una respuesta que estás por mandar: la misma cita, armada con el mensaje elegido */
export function replyTo(m: IgMessage): IgReply {
  const what: IgReplyWhat = m.kind === 'clip' ? 'reel' : m.kind === 'post' || m.kind === 'story' || m.kind === 'photo' ? m.kind : m.text ? 'text' : 'other';
  return {
    id: m.id,
    mine: m.mine,
    from: m.from,
    self: m.mine,
    text: m.text.replace(/\s*\n+\s*/g, ' · ').trim(),
    what,
  };
}

/** "Replied to @x's story" / "Mentioned you in their story" en castellano */
function storyLine(s: string) {
  if (/^Replied to/i.test(s)) return t('ig.snippet.storyReplied');
  if (/^Mentioned you/i.test(s)) return t('ig.snippet.storyMentioned');
  if (/^Reacted/i.test(s)) return t('ig.snippet.storyReacted');
  return t('ig.snippet.storyShared');
}

/** Resúmenes en inglés que da la web ("sent an attachment.") */
export function translateSnippet(s: string): string {
  // lo tuyo ("You: …", "You sent …") va sin el "You": la vista previa le pone "vos: "
  return s
    .replace(/^You:\s*/, '')
    .replace(/^You (?=sent|shared|liked)/, '')
    .replace(/\bsent an attachment\.?$/, t('ig.snippet.attachment'))
    .replace(/\bsent a voice message\.?$/, t('ig.snippet.voice'))
    .replace(/\bsent a sticker\.?$/, t('ig.snippet.sticker'))
    .replace(/\bsent a photo\.?$/, t('ig.snippet.photo'))
    .replace(/\bsent a video\.?$/, t('ig.snippet.video'))
    .replace(/\bsent a GIF\.?$/, t('ig.snippet.gif'))
    .replace(/\bshared a reel\.?$/, t('ig.snippet.sharedReel'))
    .replace(/\bshared a post\.?$/, t('ig.snippet.sharedPost'))
    .replace(/\bliked a message\.?$/, t('ig.snippet.liked'))
    .replace(/\breacted (.+) to your message\s*$/, t('ig.snippet.reacted'))
    .replace(/\bsent a link\.?$/, t('ig.snippet.link'))
    .replace(/\bunsent a message\.?$/, t('ig.snippet.unsent'))
    .replace(/\bstarted a video chat\.?$/, t('ig.snippet.videoChat'))
    .replace(/\bmissed (a|your) (video )?call\.?$/, t('ig.snippet.missedCall'))
    .replace(/^Message unavailable$/, t('ig.snippet.unavailable'));
}

/**
 * La vista previa es de un mensaje tuyo (empieza con "vos: " / "you: "). Acepta los dos idiomas:
 * la bandeja guardada en la base pudo armarse con el teléfono en otro idioma.
 */
export const isOwnPreview = (preview: string) => [esIg.preview.you, enIg.preview.you].some((p) => preview.startsWith(p.trim()));

/** Lo que dice la vista previa de la bandeja sobre el último mensaje */
export function previewOf(m: IgMessage | null): string {
  if (!m) return '';
  const who = m.mine ? t('ig.preview.you') : '';
  switch (m.kind) {
    case 'clip':
      return `${who}${m.text || t('ig.preview.reel')}`;
    case 'post':
      return `${who}${m.text || t('ig.preview.post')}`;
    case 'photo':
      return `${who}${m.text || t('ig.preview.photo')}`;
    case 'story':
      return `${who}${m.text || t('ig.preview.story')}`.replace(/\n/g, ' · ');
    default:
      return `${who}${m.text}`.replace(/\n/g, ' ');
  }
}

const viewerFbidOf = (t: RawThread) => t.viewer?.interop_messaging_user_fbid ?? '';

/** Sin leer: lo último que pasó es más nuevo que lo que leíste en Instagram (y no lo mandaste vos) */
function unreadOf(t: RawThread, last: IgMessage | null): boolean {
  if (t.marked_as_unread) return true;
  if (!last || last.mine) return false;
  const me = viewerFbidOf(t);
  const mark = t.slide_read_receipts?.find((r) => r.participant_fbid === me);
  return num(mark?.watermark_timestamp_ms) < last.at;
}

function threadOf(t: RawThread): IgThread | null {
  const id = t.thread_key ?? t.thread_fbid ?? t.id;
  if (!id) return null;
  const me = viewerFbidOf(t);
  const nodes = (t.slide_messages?.edges ?? []).map((e) => e.node).filter((n): n is RawMessage => !!n);
  // los mensajes vienen del más nuevo al más viejo; se saltea lo que no se muestra (avisos de reacciones)
  const parsed = nodes.map((n) => parseMessage(n, me)).filter((m): m is IgMessage => !!m);
  const last = parsed[0] ?? null;
  // el chat guarda solo mensajes con id (messagesOf): con el mismo criterio se compara si hay algo nuevo,
  // si no la precarga volvía a leer el chat cada minuto sin traer nada
  const lastWithId = parsed.find((m) => !!m.id) ?? null;
  const users = t.users ?? [];
  const group = !!t.is_group || /GROUP/.test(t.thread_subtype ?? '');
  const other = users[0];
  const preview = previewOf(last);
  return {
    id: String(id),
    fbid: String(t.id ?? t.thread_fbid ?? id),
    name: t.thread_title || other?.full_name || other?.username || 'chat',
    // en un chat de a dos, "ana mandó un adjunto" ya se sabe que es ana
    preview: !group && other?.username && preview.startsWith(`${other.username} `) ? preview.slice(other.username.length + 1) : preview,
    at: num(t.last_activity_timestamp_ms),
    lastMsgAt: lastWithId?.at ?? last?.at ?? 0,
    unread: unreadOf(t, last),
    avatar: group ? (t.thread_image_url ?? other?.profile_pic_url ?? null) : (other?.profile_pic_url ?? null),
    group,
  };
}

type Mailbox = {
  threads_by_folder?: {
    edges?: { node?: { as_ig_direct_thread?: RawThread } }[];
    page_info?: { end_cursor?: string | null; has_next_page?: boolean };
  };
  id?: string;
};

/** Una página de la bandeja (primera o siguiente) */
export function parseInbox(json: unknown): {
  threads: IgThread[];
  cursor: string | null;
  mailbox: string | null;
} {
  const d = (json as { data?: Record<string, Mailbox> })?.data ?? {};
  const box = d.get_slide_mailbox_for_iris_subscription ?? d.fetch__SlideMailbox ?? {};
  const f = box.threads_by_folder ?? {};
  const threads = (f.edges ?? [])
    .map((e) => e.node?.as_ig_direct_thread)
    .filter((t): t is RawThread => !!t)
    .map(threadOf)
    .filter((t): t is IgThread => !!t);
  return {
    threads,
    cursor: f.page_info?.has_next_page ? (f.page_info.end_cursor ?? null) : null,
    mailbox: box.id ?? null,
  };
}

/** Mensajes de una página del chat, del más viejo al más nuevo */
function messagesOf(t: RawThread, viewerFbid: string): { messages: IgMessage[]; older: string | null } {
  const sm = t.slide_messages ?? {};
  const messages = (sm.edges ?? [])
    .map((e) => (e.node ? parseMessage(e.node, viewerFbid) : null))
    .filter((m): m is IgMessage => !!m && !!m.id)
    .reverse();
  return {
    messages,
    older: sm.page_info?.has_next_page ? (sm.page_info.end_cursor ?? null) : null,
  };
}

/** El chat abierto: título, usuario, los 20 mensajes más nuevos y el cursor para los anteriores */
export function parseThread(json: unknown): IgThreadDetail | null {
  const t = (
    json as {
      data?: {
        get_slide_thread_nullable?: { as_ig_direct_thread?: RawThread };
      };
    }
  )?.data?.get_slide_thread_nullable?.as_ig_direct_thread;
  if (!t) return null;
  const me = viewerFbidOf(t);
  const { messages, older } = messagesOf(t, me);
  const others = (t.users ?? []).filter((u) => u.interop_messaging_user_fbid !== me);
  return {
    title: t.thread_title || others[0]?.full_name || others[0]?.username || '',
    handle: !t.is_group && others.length === 1 ? (others[0].username ?? '') : '',
    fbid: String(t.id ?? t.thread_fbid ?? ''),
    me,
    messages,
    older,
    // input_mode 1: Instagram no deja escribir (cuenta restringida, chat cerrado)
    canSend: t.input_mode !== 1,
  };
}

/** Página de mensajes más viejos (IGDMessageListOffMsysQuery) */
export function parseOlder(json: unknown, viewerFbid: string): { messages: IgMessage[]; older: string | null } {
  const t = (
    json as {
      data?: { fetch__SlideThread?: { as_ig_direct_thread?: RawThread } };
    }
  )?.data?.fetch__SlideThread?.as_ig_direct_thread;
  return t ? messagesOf(t, viewerFbid) : { messages: [], older: null };
}

/** Junta páginas sin repetir mensajes (por id), del más viejo al más nuevo */
export function mergeMessages(a: IgMessage[], b: IgMessage[]): IgMessage[] {
  const byId = new Map<string, IgMessage>();
  for (const m of [...a, ...b]) byId.set(m.id, m);
  return [...byId.values()].sort((x, y) => x.at - y.at);
}

/* ---------- stories ---------- */

interface RawStoryItem {
  id?: string;
  pk?: string;
  taken_at?: number;
  original_width?: number;
  original_height?: number;
  video_duration?: number | null;
  has_liked?: boolean;
  can_reply?: boolean;
  image_versions2?: { candidates?: { url: string; width?: number }[] };
  video_versions?: { url: string }[] | null;
}

/** Ancho de las miniaturas de las grillas (la foto más grande pesa de más para un cuadrito) */
export const THUMB_W = 360;

/**
 * La versión de la foto más chica que igual tenga al menos `width` px de ancho (si ninguna llega, la más grande).
 * Sin anchos (algunas consultas no los traen), la primera, como siempre.
 */
export function candidateNear(candidates: { url: string; width?: number }[] | undefined, width: number): string | null {
  const list = (candidates ?? []).filter((c) => !!c.url);
  if (!list.length) return null;
  const big = list.filter((c) => (c.width ?? 0) >= width).sort((a, b) => (a.width ?? 0) - (b.width ?? 0))[0];
  return (big ?? [...list].sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]).url;
}

export function parseStories(json: unknown): IgStoryReel[] {
  const reels =
    (
      json as {
        data?: {
          xdt_api__v1__feed__reels_media?: {
            reels_media?: {
              id?: string;
              title?: string | null;
              user?: RawUser;
              items?: RawStoryItem[];
            }[];
          };
        };
      }
    )?.data?.xdt_api__v1__feed__reels_media?.reels_media ?? [];
  return reels.map((r) => ({
    userId: String(r.id ?? r.user?.pk ?? r.user?.id ?? ''),
    username: r.user?.username ?? '',
    avatar: r.user?.profile_pic_url ?? null,
    ...(r.title != null ? { title: r.title } : {}),
    items: (r.items ?? []).map((it) => ({
      id: it.id ?? '',
      // el id ("<pk>_<usuario>") va primero: en las respuestas REST el pk es un número que pierde dígitos
      pk: (it.id ?? '').split('_')[0] || String(it.pk ?? ''),
      takenAt: it.taken_at ?? 0,
      image: it.image_versions2?.candidates?.[0]?.url ?? null,
      thumb: candidateNear(it.image_versions2?.candidates, THUMB_W),
      video: it.video_versions?.[0]?.url ?? null,
      width: it.original_width ?? 1080,
      height: it.original_height ?? 1920,
      duration: it.video_duration ?? null,
      liked: !!it.has_liked,
      canReply: it.can_reply !== false,
    })),
  }));
}

/* ---------- colecciones de guardados ---------- */

interface RawCollection {
  __typename?: string;
  collection_id?: string;
  collection_name?: string;
  collection_media_count?: number | null;
  cover_media?: { image_versions2?: { candidates?: { url: string; width?: number }[] } } | null;
  cover_media_list?: { image_versions2?: { candidates?: { url: string; width?: number }[] } }[] | null;
}

/** Las colecciones que creaste (sin "todo" ni "audio", que son automáticas) */
export function parseCollections(json: unknown): {
  collections: IgCollection[];
  cursor: string | null;
} {
  const c = (
    json as {
      data?: {
        viewer?: {
          collections_unified_with_auto_collections?: {
            edges?: { node?: RawCollection }[];
            page_info?: { end_cursor?: string | null; has_next_page?: boolean };
          };
        };
      };
    }
  )?.data?.viewer?.collections_unified_with_auto_collections;
  const collections = (c?.edges ?? [])
    .map((e) => e.node)
    .filter((n): n is RawCollection => !!n && n.__typename === 'MediaCollection' && !!n.collection_id)
    .map((n) => ({
      id: n.collection_id!,
      name: n.collection_name ?? '',
      count: n.collection_media_count ?? 0,
      // la portada solo se ve en cuadritos: la versión chica
      cover: candidateNear(n.cover_media?.image_versions2?.candidates, THUMB_W) ?? candidateNear(n.cover_media_list?.[0]?.image_versions2?.candidates, THUMB_W),
    }));
  return {
    collections,
    cursor: c?.page_info?.has_next_page ? (c.page_info.end_cursor ?? null) : null,
  };
}

/* ---------- tu perfil ---------- */

export interface IgProfile {
  id: string;
  username: string;
  name: string;
  bio: string;
  avatar: string | null;
  followers: number;
  following: number;
  posts: number;
  /** taken_at (s) de tu story más nueva (0 si no hay) */
  storyAt: number;
}

interface RawProfile extends RawUser {
  biography?: string | null;
  hd_profile_pic_url_info?: { url?: string } | null;
  follower_count?: number | null;
  following_count?: number | null;
  media_count?: number | null;
  latest_reel_media?: number | null;
}

/** Tu perfil (PolarisProfilePageContentQuery) */
export function parseProfile(json: unknown): IgProfile | null {
  const u = (json as { data?: { user?: RawProfile | null } })?.data?.user;
  if (!u?.username) return null;
  return {
    id: String(u.pk ?? u.id ?? ''),
    username: u.username,
    name: u.full_name ?? '',
    bio: u.biography ?? '',
    avatar: u.hd_profile_pic_url_info?.url ?? u.profile_pic_url ?? null,
    followers: u.follower_count ?? 0,
    following: u.following_count ?? 0,
    posts: u.media_count ?? 0,
    storyAt: u.latest_reel_media ?? 0,
  };
}

export interface IgHighlight {
  /** `highlight:<número>` */
  id: string;
  title: string;
  cover: string | null;
}

/** Tus destacadas, en el orden del perfil (PolarisProfileStoryHighlightsTrayContentQuery) */
export function parseHighlights(json: unknown): IgHighlight[] {
  const edges =
    (
      json as {
        data?: {
          highlights?: {
            edges?: {
              node?: {
                id?: string;
                title?: string | null;
                cover_media?: {
                  cropped_image_version?: { url?: string } | null;
                } | null;
              };
            }[];
          };
        };
      }
    )?.data?.highlights?.edges ?? [];
  return edges
    .map((e) => e.node)
    .filter((n) => !!n?.id)
    .map((n) => ({
      id: n!.id!,
      title: n!.title ?? '',
      cover: n!.cover_media?.cropped_image_version?.url ?? null,
    }));
}

/** Días del archivo de stories (los más nuevos primero) */
export interface IgArchiveDay {
  /** `archiveDay:<número>` */
  id: string;
  at: number;
  count: number;
}

export function parseArchiveDays(json: unknown): IgArchiveDay[] {
  const items =
    (
      json as {
        items?: {
          id?: string;
          timestamp?: number;
          latest_reel_media?: number;
          media_count?: number;
        }[];
      }
    )?.items ?? [];
  return items
    .filter((d) => !!d.id)
    .map((d) => ({
      id: d.id!,
      at: d.latest_reel_media ?? d.timestamp ?? 0,
      count: d.media_count ?? 0,
    }))
    .sort((a, b) => b.at - a.at);
}
