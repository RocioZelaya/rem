import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { onDbWrite } from '@/db';
import { STARTUP_DELAY_MS } from '@/lib/startup';
import { routeFor } from './plan';
import { rescheduleAll } from './scheduler';
import { syncService } from './service';
import { checkIg, registerSync } from './task';
import { safePush } from '@/lib/nav';

// con rem abierta los avisos igual se muestran (sin sonido)
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

/** Espera después de una escritura en la base antes de recalcular los avisos (las escrituras vienen en ráfagas) */
const DEBOUNCE_MS = 3000;
/** Cada cuánto se revisan los mensajes de IG con rem abierta, en cualquier pantalla (NTF-04) */
const IG_POLL_MS = 60_000;

const openFrom = (r: Notifications.NotificationResponse | null) => {
  const url = (r?.notification.request.content.data as { url?: string } | undefined)?.url;
  if (url) safePush(routeFor(url) as never);
};

/**
 * Avisos y sincronización en segundo plano: reprograma los avisos al abrir rem, al volver a ella y
 * después de cada cambio en la base; revisa los mensajes de IG al abrir, al volver y cada minuto;
 * tocar un aviso abre su pantalla.
 */
export function useNotifications() {
  useEffect(() => {
    // lo pesado, después de la primera pintura (GEN-06); abrir desde un aviso no espera
    const start = setTimeout(() => {
      registerSync();
      syncService();
      rescheduleAll();
      checkIg('al abrir rem'); // i18n-ok: diagnóstico interno (sync_errors)
    }, STARTUP_DELAY_MS);
    const poll = setInterval(() => AppState.currentState === 'active' && checkIg('rem abierta'), IG_POLL_MS);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = onDbWrite(() => {
      clearTimeout(timer);
      timer = setTimeout(rescheduleAll, DEBOUNCE_MS);
    });
    const app = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      rescheduleAll();
      checkIg('al volver a rem'); // i18n-ok: diagnóstico interno (sync_errors)
    });
    // si rem se abrió tocando un aviso
    Notifications.getLastNotificationResponseAsync().then((r) => {
      if (r) {
        openFrom(r);
        Notifications.clearLastNotificationResponseAsync?.();
      }
    });
    const tap = Notifications.addNotificationResponseReceivedListener(openFrom);
    return () => {
      clearTimeout(start);
      clearTimeout(timer);
      clearInterval(poll);
      unsubscribe();
      app.remove();
      tap.remove();
    };
  }, []);
}
