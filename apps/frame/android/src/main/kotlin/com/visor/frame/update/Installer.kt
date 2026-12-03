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

enum class InstallPath {
  SILENT,
  TAP,
  BLOCKED,
}

/**
 * Installs APKs via `PackageInstaller` sessions (Android 5.0+). Device-owner sessions install
 * silently; otherwise committing yields `STATUS_PENDING_USER_ACTION` and Android's install prompt
 * (which enforces Unknown sources). The APK is deleted after streaming into the session so it never
 * sits where another app could tamper with it.
 */
object Installer {
  fun path(context: Context): InstallPath = when {
    deviceOwner(context) -> InstallPath.SILENT
    unknownSources(context) -> InstallPath.TAP
    else -> InstallPath.BLOCKED
  }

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

  @Suppress("DEPRECATION")
  fun running(context: Context): AppFacts =
    facts(context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_SIGNATURES))
      ?: AppFacts(context.packageName, 0, emptySet())

  @Suppress("DEPRECATION")
  fun archive(context: Context, apk: File): AppFacts? =
    facts(context.packageManager.getPackageArchiveInfo(apk.path, PackageManager.GET_SIGNATURES))

  /** Abandons leftover sessions (e.g. after a power cut) before committing [apk] to [InstallReceiver]. */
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

  fun directory(context: Context) = File(context.cacheDir, "update")
}

/** On success Android kills this process to replace the app; failures notify [Updater.current]. */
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

    fun sender(context: Context) = PendingIntent.getBroadcast(
      context,
      0,
      Intent(context, InstallReceiver::class.java),
      // Android fills in the outcome, so from Android 12 the intent has to say it may.
      PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) FLAG_MUTABLE else 0),
    ).intentSender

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
