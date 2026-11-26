package com.visor.frame.update

import com.visor.frame.Pin
import com.visor.frame.data.BadSection
import com.visor.frame.data.JsonFields
import com.visor.frame.generated.FrameWire
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.security.MessageDigest

/** The only package the frame installs: itself. */
const val FRAME_PACKAGE = FrameWire.APP_PACKAGE

/** Visor's update event, `FRAME_UPDATE_EVENT`, never a section. */
const val UPDATE_EVENT = FrameWire.UPDATE_EVENT

/** Like Visor's `FRAME_APK_MAX_BYTES`: no frame app comes near it. */
const val APK_MAX_BYTES = FrameWire.APK_MAX_BYTES

private val SHA256 = Regex("^[0-9a-f]{64}$")

/**
 * What Visor's update event says the APK is, `FrameUpdatePushSchema`: the file the frame downloads
 * must be exactly this size and hash, and this version. [reinstall] allows the version it runs.
 */
data class UpdatePush(
  val versionCode: Int,
  val versionName: String,
  val size: Long,
  val sha256: String,
  val reinstall: Boolean,
) {
  companion object {
    /** The event's data, or null for anything that doesn't fit the contract. */
    fun parse(data: String): UpdatePush? = try {
      val j = JsonFields.parse(data)
      val code = j.number("versionCode")
      val size = j.number("size")
      val sha256 = j.string("sha256")
      val name = j.string("versionName")
      if (code < 1 || code > 2_100_000_000 || code % 1.0 != 0.0) null
      else if (size < 1 || size > APK_MAX_BYTES || size % 1.0 != 0.0) null
      else if (!SHA256.matches(sha256) || name.isEmpty() || name.length > 40) null
      else UpdatePush(code.toInt(), name, size.toLong(), sha256, j.booleanOrNull("reinstall") ?: false)
    } catch (e: BadSection) {
      null
    }
  }
}

/** An app as Android reads it: its package, version code and the SHA-256 of each signing certificate. */
data class AppFacts(val packageName: String, val versionCode: Int, val signers: Set<String>) {
  companion object {
    fun of(packageName: String, versionCode: Int, certificates: List<ByteArray>) =
      AppFacts(packageName, versionCode, certificates.map(Pin::fingerprint).toSet())
  }
}

/**
 * Why the downloaded APK mustn't go to Android, or null when it may: it has to be this app, signed
 * by exactly the certificates the running app is, and the version Visor announced, newer than the
 * running one unless it's a reinstall of the same. Android checks the signature again itself; this
 * makes sure nothing else is ever handed over, and says why in words the owner can act on.
 */
fun refusal(push: UpdatePush, archive: AppFacts?, running: AppFacts): String? = when {
  archive == null -> "Android couldn't read the downloaded file as an app"
  archive.packageName != FRAME_PACKAGE || running.packageName != FRAME_PACKAGE ->
    "The file is ${archive.packageName}, not the frame's app"
  archive.signers.isEmpty() || archive.signers != running.signers ->
    "The file isn't signed with the same key as the app on the frame"
  archive.versionCode != push.versionCode -> "The file isn't the version Visor announced"
  archive.versionCode < running.versionCode -> "The file is older than the app on the frame"
  archive.versionCode == running.versionCode && !push.reinstall -> "The frame already runs this version"
  else -> null
}

/** A download that doesn't match what Visor announced. Its partial file is gone. */
class DownloadRefused(message: String) : IOException(message)

/**
 * Streams the APK from [source] to [target], through a `.part` file beside it that's renamed only
 * once the whole file is the announced size and hash, and synced to disk. A cut connection, a power
 * cut or a mismatch never leaves a file at [target]; the `.part` left by a power cut is deleted the
 * next time. [cancelled] is checked between reads, so a frame that stops can stop the download.
 */
fun saveDownload(source: InputStream, push: UpdatePush, target: File, cancelled: () -> Boolean = { false }) {
  val part = File(target.parentFile, "${target.name}.part")
  part.delete()
  target.delete()
  val digest = MessageDigest.getInstance("SHA-256")
  var size = 0L
  try {
    java.io.FileOutputStream(part).use { out ->
      val buffer = ByteArray(64 * 1024)
      while (true) {
        if (cancelled()) throw DownloadRefused("The download stopped")
        val read = source.read(buffer)
        if (read < 0) break
        size += read
        if (size > push.size) throw DownloadRefused("The file is larger than Visor announced")
        digest.update(buffer, 0, read)
        out.write(buffer, 0, read)
      }
      out.fd.sync()
    }
    if (size != push.size) throw DownloadRefused("The download was cut short")
    if (Pin.hex(digest.digest()) != push.sha256) throw DownloadRefused("The file isn't the one Visor announced")
    if (!part.renameTo(target)) throw IOException("Couldn't keep the downloaded file")
  } catch (e: IOException) {
    part.delete()
    throw e
  }
}

/** Where an update stands on the frame, for its card. */
sealed class UpdateStep(val versionName: String) {
  class Downloading(versionName: String) : UpdateStep(versionName)
  class Waiting(versionName: String) : UpdateStep(versionName)
  class Installing(versionName: String) : UpdateStep(versionName)
  class Blocked(versionName: String) : UpdateStep(versionName)
  class Failed(versionName: String, val reason: String) : UpdateStep(versionName)

  /** The card's title and what it says, in plain words. */
  val title: String
    get() = when (this) {
      is Failed -> "The update didn't install"
      is Blocked -> "Turn on Unknown sources to update"
      else -> "Updating the frame to $versionName"
    }

  val body: String
    get() = when (this) {
      is Downloading -> "Visor sent a new version of the frame's app. It's downloading now."
      is Waiting -> "Android asks before it installs an update. Tap Install on the next screen. The frame closes for a moment and comes back by itself."
      is Installing -> "Installing it now. The frame closes for a moment and comes back by itself."
      is Blocked -> "Android only installs apps from outside its store when Unknown sources is on. Open Android settings, then Security, and turn on Unknown sources. Then send the update again from Visor's Settings, Frame."
      is Failed -> "$reason. The frame keeps the version it has. Visor's Settings, Frame says so too."
    }

  /** Visor's name for it, `FrameUpdateReportSchema`'s state. */
  val state: String
    get() = when (this) {
      is Downloading -> "downloading"
      is Waiting -> "waiting"
      is Installing -> "installing"
      is Blocked -> "blocked"
      is Failed -> "failed"
    }
}
