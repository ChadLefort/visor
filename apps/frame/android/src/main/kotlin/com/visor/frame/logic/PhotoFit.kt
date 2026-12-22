package com.visor.frame.logic

import com.visor.frame.data.Focus
import com.visor.frame.generated.FrameLayoutContract.PHOTO_CROP_LIMIT
import com.visor.frame.generated.FrameLayoutContract.PHOTO_FOCUS_X
import com.visor.frame.generated.FrameLayoutContract.PHOTO_FOCUS_Y
import com.visor.frame.generated.FrameLayoutContract.PHOTO_PAIR_GAP
import kotlin.math.max
import kotlin.math.min

data class Placement(val left: Float, val top: Float, val right: Float, val bottom: Float) {
  val width get() = right - left
  val height get() = bottom - top
}

object PhotoFit {
  fun portrait(width: Int, height: Int) = height > width

  // oxlint-disable-next-line visor/comments -- mirrors the shared TypeScript rule
  /** `framePhotoCovers` in `@visor/frame-shared/wire/frame`, tested against its `FIT_CASES`. */
  fun covers(width: Int, height: Int, boxWidth: Int, boxHeight: Int): Boolean {
    val scale = max(boxWidth / width.toFloat(), boxHeight / height.toFloat())
    val across = 1 - boxWidth / (width * scale)
    val down = 1 - boxHeight / (height * scale)
    // oxlint-disable-next-line visor/comments -- float rounding quirk
    // In floats a crop of exactly the limit comes out a hair over it.
    return across <= PHOTO_CROP_LIMIT + 1e-4f && down <= PHOTO_CROP_LIMIT + 1e-4f
  }

  fun place(width: Int, height: Int, x: Int, y: Int, boxWidth: Int, boxHeight: Int, fill: Boolean, focus: Focus? = null): Placement {
    val cover = fill || covers(width, height, boxWidth, boxHeight)
    val scale = if (cover) max(boxWidth / width.toFloat(), boxHeight / height.toFloat())
    else min(boxWidth / width.toFloat(), boxHeight / height.toFloat())
    val w = width * scale
    val h = height * scale
    val left = x + if (cover) crop(boxWidth, w, focus?.x ?: PHOTO_FOCUS_X) else (boxWidth - w) / 2
    val top = y + if (cover) crop(boxHeight, h, focus?.y ?: PHOTO_FOCUS_Y) else (boxHeight - h) / 2
    return Placement(left, top, left + w, top + h)
  }

  private fun crop(box: Int, size: Float, at: Float) = min(0f, max(box - size, box / 2f - at * size))

  fun boxes(count: Int, screenWidth: Int, screenHeight: Int): List<IntArray> {
    if (count < 2) return listOf(intArrayOf(0, 0, screenWidth, screenHeight))
    val half = (screenWidth - PHOTO_PAIR_GAP) / 2
    return listOf(intArrayOf(0, 0, half, screenHeight), intArrayOf(screenWidth - half, 0, half, screenHeight))
  }
}
