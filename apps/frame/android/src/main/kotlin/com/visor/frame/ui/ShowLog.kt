package com.visor.frame.ui

import android.os.SystemClock
import android.util.Log
import android.view.Choreographer
import android.view.View
import android.view.ViewTreeObserver
import com.visor.frame.MainActivity
import com.visor.frame.logic.ShowTimes

/**
 * Logs a tapped show once its frame is drawn: laid out at the window's next pre-draw, on screen at
 * the frame after the one that drew it. Each listener runs once and goes.
 */
fun logWhenDrawn(view: View, times: ShowTimes) {
  if (times.watched) return
  times.watched = true
  var laidOut = 0L
  view.viewTreeObserver.addOnPreDrawListener(object : ViewTreeObserver.OnPreDrawListener {
    override fun onPreDraw(): Boolean {
      laidOut = SystemClock.uptimeMillis()
      view.viewTreeObserver.removeOnPreDrawListener(this)
      return true
    }
  })
  view.viewTreeObserver.addOnDrawListener(object : ViewTreeObserver.OnDrawListener {
    private var drawn = false

    override fun onDraw() {
      if (drawn) return
      drawn = true
      // A draw listener can't remove itself while the window draws.
      view.post { view.viewTreeObserver.removeOnDrawListener(this) }
      Choreographer.getInstance().postFrameCallback { Log.i(MainActivity.TAG, times.line(laidOut, SystemClock.uptimeMillis())) }
    }
  })
}
