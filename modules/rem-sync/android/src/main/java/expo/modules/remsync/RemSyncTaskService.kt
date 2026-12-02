package expo.modules.remsync

import android.content.Intent
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/** Corre la tarea JS `RemIgSync` (con rem a la vista también: la tarea misma decide no hacer nada) */
class RemSyncTaskService : HeadlessJsTaskService() {
  override fun getTaskConfig(intent: Intent?) = HeadlessJsTaskConfig(RemSync.TASK, Arguments.createMap(), 45_000L, true)
}
