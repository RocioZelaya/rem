package expo.modules.remsync

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Cada minuto: corre la revisión y pide la próxima */
class RemSyncTickReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (!RemSync.isEnabled(context)) return
    RemSync.runTask(context)
    RemSync.scheduleTick(context)
  }
}

/** Al reiniciar el teléfono o actualizar rem: vuelve a arrancar si estaba prendido */
class RemSyncBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) RemSync.launch(context)
  }
}
