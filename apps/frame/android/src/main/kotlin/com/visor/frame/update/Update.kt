package com.visor.frame.update

import com.visor.frame.Pin
import com.visor.frame.data.BadSection
import com.visor.frame.data.JsonFields
import com.visor.frame.generated.FrameWire
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.security.MessageDigest

const val FRAME_PACKAGE = FrameWire.APP_PACKAGE
const val UPDATE_EVENT = FrameWire.UPDATE_EVENT
const val APK_MAX_BYTES = FrameWire.APK_MAX_BYTES

private val SHA256 = Regex("^[0-9a-f]{64}$")

/** Matches `FrameUpdatePushSchema`. [reinstall] permits installing the currently running `versionCode`. */
data class UpdatePush(
  val versionCode: Int,
  val versionName: String,
  val size: Long,
  val sha256: String,
  val reinstall: Boolean,
) {
  companion object {
    fun parse(data: String): UpdatePush? = try {
      val j = JsonFields.parse(data)
      val code = j.number("versionCode")
      val size = j.number("size")
      val sha256 = j.string("sha256")
      val name = j.string("versionName")
      if (code < 1 || code > FrameWire.VERSION_CODE_MAX || code % 1.0 != 0.0) null
      else if (size < 1 || size > APK_MAX_BYTES || size % 1.0 != 0.0) null
      else if (!SHA256.matches(sha256) || name.isEmpty() || name.length > FrameWire.VERSION_NAME_MAX) null
      else UpdatePush(code.toInt(), name, size.toLong(), sha256, j.booleanOrNull("reinstall") ?: false)
    } catch (e: BadSection) {
      null
    }
  }
}

data class AppFacts(val packageName: String, val versionCode: Int, val signers: Set<String>) {
  companion object {
    fun of(packageName: String, versionCode: Int, certificates: List<ByteArray>) =
      AppFacts(packageName, versionCode, certificates.map(Pin::fingerprint).toSet())
  }
}

/**
 * Pre-validates the APK before handing it to Android so the owner gets an actionable message;
 * Android re-verifies signatures on install.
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

class DownloadRefused(message: String) : IOException(message)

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
    if (digest.digest().toHexString() != push.sha256) throw DownloadRefused("The file isn't the one Visor announced")
    if (!part.renameTo(target)) throw IOException("Couldn't keep the downloaded file")
  } catch (e: IOException) {
    part.delete()
    throw e
  }
}

sealed class UpdateStep(val versionName: String) {
  class Downloading(versionName: String) : UpdateStep(versionName)
  class Waiting(versionName: String) : UpdateStep(versionName)
  class Installing(versionName: String) : UpdateStep(versionName)
  class Blocked(versionName: String) : UpdateStep(versionName)
  class Failed(versionName: String, val reason: String) : UpdateStep(versionName)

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

  val state: String
    get() = when (this) {
      is Downloading -> FrameWire.UPDATE_STATE_DOWNLOADING
      is Waiting -> FrameWire.UPDATE_STATE_WAITING
      is Installing -> FrameWire.UPDATE_STATE_INSTALLING
      is Blocked -> FrameWire.UPDATE_STATE_BLOCKED
      is Failed -> FrameWire.UPDATE_STATE_FAILED
    }
}
