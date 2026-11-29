package com.visor.frame.ui

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.view.View
import com.visor.frame.logic.Qr
import com.visor.frame.logic.QrCode

/** Dark-on-white regardless of theme (inverted or tinted QR codes scan poorly), sized to whole-pixel modules so edges stay crisp. */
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
