/**
 * En iOS la extensión para compartir (KIN-04) deja una ruta suelta ("/private/var/…"): expo-file-system necesita
 * "file://". Cada tramo va codificado entero (`encodeURI` dejaba el `#` y expo-file-system cortaba ahí la ruta).
 * En Android queda como siempre.
 */
export const fileUri = (path: string, os: string) =>
  os === 'ios' && path.startsWith('/') ? `file://${path.split('/').map(encodeURIComponent).join('/')}` : path;
