package com.visor.frame.ui

import android.os.SystemClock
import android.util.Log
import android.view.Choreographer
import android.view.View
import android.view.ViewGroup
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

/**
 * For [Fades.DETAIL_FADE]'s debugging: the views a touch at `x`, `y` on screen goes down through,
 * the top child first as dispatch tries them, by kind, shown or not, opacity and whether it takes
 * taps (`*`). Never a view's words, which can be the owner's data.
 */
fun logTouch(root: View, action: String, x: Float, y: Float) {
  val path = StringBuilder()
  val at = IntArray(2)
  var view: View? = root
  while (view != null) {
    path.append(view.javaClass.simpleName)
    if (view.visibility != View.VISIBLE) path.append("(hidden)")
    if (view.alpha < 1f) path.append("(a=").append(view.alpha).append(')')
    if (view.isClickable) path.append('*')
    val group = view as? ViewGroup ?: break
    path.append(" > ")
    var next: View? = null
    for (i in group.childCount - 1 downTo 0) {
      val child = group.getChildAt(i)
      if (child.visibility != View.VISIBLE) continue
      child.getLocationOnScreen(at)
      if (x >= at[0] && x < at[0] + child.width && y >= at[1] && y < at[1] + child.height) {
        next = child
        break
      }
    }
    view = next
  }
  Log.d(MainActivity.TAG, "Touch $action at ${x.toInt()},${y.toInt()}: $path")
}
