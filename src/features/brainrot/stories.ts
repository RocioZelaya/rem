import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { all, run } from '@/db';
import { t } from '@/i18n';
import { fetchWithTimeout, readJson } from '@/lib/http';
import { newId } from '@/lib/random';
import type { ComposeOptions } from '../../../modules/rem-video';
import { MAX_STORY_MS, PHOTO_STORY_MS } from './ig/music';
import { freshToken, GRAPH, VERSION } from './instagram';

/**
 * Historias de Instagram publicadas desde rem (Instagram API with Instagram Login, cuenta Creador).
 * La API no acepta archivos: pide una URL pública. La foto se sube a un lugar temporal
 * (litterbox.catbox.moe la borra a la hora; si falla, uguu.se, a las 3 h); Instagram la copia apenas se crea la historia.
 */

export type StoryStep = 'preparando' | 'subiendo' | 'procesando' | 'publicando' | 'publicada';

/** Recorte centrado a 9:16 (el formato de las historias) */
export function cropFor(width: number, height: number) {
  const target = 9 / 16;
  if (width / height > target) {
    const w = Math.round(height * target);
    return { originX: Math.round((width - w) / 2), originY: 0, width: w, height };
  }
  const h = Math.round(width / target);
  return { originX: 0, originY: Math.round((height - h) / 2), width, height: h };
}

/** JPEG de 1080×1920 listo para Instagram */
async function prepareImage(uri: string): Promise<string> {
  const original = await ImageManipulator.manipulate(uri).renderAsync();
  const ctx = ImageManipulator.manipulate(uri).crop(cropFor(original.width, original.height)).resize({ width: 1080, height: 1920 });
  const out = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.9 });
  return out.uri;
}

type Fetch = typeof fetch;

/** Qué se sube: la foto de siempre o el mp4 de una story de video (IG-08, IG-21) */
export type UploadKind = 'image' | 'video';

/** Nombre, tipo MIME y espera de la subida según lo que se sube (un video tarda más) */
export const uploadFile = (kind: UploadKind) =>
  kind === 'video' ? { name: 'rem-story.mp4', type: 'video/mp4', timeoutMs: 180000 } : { name: 'rem-story.jpg', type: 'image/jpeg', timeoutMs: 30000 };

/** Lugares donde se sube la foto o el video por un rato (en orden): cada uno devuelve la URL pública o tira un error claro */
const HOSTS: { name: string; upload: (uri: string, f: Fetch, kind: UploadKind) => Promise<string> }[] = [
  {
    name: 'litterbox',
    upload: async (uri, f, kind) => {
      const file = uploadFile(kind);
      const form = new FormData();
      form.append('reqtype', 'fileupload');
      form.append('time', '1h');
      form.append('fileToUpload', { uri, name: file.name, type: file.type } as unknown as Blob);
      const res = await fetchWithTimeout(f, 'https://litterbox.catbox.moe/resources/internals/api.php', { method: 'POST', body: form }, file.timeoutMs);
      const text = (await res.text()).trim();
      if (!res.ok || !/^https:\/\//.test(text)) throw new Error(/^</.test(text) ? t('x.story.photoServerFailed', { status: res.status }) : text.slice(0, 80) || t('x.story.code', { status: res.status }));
      return text;
    },
  },
  {
    name: 'uguu',
    upload: async (uri, f, kind) => {
      const file = uploadFile(kind);
      const form = new FormData();
      form.append('files[]', { uri, name: file.name, type: file.type } as unknown as Blob);
      // i18n-ok: dirección
      const res = await fetchWithTimeout(f, 'https://uguu.se/upload', { method: 'POST', body: form }, file.timeoutMs);
      const json = await readJson<{ success?: boolean; files?: { url?: string }[]; description?: string }>(res, t('x.story.photoServer'));
      const url = json.files?.[0]?.url;
      if (!res.ok || !url) throw new Error(json.description ?? t('x.story.code', { status: res.status }));
      return url;
    },
  },
];

/** Sube la foto (o el video) a un lugar público por un rato y devuelve su URL. Empieza por el host `from` y prueba los siguientes si falla */
export async function uploadTemp(uri: string, f: Fetch = fetch, from = 0, kind: UploadKind = 'image'): Promise<{ url: string; host: number }> {
  const errors: string[] = [];
  for (let i = from; i < HOSTS.length; i++) {
    try {
      return { url: await HOSTS[i].upload(uri, f, kind), host: i };
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  }
  const all = errors.join(' · ');
  throw new Error(kind === 'video' ? t('story.errors.uploadFailed', { errors: all }) : t('x.story.uploadFailed', { errors: all }));
}

/** Instagram no pudo bajar la foto del lugar temporal (se prueba con otro). Reconoce el error de Meta y el de explainIgError en los dos idiomas */
export const isDownloadError = (message: string) => /download|could not be fetched|URI|no pudo bajar/i.test(message);

/** Mensaje entendible para los errores de Meta más comunes */
export function explainIgError(message: string, code?: number): string {
  if (code === 10 || code === 200 || /permission|scope|not authorized/i.test(message))
    return t('x.story.igNoPermission');
  if (code === 190 || /expired|session/i.test(message)) return t('x.story.igExpired');
  if (/video|duration|codec|audio/i.test(message)) return t('story.errors.igVideoFormat');
  if (/aspect|ratio|size|format/i.test(message)) return t('x.story.igFormat');
  if (isDownloadError(message)) return t('x.story.igDownload');
  return message;
}

async function ig<T>(f: Fetch, method: 'GET' | 'POST', path: string, params: Record<string, string>): Promise<T> {
  const res = await f(`${GRAPH}/${VERSION}/${path}?${new URLSearchParams(params).toString()}`, { method });
  const json = await readJson<{ error?: { message?: string; code?: number } } & T>(res, 'Instagram');
  if (!res.ok || json.error) throw new Error(explainIgError(json.error?.message ?? `HTTP ${res.status}`, json.error?.code));
  return json as T;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Crea la historia, espera a que Instagram la procese y la publica. Devuelve el id de la publicación */
export const publishStory = (imageUrl: string, token: string, onStep: (s: StoryStep) => void, f: Fetch = fetch, wait: (ms: number) => Promise<unknown> = sleep) =>
  publishMedia({ image_url: imageUrl, media_type: 'STORIES' }, token, onStep, f, wait);

/** Cuántas veces y cada cuánto se pregunta si Instagram terminó de procesar: una foto tarda segundos, un video hasta un par de minutos */
export const pollPlan = (kind: UploadKind) => (kind === 'video' ? { tries: 60, everyMs: 3000 } : { tries: 20, everyMs: 1500 });

/** Lo mismo con un video (IG-08, IG-21). `onWait` recibe los segundos que lleva procesando */
export const publishVideoStory = (
  videoUrl: string,
  token: string,
  onStep: (s: StoryStep) => void,
  f: Fetch = fetch,
  wait: (ms: number) => Promise<unknown> = sleep,
  onWait?: (seconds: number) => void,
) => publishMedia({ video_url: videoUrl, media_type: 'STORIES' }, token, onStep, f, wait, 'video', onWait);

/** Lo mismo para un post del feed con su texto (IG-19) */
export const publishPost = (imageUrl: string, caption: string, token: string, onStep: (s: StoryStep) => void, f: Fetch = fetch, wait: (ms: number) => Promise<unknown> = sleep) =>
  publishMedia({ image_url: imageUrl, ...(caption.trim() ? { caption: caption.trim() } : {}) }, token, onStep, f, wait);

async function publishMedia(
  params: Record<string, string>,
  token: string,
  onStep: (s: StoryStep) => void,
  f: Fetch,
  wait: (ms: number) => Promise<unknown>,
  kind: UploadKind = 'image',
  onWait?: (seconds: number) => void,
): Promise<string> {
  const container = await ig<{ id: string }>(f, 'POST', 'me/media', { ...params, access_token: token });
  onStep('procesando');
  const plan = pollPlan(kind);
  const video = kind === 'video';
  for (let i = 0; i < plan.tries; i++) {
    const st = await ig<{ status_code?: string; status?: string }>(f, 'GET', container.id, { fields: video ? 'status_code,status' : 'status_code', access_token: token });
    if (st.status_code === 'FINISHED') break;
    if (st.status_code === 'ERROR' || st.status_code === 'EXPIRED') throw new Error(video ? videoFailed(st.status) : t('x.story.igProcessFailed'));
    if (i === plan.tries - 1) throw new Error(video ? t('story.errors.igSlow') : t('x.story.igSlow'));
    onWait?.(Math.round(((i + 1) * plan.everyMs) / 1000));
    await wait(plan.everyMs);
  }
  onStep('publicando');
  const post = await ig<{ id: string }>(f, 'POST', 'me/media_publish', { creation_id: container.id, access_token: token });
  onStep('publicada');
  return post.id;
}

/** Instagram no pudo procesar el video: el detalle de Meta (en inglés) va entre paréntesis si vino */
export function videoFailed(status?: string): string {
  const why = status?.replace(/^error:?/i, '').trim();
  return why ? `${t('story.errors.igProcessFailed')} (${why})` : t('story.errors.igProcessFailed');
}

/** Recorte centrado para un post: Instagram acepta de 4:5 (vertical) a 1,91:1 (apaisada) */
export function postCropFor(width: number, height: number) {
  const r = width / height;
  if (r < 4 / 5) {
    const h = Math.round((width * 5) / 4);
    return { originX: 0, originY: Math.round((height - h) / 2), width, height: h };
  }
  if (r > 1.91) {
    const w = Math.round(height * 1.91);
    return { originX: Math.round((width - w) / 2), originY: 0, width: w, height };
  }
  return { originX: 0, originY: 0, width, height };
}

/** JPEG de 1080 de ancho, dentro de las proporciones que acepta el feed */
async function preparePost(uri: string): Promise<string> {
  const original = await ImageManipulator.manipulate(uri).renderAsync();
  const ctx = ImageManipulator.manipulate(uri).crop(postCropFor(original.width, original.height)).resize({ width: 1080 });
  const out = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.9 });
  return out.uri;
}

/** Sube la foto (o el video) a un lugar temporal y publica; si Instagram no puede bajarlo de ahí, prueba con el siguiente */
async function uploadAndPublish(
  file: string,
  token: string,
  onStep: (s: StoryStep) => void,
  publish: (url: string, token: string) => Promise<string>,
  kind: UploadKind = 'image',
): Promise<string> {
  for (let from = 0; ; ) {
    onStep('subiendo');
    const up = await uploadTemp(file, fetch, from, kind);
    try {
      return await publish(up.url, token);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const retry = isDownloadError(msg) || msg === t('x.story.igProcessFailed') || msg.startsWith(t('story.errors.igProcessFailed'));
      if (up.host + 1 >= HOSTS.length || !retry) throw e;
      from = up.host + 1;
    }
  }
}

/** Publica una foto como post del feed con su texto (IG-19). Devuelve el id de la publicación */
export async function postPhoto(localUri: string, caption: string, onStep: (s: StoryStep) => void): Promise<string> {
  const tk = await freshToken();
  if (!tk) throw new Error(t('x.story.connectFirst'));
  const jpeg = await preparePost(localUri);
  return uploadAndPublish(jpeg, tk.token, onStep, (url, token) => publishPost(url, caption, token, onStep));
}

/** Todo el camino desde la foto elegida hasta la historia publicada */
export async function postStory(localUri: string, onStep: (s: StoryStep) => void): Promise<string> {
  const tk = await freshToken();
  if (!tk) throw new Error(t('x.story.connectFirst'));
  const jpeg = await prepareImage(localUri);
  const id = await uploadAndPublish(jpeg, tk.token, onStep, (url, token) => publishStory(url, token, onStep));
  run('INSERT INTO stories (id, ig_media_id, local_uri, posted_at) VALUES (?,?,?,?)', [newId(), id, jpeg, Date.now()]);
  return id;
}

/**
 * Lo que se le pide a rem-video para armar la story:
 * - video: el video (hasta 60 s), sin su sonido si se silenció o si lleva música, con la capa de textos encima;
 * - foto con música: la foto ya con los textos dibujados, fija lo que dura el tramo de música.
 */
export function composeOptions(p: {
  kind: UploadKind;
  uri: string;
  videoMs: number;
  muted: boolean;
  overlayPng?: string;
  music?: { uri: string; startMs: number; durationMs: number };
}): ComposeOptions {
  if (p.kind === 'video') {
    // sin duración conocida (0) se corta en 60 s: si el video es más corto, termina donde termina
    const durationMs = p.videoMs > 0 ? Math.min(Math.max(p.videoMs, 1000), MAX_STORY_MS) : MAX_STORY_MS;
    return {
      video: p.uri,
      durationMs,
      removeAudio: p.muted || !!p.music,
      ...(p.music ? { music: { ...p.music, durationMs: Math.min(p.music.durationMs, durationMs) } } : {}),
      ...(p.overlayPng ? { overlayPng: p.overlayPng } : {}),
    };
  }
  return { image: p.uri, durationMs: p.music?.durationMs ?? PHOTO_STORY_MS, removeAudio: false, ...(p.music ? { music: p.music } : {}) };
}

/**
 * Publica como story el mp4 armado en el teléfono (video, o foto con música; IG-08, IG-21).
 * `thumb` es la imagen que queda en "publicadas desde rem" (el mp4 vive en el caché y se borra)
 */
export async function postVideoStory(mp4: string, thumb: string, onStep: (s: StoryStep) => void, onWait?: (seconds: number) => void): Promise<string> {
  const tk = await freshToken();
  if (!tk) throw new Error(t('x.story.connectFirst'));
  const id = await uploadAndPublish(mp4, tk.token, onStep, (url, token) => publishVideoStory(url, token, onStep, fetch, sleep, onWait), 'video');
  run('INSERT INTO stories (id, ig_media_id, local_uri, posted_at) VALUES (?,?,?,?)', [newId(), id, thumb, Date.now()]);
  return id;
}

export const storiesPosted = () =>
  all<{ id: string; ig_media_id: string | null; local_uri: string; posted_at: number }>('SELECT * FROM stories ORDER BY posted_at DESC LIMIT 12');
