import { getShareExtensionKey } from 'expo-share-intent';

/**
 * Un archivo compartido con rem llega como un link interno: se manda a lecturas,
 * donde ShareProvider lo suma a la bandeja del Kindle.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    if (path.includes(`dataUrl=${getShareExtensionKey()}`)) return '/kindle';
    return path;
  } catch {
    return '/';
  }
}
