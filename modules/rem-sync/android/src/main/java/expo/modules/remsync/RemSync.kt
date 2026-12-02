package expo.modules.remsync

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import android.util.Log
import androidx.core.content.ContextCompat

/**
 * Servicio en primer plano (SYN-03): con el aviso fijo, una alarma despierta a rem cada minuto y
 * corre la tarea JS `RemIgSync` (la misma revisión de la bandeja de Instagram que con rem abierta).
 * Queda anotado si está prendido para volver a arrancar al reiniciar el teléfono.
 */
object RemSync {
  const val TAG = "RemSync"
  const val TASK = "RemIgSync"
  const val INTERVAL_MS = 60_000L
  private const val PREFS = "rem_sync"
  private const val ENABLED = "enabled"

  fun isEnabled(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(ENABLED, false)

  private fun setEnabled(ctx: Context, on: Boolean) =
    ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(ENABLED, on).apply()

  fun start(ctx: Context) {
    setEnabled(ctx, true)
    launch(ctx)
  }

  fun stop(ctx: Context) {
    setEnabled(ctx, false)
    cancelTick(ctx)
    ctx.stopService(Intent(ctx, RemSyncService::class.java))
  }

  /** Arranca el servicio si está prendido (al abrir rem, al reiniciar, al actualizar la app) */
  fun launch(ctx: Context) {
    if (!isEnabled(ctx)) return
    try {
      ContextCompat.startForegroundService(ctx, Intent(ctx, RemSyncService::class.java))
    } catch (e: Exception) {
      Log.w(TAG, "No se pudo arrancar el servicio", e)
    }
  }

  private fun tickIntent(ctx: Context) =
    PendingIntent.getBroadcast(
      ctx, 0, Intent(ctx, RemSyncTickReceiver::class.java),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

  /** La próxima revisión: una alarma que despierta al teléfono (un temporizador común se duerme con la pantalla apagada) */
  fun scheduleTick(ctx: Context, delay: Long = INTERVAL_MS) {
    val alarms = ctx.getSystemService(AlarmManager::class.java) ?: return
    val at = SystemClock.elapsedRealtime() + delay
    val exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()
    if (exact) alarms.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, tickIntent(ctx))
    else alarms.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, tickIntent(ctx))
  }

  fun cancelTick(ctx: Context) {
    ctx.getSystemService(AlarmManager::class.java)?.cancel(tickIntent(ctx))
  }

  /** Corre la tarea JS (si rem estaba cerrada, levanta React sin pantalla) */
  fun runTask(ctx: Context) {
    try {
      ctx.startService(Intent(ctx, RemSyncTaskService::class.java))
    } catch (e: Exception) {
      Log.w(TAG, "No se pudo correr la revisión", e)
    }
  }
}
