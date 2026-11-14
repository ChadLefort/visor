package com.visor.frame.logic

import com.visor.frame.generated.FrameLayoutContract
import kotlin.math.roundToInt

/**
 * The owner's panels under the cards over the photos, the layout's `panelOpacity` and `panelBlur`:
 * the theme's background at [opacity] percent in each, a step more in the small Needs pill, and
 * the photo behind them blurred [blur] px on the 1280 by 800 frame.
 */
data class Panel(
  val opacity: Int = FrameLayoutContract.PANEL_OPACITY_DEFAULT,
  val blur: Int = FrameLayoutContract.PANEL_BLUR_DEFAULT,
) {
  /** The panel's alpha, 0 to 1. */
  val alpha: Double get() = opacity / 100.0

  /** The Needs pill's, 16 points more, as today's look has it. */
  val strong: Double get() = minOf(100, opacity + 16) / 100.0

  companion object {
    /** The layout's two numbers, each its default when it isn't a whole number Settings offers. */
    fun parse(opacity: Any?, blur: Any?) = Panel(
      whole(opacity, FrameLayoutContract.PANEL_OPACITY_MIN, FrameLayoutContract.PANEL_OPACITY_MAX) ?: FrameLayoutContract.PANEL_OPACITY_DEFAULT,
      whole(blur, FrameLayoutContract.PANEL_BLUR_MIN, FrameLayoutContract.PANEL_BLUR_MAX) ?: FrameLayoutContract.PANEL_BLUR_DEFAULT,
    )

    private fun whole(value: Any?, min: Int, max: Int) =
      (value as? Number)?.toDouble()?.takeIf { it % 1.0 == 0.0 }?.toInt()?.takeIf { it in min..max }
  }
}

/**
 * The photo behind the panels blurred as CSS's `blur()` does it, cheaply enough for the frame: on a
 * copy [DOWNSCALE] times smaller, three box blurs one after another, which come to a Gaussian.
 * The copy is drawn back at the screen's size under each panel, filtered, so its pixels never show.
 */
object PhotoBlur {
  /** How much smaller the blurred copy is than the screen, each way. */
  const val DOWNSCALE = 4

  /**
   * The box radius, in the copy's pixels, for a blur of `px` on the 1280 px wide frame drawn
   * `width` pixels across: three boxes of radius r spread as far as a Gaussian of sigma r.
   */
  fun radius(px: Int, width: Int): Int =
    if (px <= 0) 0 else maxOf(1, (px * width / 1280f / DOWNSCALE).roundToInt())

  /** Blurs `pixels`, ARGB rows `width` across, in place: three box blurs each way. */
  fun blur(pixels: IntArray, width: Int, height: Int, radius: Int) {
    if (radius <= 0 || width <= 0 || height <= 0) return
    val other = IntArray(pixels.size)
    repeat(PASSES) {
      box(pixels, other, width, height, radius, horizontal = true)
      box(other, pixels, width, height, radius, horizontal = false)
    }
  }

  private const val PASSES = 3

  /**
   * One box blur along rows (or columns) from `from` into `to`: each pixel the mean of the
   * `2 * radius + 1` around it, the edge pixels standing in past the edges, as a running sum.
   */
  private fun box(from: IntArray, to: IntArray, width: Int, height: Int, radius: Int, horizontal: Boolean) {
    val lines = if (horizontal) height else width
    val length = if (horizontal) width else height
    val step = if (horizontal) 1 else width
    val span = 2 * radius + 1
    for (line in 0 until lines) {
      val start = if (horizontal) line * width else line
      var a = 0
      var r = 0
      var g = 0
      var b = 0
      fun add(index: Int, sign: Int) {
        val color = from[start + index.coerceIn(0, length - 1) * step]
        a += sign * (color ushr 24)
        r += sign * ((color shr 16) and 0xff)
        g += sign * ((color shr 8) and 0xff)
        b += sign * (color and 0xff)
      }
      for (i in -radius..radius) add(i, 1)
      for (i in 0 until length) {
        val half = span / 2
        to[start + i * step] = (((a + half) / span) shl 24) or (((r + half) / span) shl 16) or (((g + half) / span) shl 8) or ((b + half) / span)
        add(i + radius + 1, 1)
        add(i - radius, -1)
      }
    }
  }
}
