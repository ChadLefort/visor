package com.visor.frame

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

/**
 * Opens the frame after boot once it's paired. The frame retries if Wi-Fi is late, so this waits
 * for nothing and starts no service. When the frame is also the Home app, both start the same
 * single-task activity and the second launch changes nothing.
 */
class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    if (intent?.action != Intent.ACTION_BOOT_COMPLETED || !Prefs.paired(context)) return
    try {
      context.startActivity(Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      Log.i(MainActivity.TAG, "Boot completed: opening the frame")
    } catch (e: RuntimeException) {
      Log.w(MainActivity.TAG, "Boot completed: couldn't open the frame")
    }
  }
}
