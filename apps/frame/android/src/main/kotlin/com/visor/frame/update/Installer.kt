package com.visor.frame.update

import android.app.PendingIntent
import android.app.admin.DevicePolicyManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import android.util.Log
import com.visor.frame.MainActivity
import java.io.File
import java.io.FileInputStream

/** How Android will take an update on this frame. */
enum class InstallPath {
  /** The app is the device owner: a session installs with no prompt. */
  SILENT,

  /** Android's own install screen, one tap. */
  TAP,

  /** Unknown sources is off, so Android would only say it's blocked. */
  BLOCKED,
}

/**
 * Android's side of an update, through `PackageInstaller` sessions, which every version from 5.0
 * has. On Android 6 a session from an app that isn't the device owner (or a system app) needs the
 * owner's tap: committing it answers `STATUS_PENDING_USER_ACTION` with Android's install screen,
 * which checks Unknown sources first, as the `ACTION_INSTALL_PACKAGE` intent does. A device owner's
 * session installs at once. The APK goes into the session and the frame's copy is deleted, so the
 * file never sits anywhere another app could read or swap it.
 */
object Installer {
  fun path(context: Context): InstallPath = when {
    deviceOwner(context) -> InstallPath.SILENT
    unknownSources(context) -> InstallPath.TAP
    else -> InstallPath.BLOCKED
  }

  /** Whether `dpm set-device-owner` made this app the device owner. Never required. */
  fun deviceOwner(context: Context): Boolean {
    val policy = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager ?: return false
    return policy.isDeviceOwnerApp(context.packageName)
  }

  // Android 8 asks per app instead of the one Unknown sources switch Android 6 has.
  @Suppress("DEPRECATION")
  private fun unknownSources(context: Context): Boolean =
    if (Build.VERSION.SDK_INT >= 26) context.packageManager.canRequestPackageInstalls()
    else Settings.Secure.getInt(context.contentResolver, Settings.Secure.INSTALL_NON_MARKET_APPS, 0) == 1

  @Suppress("DEPRECATION")
  private fun facts(info: PackageInfo?): AppFacts? {
    info ?: return null
    return AppFacts.of(info.packageName, info.versionCode, info.signatures?.map { it.toByteArray() } ?: emptyList())
  }

  /** The app that's running, as Android has it installed. */
  @Suppress("DEPRECATION")
  fun running(context: Context): AppFacts =
    facts(context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_SIGNATURES))
      ?: AppFacts(context.packageName, 0, emptySet())

  /** A downloaded APK as Android reads it, its certificates checked against its contents, or null. */
  @Suppress("DEPRECATION")
  fun archive(context: Context, apk: File): AppFacts? =
    facts(context.packageManager.getPackageArchiveInfo(apk.path, PackageManager.GET_SIGNATURES))

  /**
   * Hands [apk] to Android in a new session and commits it; [InstallReceiver] hears the outcome.
   * Any session this app left before, as after a power cut, is abandoned first.
   */
  fun install(context: Context, apk: File) {
    val installer = context.packageManager.packageInstaller
    for (old in installer.mySessions) {
      try {
        installer.abandonSession(old.sessionId)
      } catch (e: SecurityException) {
        // Already gone.
      }
    }
    val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
      setAppPackageName(FRAME_PACKAGE)
      setSize(apk.length())
    }
    val id = installer.createSession(params)
    try {
      installer.openSession(id).use { session ->
        FileInputStream(apk).use { input ->
          session.openWrite("frame.apk", 0, apk.length()).use { out ->
            input.copyTo(out, 64 * 1024)
            session.fsync(out)
          }
        }
        apk.delete()
        session.commit(InstallReceiver.sender(context))
      }
    } catch (e: Exception) {
      installer.abandonSession(id)
      throw e
    }
  }

  /** The folder a download lands in, emptied before each one, after an install and at boot. */
  fun folder(context: Context) = File(context.cacheDir, "update")
}

/**
 * Hears how a session went. Android's install screen, when it needs the owner's tap, comes here
 * first and is opened over the frame. On success Android ends this process to replace the app, so
 * that's seen when the new one starts; a failure goes to the [Updater] still waiting for it.
 */
class InstallReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
    when (status) {
      PackageInstaller.STATUS_PENDING_USER_ACTION -> confirm(context, intent)
      PackageInstaller.STATUS_SUCCESS -> Log.i(MainActivity.TAG, "Update installed")
      else -> {
        val reason = failure(status, intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE))
        Log.w(MainActivity.TAG, "Update not installed: $reason")
        Updater.current?.failed(reason)
      }
    }
  }

  @Suppress("DEPRECATION")
  private fun confirm(context: Context, intent: Intent) {
    val screen = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
    try {
      context.startActivity(screen?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) ?: throw IllegalStateException())
      Updater.current?.waiting()
    } catch (e: RuntimeException) {
      Updater.current?.failed("Android didn't show its install screen")
    }
  }

  companion object {
    private const val FLAG_MUTABLE = 1 shl 25

    /** Where Android sends a session's outcome: this receiver, by its class, never exported. */
    fun sender(context: Context) = PendingIntent.getBroadcast(
      context,
      0,
      Intent(context, InstallReceiver::class.java),
      // Android fills in the outcome, so from Android 12 the intent has to say it may.
      PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) FLAG_MUTABLE else 0),
    ).intentSender

    /** What a failed session says, in the owner's words. */
    fun failure(status: Int, message: String?): String = when (status) {
      PackageInstaller.STATUS_FAILURE_ABORTED -> "Cancelled on the frame"
      PackageInstaller.STATUS_FAILURE_BLOCKED -> "Android blocked it"
      PackageInstaller.STATUS_FAILURE_CONFLICT -> "It conflicts with the app on the frame"
      PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> "Android says it isn't compatible with this frame"
      PackageInstaller.STATUS_FAILURE_INVALID -> "Android says the file isn't a valid app"
      PackageInstaller.STATUS_FAILURE_STORAGE -> "The frame is out of storage"
      else -> "Android didn't install it"
    } + (message?.take(120)?.let { " ($it)" } ?: "")
  }
}
