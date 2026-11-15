package com.visor.frame.update

import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.visor.frame.MainActivity
import com.visor.frame.net.VisorApi
import com.visor.frame.net.VisorError
import java.io.File
import java.io.IOException
import java.util.concurrent.Executors

/**
 * Takes an update Visor sends on the stream through to Android: downloads the APK over the pinned
 * connection into the app's cache, checks it's exactly what Visor announced and the same app signed
 * with the same key, then installs it the one way Android allows ([Installer]). Each step shows on
 * the frame's card ([show], on the main thread) and goes to Visor for Settings, Frame. One update
 * at a time; another offer while one runs is ignored, and Visor can send it again.
 */
class Updater(context: Context, private val api: VisorApi, private val show: (UpdateStep?) -> Unit) {
  private val context = context.applicationContext
  private val main = Handler(Looper.getMainLooper())

  // Its own thread, so a download never holds up the frame's requests.
  private val io = Executors.newSingleThreadExecutor()

  /** The update under way, or null. Read and written on the main thread. */
  private var push: UpdatePush? = null

  @Volatile
  private var stopped = false

  fun offer(data: String) {
    val next = UpdatePush.parse(data)
    if (next == null) {
      Log.w(MainActivity.TAG, "Ignored an update Visor sent that doesn't fit the contract")
      return
    }
    if (push != null) return
    push = next
    current = this
    step(UpdateStep.Downloading(next.versionName))
    io.execute { fetch(next) }
  }

  private fun fetch(update: UpdatePush) {
    val folder = Installer.folder(context)
    folder.deleteRecursively()
    folder.mkdirs()
    val apk = File(folder, "frame.apk")
    report(update, "downloading")
    try {
      api.updateApk().use { body -> saveDownload(body.byteStream(), update, apk) { stopped } }
      val reason = refusal(update, Installer.archive(context, apk), Installer.running(context))
      if (reason != null) throw DownloadRefused(reason)
      report(update, "downloaded")
      install(update, apk)
    } catch (e: VisorError) {
      fail(update, if (e.status == null) "Visor didn't answer" else "Visor refused the download (${e.status})")
    } catch (e: IOException) {
      fail(update, e.message ?: "The download failed")
    } catch (e: RuntimeException) {
      // A session Android refused to make or write, or a file it couldn't read.
      fail(update, "Android couldn't take the file")
    } finally {
      if (apk.exists()) apk.delete()
    }
  }

  private fun install(update: UpdatePush, apk: File) {
    when (Installer.path(context)) {
      InstallPath.BLOCKED -> {
        apk.delete()
        main.post { finish(UpdateStep.Blocked(update.versionName)) }
        report(update, "blocked", "Unknown sources is off on the frame")
      }
      InstallPath.SILENT -> {
        main.post { step(UpdateStep.Installing(update.versionName)) }
        report(update, "installing")
        Installer.install(context, apk)
      }
      // The install screen shows once the session asks for it; then the card says to tap.
      InstallPath.TAP -> Installer.install(context, apk)
    }
  }

  /** Android's install screen is up, waiting for the owner's tap. */
  fun waiting() {
    val update = push ?: return
    main.post { step(UpdateStep.Waiting(update.versionName)) }
    if (!stopped) io.execute { report(update, "waiting") }
  }

  /**
   * Android didn't install it, or the owner cancelled it. Android's screen may leave the launcher
   * behind it, so the frame comes back to the front to say so.
   */
  fun failed(reason: String) {
    val update = push ?: return
    if (!stopped) io.execute { fail(update, reason) }
    try {
      context.startActivity(
        Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT),
      )
    } catch (e: RuntimeException) {
      Log.w(MainActivity.TAG, "Couldn't bring the frame back after the update")
    }
  }

  private fun fail(update: UpdatePush, reason: String) {
    Log.w(MainActivity.TAG, "Update to ${update.versionName} failed: $reason")
    main.post { finish(UpdateStep.Failed(update.versionName, reason)) }
    report(update, "failed", reason)
  }

  private fun report(update: UpdatePush, state: String, reason: String? = null) {
    try {
      api.reportUpdate(update.versionCode, state, reason)
    } catch (e: VisorError) {
      // Settings, Frame then shows the last step it heard; the frame still shows this one.
    }
  }

  private fun step(next: UpdateStep) = show(next)

  /** The update ended without installing: the card stays until it's closed, and another may come. */
  private fun finish(last: UpdateStep) {
    push = null
    show(last)
  }

  /** The frame's screen is going away: any download stops, and the receiver forgets it. */
  fun stop() {
    stopped = true
    io.shutdown()
    if (current === this) current = null
  }

  companion object {
    /** The updater the install's outcome goes to, while its frame is open. */
    @Volatile
    var current: Updater? = null
  }
}
