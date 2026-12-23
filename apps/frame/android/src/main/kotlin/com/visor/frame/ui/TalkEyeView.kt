package com.visor.frame.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.os.SystemClock
import android.view.View
import com.visor.frame.data.Phase
import com.visor.frame.logic.EyeInks
import com.visor.frame.logic.EyePixels
import com.visor.frame.logic.TalkDots
import com.visor.frame.logic.TalkEye
import com.visor.frame.theme.Tokens

class TalkEyeView(context: Context, private val size: Int, full: Boolean) : View(context) {
  private val cells = if (full) 80 else 64
  private val glowDot = size / (if (full) 64f else 128f / 3)
  private val radius = size / 2 / glowDot
  private val reach = if (full) 2.4 else 1.6
  private val across = Math.ceil(radius * reach * 2).toInt()
  private val dots = TalkDots(across, radius.toDouble(), reach)
  private val halo = IntArray(across * across)
  private val haloImage = Bitmap.createBitmap(across, across, Bitmap.Config.ARGB_8888)
  private val eyeImage = Bitmap.createBitmap(cells, cells, Bitmap.Config.ARGB_8888)
  private val pixels = Paint().apply { isFilterBitmap = false }
  private val haloTo = Rect()
  private val eyeTo = Rect()
  private val eye = TalkEye()
  private var drawn: EyePixels? = null
  private var tokens: Tokens? = null
  private var night = false
  private var accent = 0
  private var last = 0L

  val glow: Int = ((across * glowDot - size) / 2).toInt()
  val lookX get() = eye.x
  val still get() = eye.still

  fun measuredSize() = size + glow * 2

  fun theme(tokens: Tokens, night: Boolean) {
    if (tokens === this.tokens && night == this.night) return
    this.tokens = tokens
    this.night = night
    accent = tokens[if (night) "night-accent" else "accent"]
    drawn = EyePixels(cells, inks(tokens, night))
    last = 0
  }

  fun frame(phase: Phase, reduced: Boolean) {
    val rules = TalkEye.phase(phase)
    if (reduced) {
      eye.rest(rules)
      paint(1.0)
      return
    }
    val clock = SystemClock.uptimeMillis()
    if (clock - last < FRAME_MS) return
    last = clock
    val now = clock / 1000.0
    eye.step(rules, TalkEye.breath(phase, now), now)
    paint(now)
  }

  private fun paint(t: Double) {
    val drawn = drawn ?: return
    drawn.look(eye.x, eye.y, eye.lid, t)
    eyeImage.setPixels(drawn.pixels, 0, cells, 0, 0, cells, cells)
    for (dot in 0 until dots.size) halo[dots.at[dot]] = (Math.round(dots.light(dot, eye.glow) * 255).toInt() shl 24) or (accent and 0xffffff)
    haloImage.setPixels(halo, 0, across, 0, 0, across, across)
    invalidate()
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) = setMeasuredDimension(measuredSize(), measuredSize())

  override fun onDraw(canvas: Canvas) {
    haloTo.set(0, 0, width, height)
    eyeTo.set(glow, glow, glow + size, glow + size)
    canvas.drawBitmap(haloImage, null, haloTo, pixels)
    canvas.drawBitmap(eyeImage, null, eyeTo, pixels)
  }

  companion object {
    private const val FRAME_MS = 30L

    private fun light(color: Int) = Tokens.red(color) + Tokens.green(color) + Tokens.blue(color)

    private fun inks(tokens: Tokens, night: Boolean): EyeInks {
      val page = tokens[if (night) "night" else "bg-solid"]
      val text = tokens[if (night) "night-text" else "text"]
      val lit = light(text) > light(page)
      return EyeInks(
        shell = if (lit) text else page,
        shade = Tokens.scaled(if (lit) page else text, 0.55),
        hollow = if (lit) page else tokens["dim"],
        accent = tokens[if (night) "night-accent" else "accent"],
      )
    }
  }
}
