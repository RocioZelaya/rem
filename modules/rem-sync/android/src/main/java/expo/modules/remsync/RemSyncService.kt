package expo.modules.remsync

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

/** El servicio en primer plano: solo sostiene el aviso fijo y la cadena de alarmas */
class RemSyncService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // startForeground siempre primero: si no, Android cierra la app por no cumplir
    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0
    ServiceCompat.startForeground(this, NOTIFICATION_ID, notification(), type)
    if (!RemSync.isEnabled(this)) {
      stopSelf()
      return START_NOT_STICKY
    }
    // la primera revisión enseguida; después cada minuto
    RemSync.runTask(this)
    RemSync.scheduleTick(this)
    return START_STICKY
  }

  override fun onDestroy() {
    RemSync.cancelTick(this)
    super.onDestroy()
  }

  private fun notification(): Notification {
    val manager = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      // importancia baja: sin sonido ni vibración. Crearlo de nuevo actualiza nombre y descripción al idioma del sistema (GEN-02)
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL, getString(R.string.rem_sync_channel), NotificationManager.IMPORTANCE_LOW).apply {
          description = getString(R.string.rem_sync_channel_desc)
          setShowBadge(false)
        },
      )
    }
    val icon = resources.getIdentifier("notification_icon", "drawable", packageName).takeIf { it != 0 } ?: applicationInfo.icon
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    return NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(icon)
      .setContentTitle(getString(R.string.rem_sync_title))
      .setContentText(getString(R.string.rem_sync_text))
      .setContentIntent(open)
      .setOngoing(true)
      .setSilent(true)
      .setShowWhen(false)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .build()
  }

  companion object {
    const val CHANNEL = "rem-sync"
    const val NOTIFICATION_ID = 7301
  }
}
