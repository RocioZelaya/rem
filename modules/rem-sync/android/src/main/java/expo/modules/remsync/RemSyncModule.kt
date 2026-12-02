package expo.modules.remsync

import android.net.Uri
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileInputStream

/** Prende y apaga el servicio de SYN-03 desde JS; y copia archivos grandes a una carpeta del selector (KIN-04) */
class RemSyncModule : Module() {
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("RemSync")

    Function("start") { RemSync.start(context) }
    Function("stop") { RemSync.stop(context) }
    Function("isEnabled") { RemSync.isEnabled(context) }

    // Copia un archivo de la app (file://) a un destino content:// (SAF) por stream:
    // un PDF o cómic de cientos de MB no pasa entero por JS (antes se leía a base64 y se quedaba sin memoria)
    AsyncFunction("copyToContentUri") { from: String, to: String ->
      val src = Uri.parse(from)
      val input = if (src.scheme == "file") FileInputStream(File(src.path!!)) else context.contentResolver.openInputStream(src)
      input?.use { i ->
        val out = context.contentResolver.openOutputStream(Uri.parse(to), "w") ?: throw IllegalStateException("no se pudo abrir el destino")
        out.use { o -> i.copyTo(o, 256 * 1024) }
      } ?: throw IllegalStateException("no se pudo abrir el archivo")
    }
  }
}
