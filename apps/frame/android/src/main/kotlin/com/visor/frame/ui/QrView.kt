package com.visor.frame.ui

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.view.View
import com.visor.frame.logic.Qr
import com.visor.frame.logic.QrCode

/**
 * A QR code, dark on white whatever the theme (a code inverted or tinted for a dark theme reads
 * badly), with its quiet zone of four modules. Every module is the same whole number of pixels,
 * as many as fit [SIDE] at the owner's scale, and no more than the screen's height leaves beside the
 * card's other rows, so it stays crisp: rectangles, a run of dark modules each, with no filtering.
 * It draws only when it changes.
 */
class QrView(private val ui: Ui) : View(ui.context) {
  private val dark = Paint().apply {
    color = Color.BLACK
    isAntiAlias = false
  }

  var code: QrCode? = null
    set(value) {
      if (field === value) return
      field = value
      requestLayout()
      invalidate()
    }

  /** Each module's side in pixels, or 0 with no code. */
  val module: Int
    get() {
      val code = code ?: return 0
      val room = minOf(ui.px(SIDE), resources.displayMetrics.heightPixels - ui.px(AROUND))
      return maxOf(1, room / (code.size + Qr.QUIET_ZONE * 2))
    }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    val side = (code?.let { it.size + Qr.QUIET_ZONE * 2 } ?: 0) * module
    setMeasuredDimension(side, side)
  }

  override fun onDraw(canvas: Canvas) {
    val code = code ?: return
    val module = module
    canvas.drawColor(Color.WHITE)
    for (y in 0 until code.size) {
      var x = 0
      while (x < code.size) {
        if (!code.at(x, y)) {
          x++
          continue
        }
        val start = x
        while (x < code.size && code.at(x, y)) x++
        val left = ((start + Qr.QUIET_ZONE) * module).toFloat()
        val top = ((y + Qr.QUIET_ZONE) * module).toFloat()
        canvas.drawRect(left, top, ((x + Qr.QUIET_ZONE) * module).toFloat(), top + module, dark)
      }
    }
  }

  private companion object {
    /** The code's side, quiet zone included, at scale 1, as the web frame's. */
    const val SIDE = 360f
    /** The card's other rows and the screen's margin, which the code leaves room for. */
    const val AROUND = 330f
  }
}
