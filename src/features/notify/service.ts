import { AppRegistry, AppState } from 'react-native';
import { initDb } from '@/db';
import { REM_SYNC_TASK, RemSyncService } from '../../../modules/rem-sync';
import { getIgWeb } from '../brainrot/ig/session';
import { getPrefs } from './prefs';
import { checkIg } from './task';

/**
 * Servicio en primer plano (SYN-03): con los avisos de IG prendidos, Android corre esta tarea cada minuto
 * aunque rem esté cerrada (deja un aviso fijo silencioso). Se registra al cargar el bundle (index.ts).
 */
AppRegistry.registerHeadlessTask(REM_SYNC_TASK, () => async () => {
  // con rem a la vista ya revisa useNotifications
  if (AppState.currentState === 'active') return;
  await initDb();
  // sin sesión de Instagram no hay nada que revisar: no despierta al teléfono cada minuto
  if (!getPrefs().ig.on || !getIgWeb()) {
    RemSyncService.stop();
    return;
  }
  await checkIg('servicio');
});

/** Prende o apaga el servicio según el interruptor de NTF-04 y si hay sesión de Instagram (se llama también al entrar y salir) */
export function syncService() {
  if (getPrefs().ig.on && getIgWeb()) RemSyncService.start();
  else if (RemSyncService.isEnabled()) RemSyncService.stop();
}
