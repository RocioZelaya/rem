import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

interface RemSyncNative {
  start(): void;
  stop(): void;
  isEnabled(): boolean;
  /** solo en los builds armados después de v3.17 */
  copyToContentUri?(from: string, to: string): Promise<void>;
}

// en jest, en la web o en un build sin el módulo no hay servicio: no hace nada
const native = Platform.OS === 'android' ? requireOptionalNativeModule<RemSyncNative>('RemSync') : null;

/** La tarea JS que corre el servicio cada minuto (igual que RemSync.TASK en Kotlin) */
export const REM_SYNC_TASK = 'RemIgSync';

/** Servicio en primer plano de SYN-03: aviso fijo silencioso y revisión de la bandeja de IG cada minuto */
export const RemSyncService = {
  start: () => native?.start(),
  stop: () => native?.stop(),
  isEnabled: () => native?.isEnabled() ?? false,
};

/**
 * Copia nativa por stream de un archivo de la app a un destino SAF (content://). false si este build no la tiene
 * (dev builds viejos): quien llama usa su respaldo.
 */
export async function copyToContentUri(from: string, to: string): Promise<boolean> {
  if (!native?.copyToContentUri) return false;
  await native.copyToContentUri(from, to);
  return true;
}
