import { requireOptionalNativeModule, type EventSubscription } from 'expo-modules-core';
import { Platform } from 'react-native';

/** Lo que arma el video de una story (ver RemVideoModule.kt) */
export interface ComposeOptions {
  /** video de fondo (file://) */
  video?: string;
  /** o una foto fija */
  image?: string;
  /** largo del resultado: se recorta a 60 s */
  durationMs: number;
  /** sacarle el sonido al video */
  removeAudio: boolean;
  /** música en lugar del audio del video: desde `startMs`, durante `durationMs` */
  music?: { uri: string; startMs: number; durationMs: number };
  /** capa de textos (PNG transparente de 1080×1920) */
  overlayPng?: string;
}

export interface ComposeResult {
  uri: string;
  durationMs: number;
  size: number;
}

interface RemVideoNative {
  compose(opts: ComposeOptions): Promise<ComposeResult>;
  cancel(): Promise<void>;
  addListener(event: 'onProgress', cb: (e: { progress: number }) => void): EventSubscription;
}

// en iOS, jest, la web o un build sin el módulo no hay video: el editor sigue solo con fotos (LIM-15)
const native = Platform.OS === 'android' ? requireOptionalNativeModule<RemVideoNative>('RemVideo') : null;

/** true si este build puede armar videos de stories */
export const canComposeVideo = () => !!native;

/** Arma el mp4 de la story. `onProgress` va de 0 a 1 */
export async function composeStoryVideo(opts: ComposeOptions, onProgress?: (p: number) => void): Promise<ComposeResult> {
  if (!native) throw new Error('rem-video no está en este build');
  const sub = onProgress ? native.addListener('onProgress', (e) => onProgress(e.progress)) : null;
  try {
    return await native.compose(opts);
  } finally {
    sub?.remove();
  }
}

export const cancelCompose = () => native?.cancel();
