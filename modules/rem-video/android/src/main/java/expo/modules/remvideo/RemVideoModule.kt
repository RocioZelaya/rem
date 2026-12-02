package expo.modules.remvideo

import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.Effect
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.BitmapOverlay
import androidx.media3.effect.OverlayEffect
import androidx.media3.effect.Presentation
import androidx.media3.effect.TextureOverlay
import androidx.media3.transformer.Composition
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import com.google.common.collect.ImmutableList
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File

class MusicOptions : Record {
  @Field var uri: String = ""
  @Field var startMs: Double = 0.0
  @Field var durationMs: Double = 0.0
}

class ComposeOptions : Record {
  @Field var video: String? = null
  @Field var image: String? = null
  @Field var durationMs: Double = 15000.0
  @Field var removeAudio: Boolean = false
  @Field var music: MusicOptions? = null
  @Field var overlayPng: String? = null
}

/** Tope de las stories de video que acepta la API de Instagram */
private const val MAX_MS = 60_000L
private const val W = 1080
private const val H = 1920

/**
 * Arma el mp4 de una story (H.264/AAC, 1080×1920, hasta 60 s) con Media3 Transformer:
 * video (o foto fija) recortado a 9:16 como se ve en el editor, la capa de textos (PNG transparente) encima,
 * sin el sonido original si se pidió, y la música elegida en lugar del audio del video (IG-08, IG-21).
 */
@OptIn(UnstableApi::class)
class RemVideoModule : Module() {
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val main = Handler(Looper.getMainLooper())
  private var running: Transformer? = null
  /** La promesa y el mp4 del armado en curso: `Transformer.cancel()` no llama a onCompleted ni a onError */
  private var pending: Pair<Promise, File>? = null

  /** Corta el armado en curso (si hay) y rechaza su promesa, para que no quede colgada */
  private fun abort(reason: String) {
    running?.cancel()
    running = null
    pending?.let { (promise, out) ->
      out.delete()
      promise.reject("ERR_REM_VIDEO_CANCELLED", reason, null)
    }
    pending = null
  }

  override fun definition() = ModuleDefinition {
    Name("RemVideo")
    Events("onProgress")

    AsyncFunction("compose") { opts: ComposeOptions, promise: Promise ->
      // Transformer se maneja desde un hilo con Looper: el principal
      main.post {
        try {
          start(opts, promise)
        } catch (e: Exception) {
          running = null
          promise.reject("ERR_REM_VIDEO", e.message ?: e.toString(), e)
        }
      }
    }

    AsyncFunction("cancel") {
      main.post { abort("cancelado") }
    }
  }

  private fun parse(u: String): Uri = if (u.startsWith("/")) Uri.fromFile(File(u)) else Uri.parse(u)

  private fun start(opts: ComposeOptions, promise: Promise) {
    // uno viejo que quedó corriendo (se salió del editor sin cancelar): gana el nuevo
    if (running != null) abort("se empezó otro video")
    val total = opts.durationMs.toLong().coerceIn(1000L, MAX_MS)
    val music = opts.music?.takeIf { it.uri.isNotEmpty() }

    // 9:16 recortado al centro (como el editor, contentFit cover) y los textos encima
    val effects = mutableListOf<Effect>(Presentation.createForWidthAndHeight(W, H, Presentation.LAYOUT_SCALE_TO_FIT_WITH_CROP))
    opts.overlayPng?.let { png ->
      val path = parse(png).path ?: throw IllegalArgumentException("capa de textos inválida")
      val bmp = BitmapFactory.decodeFile(path) ?: throw IllegalArgumentException("no se pudo leer la capa de textos")
      effects.add(OverlayEffect(ImmutableList.of<TextureOverlay>(BitmapOverlay.createStaticBitmapOverlay(bmp))))
    }

    val video = opts.video
    val image = opts.image
    val visual: EditedMediaItem = when {
      video != null -> {
        val item = MediaItem.Builder()
          .setUri(parse(video))
          .setClippingConfiguration(MediaItem.ClippingConfiguration.Builder().setEndPositionMs(total).build())
          .build()
        EditedMediaItem.Builder(item)
          .setRemoveAudio(opts.removeAudio || music != null)
          .setEffects(Effects(listOf(), effects))
          .build()
      }
      image != null -> {
        val uri = parse(image)
        val p = uri.toString().lowercase()
        val mime = when {
          p.endsWith(".png") -> MimeTypes.IMAGE_PNG
          p.endsWith(".webp") -> MimeTypes.IMAGE_WEBP
          p.endsWith(".heic") || p.endsWith(".heif") -> MimeTypes.IMAGE_HEIF
          else -> MimeTypes.IMAGE_JPEG
        }
        val item = MediaItem.Builder().setUri(uri).setMimeType(mime).setImageDurationMs(total).build()
        EditedMediaItem.Builder(item).setFrameRate(30).setEffects(Effects(listOf(), effects)).build()
      }
      else -> throw IllegalArgumentException("falta el video o la foto")
    }

    val sequences = mutableListOf(EditedMediaItemSequence.Builder(visual).build())
    if (music != null) {
      val from = music.startMs.toLong().coerceAtLeast(0L)
      val len = music.durationMs.toLong().coerceIn(1000L, total)
      val item = MediaItem.Builder()
        .setUri(parse(music.uri))
        .setClippingConfiguration(MediaItem.ClippingConfiguration.Builder().setStartPositionMs(from).setEndPositionMs(from + len).build())
        .build()
      sequences.add(EditedMediaItemSequence.Builder(EditedMediaItem.Builder(item).setRemoveVideo(true).build()).build())
    }
    val composition = Composition.Builder(sequences)
      // sin sonido igual va una pista de audio (silencio): la API de Instagram la espera
      .experimentalSetForceAudioTrack(true)
      .build()

    val dir = File(context.cacheDir, "rem-video").apply { mkdirs() }
    // los de otras veces (más de 6 h) se borran
    dir.listFiles()?.filter { System.currentTimeMillis() - it.lastModified() > 6 * 3600_000L }?.forEach { it.delete() }
    val out = File(dir, "story-${System.currentTimeMillis()}.mp4")

    val holder = ProgressHolder()
    val tick = object : Runnable {
      override fun run() {
        val t = running ?: return
        if (t.getProgress(holder) == Transformer.PROGRESS_STATE_AVAILABLE) sendEvent("onProgress", mapOf("progress" to holder.progress / 100.0))
        main.postDelayed(this, 400)
      }
    }

    val transformer = Transformer.Builder(context)
      .setVideoMimeType(MimeTypes.VIDEO_H264)
      .setAudioMimeType(MimeTypes.AUDIO_AAC)
      // ojo: Media3 codifica 1920×1080 con la marca "girar 90°" en el mp4 (se ve vertical en todos lados)
      .addListener(object : Transformer.Listener {
        override fun onCompleted(composition: Composition, exportResult: ExportResult) {
          running = null
          pending = null
          main.removeCallbacks(tick)
          promise.resolve(mapOf("uri" to Uri.fromFile(out).toString(), "durationMs" to exportResult.durationMs.toDouble(), "size" to out.length().toDouble()))
        }

        override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
          running = null
          pending = null
          main.removeCallbacks(tick)
          out.delete()
          promise.reject("ERR_REM_VIDEO", "${exportException.errorCodeName}: ${exportException.message ?: ""}", exportException)
        }
      })
      .build()
    running = transformer
    pending = promise to out
    transformer.start(composition, out.absolutePath)
    main.postDelayed(tick, 400)
  }
}
