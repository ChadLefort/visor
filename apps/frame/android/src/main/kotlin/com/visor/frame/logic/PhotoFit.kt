package com.visor.frame.logic

import com.visor.frame.data.Focus
import kotlin.math.max
import kotlin.math.min

/** Where a photo goes in a box: its drawn rectangle, which overhangs the box when it's cropped. */
data class Placement(val left: Float, val top: Float, val right: Float, val bottom: Float) {
  val width get() = right - left
  val height get() = bottom - top
}

/**
 * How the frame fits photos so none is zoomed or cropped oddly. A photo fills its box only when
 * that crops at most a tenth of it either way (or the owner chose fill); otherwise it shows whole,
 * centred on the theme's ground. A filled photo is cropped to keep its focus (the faces in it) as
 * near the middle as the crop allows; one without a focus puts the point 40% down it there, as the
 * web frame does, centred across. Two portrait photos in a row share the screen, each in half of it
 * with 16 px between, as one slide.
 */
object PhotoFit {
  const val MOST_CROP = 0.10f
  const val PAIR_GAP = 16

  /** How far down a photo with no focus is kept at the middle: 40%, as the web frame's default. */
  const val NO_FOCUS_Y = 0.4f

  fun portrait(width: Int, height: Int) = height > width

  /** Whether filling the box crops the photo by at most a tenth in each direction. */
  fun covers(width: Int, height: Int, boxWidth: Int, boxHeight: Int): Boolean {
    val scale = max(boxWidth / width.toFloat(), boxHeight / height.toFloat())
    val across = 1 - boxWidth / (width * scale)
    val down = 1 - boxHeight / (height * scale)
    return across <= MOST_CROP + 1e-4f && down <= MOST_CROP + 1e-4f
  }

  /** The photo's rectangle in a box at `(x, y)`: filled around its focus when allowed, else whole and centred. */
  fun place(width: Int, height: Int, x: Int, y: Int, boxWidth: Int, boxHeight: Int, fill: Boolean, focus: Focus? = null): Placement {
    val cover = fill || covers(width, height, boxWidth, boxHeight)
    val scale = if (cover) max(boxWidth / width.toFloat(), boxHeight / height.toFloat())
    else min(boxWidth / width.toFloat(), boxHeight / height.toFloat())
    val w = width * scale
    val h = height * scale
    val left = x + if (cover) crop(boxWidth, w, focus?.x ?: 0.5f) else (boxWidth - w) / 2
    val top = y + if (cover) crop(boxHeight, h, focus?.y ?: NO_FOCUS_Y) else (boxHeight - h) / 2
    return Placement(left, top, left + w, top + h)
  }

  /** The offset that puts `at` (0 to 1 along the photo) at the box's middle, as near as still covering the box allows. */
  private fun crop(box: Int, size: Float, at: Float) = min(0f, max(box - size, box / 2f - at * size))

  /** The boxes a slide's photos go in: the whole screen, or its two halves for a portrait pair. */
  fun boxes(count: Int, screenWidth: Int, screenHeight: Int): List<IntArray> {
    if (count < 2) return listOf(intArrayOf(0, 0, screenWidth, screenHeight))
    val half = (screenWidth - PAIR_GAP) / 2
    return listOf(intArrayOf(0, 0, half, screenHeight), intArrayOf(screenWidth - half, 0, half, screenHeight))
  }
}
