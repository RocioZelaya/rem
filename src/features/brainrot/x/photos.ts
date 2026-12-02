import { create } from 'zustand';
import { xPauseHeld } from '../useXBudget';
import { safePush } from '@/lib/nav';

/** Fotos del tweet que se está mirando a pantalla completa */
export const useXPhotos = create<{ urls: string[] }>(() => ({ urls: [] }));

/** La misma foto de pbs.twimg.com en otro tamaño (las del feed vienen en "medium" o sin tamaño) */
export const photoSize = (url: string, size: 'small' | 'medium' | 'large') =>
  /name=\w+/.test(url) ? url.replace(/name=\w+/, `name=${size}`) : `${url}${url.includes('?') ? '&' : '?'}name=${size}`;
const largePhoto = (url: string) => photoSize(url, 'large');

export function openPhotos(urls: string[], index: number) {
  useXPhotos.setState({ urls: urls.map(largePhoto) });
  // desde un hilo, un perfil o guardados (que no cuentan) la foto tampoco cuenta: el reloj sigue parado
  safePush({ pathname: '/x-photo', params: { start: String(index), pause: xPauseHeld() ? '1' : '' } });
}
