import { Directory, File, Paths } from 'expo-file-system';
import type { IgApi } from './IgBridge';

/**
 * Música para las stories (IG-21): tus audios guardados de Instagram.
 * La web los muestra en tu perfil › guardados › Audio (`PolarisAudioCollectionPage`), que los pide con
 * `PolarisAPIGetSavedAudio`: POST a `/api/v1/music/playlist/bookmarked/` con `{ cursor }` por el
 * `cometAsyncFetch` de la página (lleva sola los tokens). Cada audio trae `progressive_download_url`,
 * un mp4 (AAC) del CDN que se baja sin sesión.
 */

export interface SavedAudio {
  id: string;
  title: string;
  artist: string;
  cover: string | null;
  durationMs: number;
  /** mp4 (solo audio) descargable */
  url: string;
  /** dónde arranca lo más conocido del tema (Instagram lo marca) */
  highlightMs: number;
}

interface RawSound {
  audio_cluster_id?: string | null;
  audio_asset_id?: string | null;
  id?: string | null;
  title?: string | null;
  original_audio_title?: string | null;
  display_artist?: string | null;
  ig_artist?: { username?: string | null; profile_pic_url?: string | null } | null;
  cover_artwork_thumbnail_uri?: string | null;
  cover_artwork_uri?: string | null;
  progressive_download_url?: string | null;
  fast_start_progressive_download_url?: string | null;
  duration_in_ms?: number | null;
  highlight_start_times_in_ms?: number[] | null;
}

interface RawPlaylist {
  items?: { track?: RawSound | null; original_sound?: RawSound | null }[] | null;
  page_info?: { more_available?: boolean; next_max_id?: string | null } | null;
}

/** Los audios de una página de la respuesta (los que no se pueden bajar se saltean) y el cursor de la siguiente */
export function parseSavedAudios(json: unknown): { audios: SavedAudio[]; cursor: string | null } {
  const r = (json ?? {}) as RawPlaylist;
  const audios: SavedAudio[] = [];
  for (const it of r.items ?? []) {
    const s = it?.original_sound ?? it?.track;
    const url = s?.progressive_download_url ?? s?.fast_start_progressive_download_url;
    const id = s?.audio_cluster_id ?? s?.audio_asset_id ?? s?.id;
    if (!s || !url || !id) continue;
    audios.push({
      id: String(id),
      title: s.original_audio_title ?? s.title ?? '',
      artist: s.ig_artist?.username ?? s.display_artist ?? '',
      cover: s.cover_artwork_thumbnail_uri ?? s.cover_artwork_uri ?? s.ig_artist?.profile_pic_url ?? null,
      durationMs: s.duration_in_ms ?? 0,
      url,
      highlightMs: s.highlight_start_times_in_ms?.[0] ?? 0,
    });
  }
  return { audios, cursor: r.page_info?.more_available ? (r.page_info.next_max_id ?? null) : null };
}

/** El pedido que hace la web, corrido adentro de instagram.com */
export const savedAudioScript = (cursor: string | null) =>
  `var f = window.require('cometAsyncFetch'); return await f('/api/v1/music/playlist/bookmarked/', { data: { cursor: ${JSON.stringify(cursor)} }, method: 'POST' });`;

/** Una página de tus audios guardados (los más nuevos primero) */
export async function loadSavedAudios(ig: IgApi, cursor: string | null = null) {
  return parseSavedAudios(await ig.run(savedAudioScript(cursor), 20000));
}

/** Lo que dura la música de una story de foto (como en la app de Instagram) */
export const PHOTO_STORY_MS = 15000;
/** Tope de una story de video por la API */
export const MAX_STORY_MS = 60000;

/** Lo que dura la story: el video (hasta 60 s) o, con una foto, 15 s (menos si el audio es más corto) */
export function storyLength(kind: 'image' | 'video', videoMs: number, audioMs?: number): number {
  if (kind === 'video') return videoMs > 0 ? Math.min(Math.max(videoMs, 1000), MAX_STORY_MS) : MAX_STORY_MS;
  return audioMs && audioMs > 1000 ? Math.min(PHOTO_STORY_MS, audioMs) : PHOTO_STORY_MS;
}

/** El tramo del audio que suena: arranca en `startMs` (redondeado a 0,5 s), dura lo que la story y no se pasa del final del tema */
export function musicWindow(storyMs: number, audioMs: number, startMs: number): { startMs: number; durationMs: number } {
  const durationMs = audioMs > 0 ? Math.min(storyMs, audioMs) : storyMs;
  const max = Math.max(0, audioMs - durationMs);
  const start = Math.round(Math.min(Math.max(startMs, 0), max) / 500) * 500;
  return { startMs: Math.min(start, max), durationMs };
}

/** "1:05" */
export const mmss = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Los audios bajados duran esto en el caché: alcanza para armar la story (y reintentarla) */
export const MUSIC_KEEP_MS = 6 * 3600_000;

/** Si un archivo de música ya se puede borrar (sin fecha, no se toca) */
export const isStaleMusic = (modifiedAt: number | null, now = Date.now()) => modifiedAt != null && now - modifiedAt > MUSIC_KEEP_MS;

/** Borra los audios bajados hace más de 6 h (cada tema elegido quedaba para siempre en el caché) */
function pruneMusic(dir: Directory, now = Date.now()) {
  try {
    for (const f of dir.list()) if (f instanceof File && isStaleMusic(f.modificationTime, now)) f.delete();
  } catch {
    // no importa: el sistema también limpia el caché
  }
}

/** Baja el audio al caché para armar el video (se pisa si ya estaba) */
export async function downloadAudio(a: SavedAudio): Promise<string> {
  const dir = new Directory(Paths.cache, 'rem-music');
  if (!dir.exists) dir.create();
  const file = new File(dir, `${a.id}.mp4`);
  if (file.exists && file.size > 0) return file.uri;
  pruneMusic(dir);
  const out = await File.downloadFileAsync(a.url, file, { idempotent: true });
  return out.uri;
}
