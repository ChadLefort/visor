package com.visor.frame

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import com.visor.frame.update.Installer

/**
 * Opens the frame after boot once it's paired, and again after Visor updated the app: Android ends
 * the app it replaces, and only this brings it back without a tap. The frame retries if Wi-Fi is
 * late, so this waits for nothing and starts no service. When the frame is also the Home app, both
 * start the same single-task activity and the second launch changes nothing. Either way, what an
 * update left in the cache (a download a power cut stopped halfway, say) is deleted.
 */
class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    val action = intent?.action
    if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED) return
    Installer.directory(context).deleteRecursively()
    if (!Prefs.paired(context)) return
    val why = if (action == Intent.ACTION_BOOT_COMPLETED) "Boot completed" else "App updated"
    try {
      context.startActivity(Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      Log.i(MainActivity.TAG, "$why: opening the frame")
    } catch (e: RuntimeException) {
      Log.w(MainActivity.TAG, "$why: couldn't open the frame")
    }
  }
}
