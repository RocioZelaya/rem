import { Platform } from 'react-native';
import { notify } from '@/components/sheets/dialogs';
import { t } from '@/i18n';
import { resetIgNotified } from './ig';
import { getPrefs, setPrefs, type NotifyPrefs } from './prefs';
import { ensurePermission, rescheduleAll } from './scheduler';
import { syncService } from './service';

/** Prende un tipo de aviso: pide el permiso del sistema si hace falta. Devuelve si quedó prendido */
export async function enableNotify(key: keyof NotifyPrefs): Promise<boolean> {
  if (!(await ensurePermission(true))) {
    notify(t('notify.enable.noPermissionTitle'), Platform.OS === 'ios' ? t('notify.enable.noPermissionIos') : t('notify.enable.noPermissionAndroid'));

    return false;
  }
  if (getPrefs()[key].on) return true;
  if (key === 'ig') resetIgNotified();
  setPrefs(key, { on: true } as Partial<NotifyPrefs[typeof key]>);
  if (key === 'ig') syncService();
  rescheduleAll();
  return true;
}

export function disableNotify(key: keyof NotifyPrefs) {
  setPrefs(key, { on: false } as Partial<NotifyPrefs[typeof key]>);
  if (key === 'ig') syncService();
  // enseguida (no esperar a la reprogramación demorada): si cerrás rem ya, no quedan avisos viejos
  rescheduleAll();
}
