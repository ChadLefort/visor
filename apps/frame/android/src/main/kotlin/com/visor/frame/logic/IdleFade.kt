package com.visor.frame.logic

import kotlin.math.roundToLong

object IdleFade {
  fun ready(running: Boolean, slideOnScreen: Boolean, album: Int, paired: Boolean) =
    !running || slideOnScreen || album == 0 || !paired

  fun turned(coming: Float) = 1f - coming.coerceIn(0f, 1f)

  fun left(from: Float, ms: Long) = (ms * (1f - from.coerceIn(0f, 1f))).roundToLong()
}

class KeptSlide {
  private var slide: Int? = null

  fun shown(position: Int) {
    slide = position
  }

  fun forget() {
    slide = null
  }

  fun reusable(position: Int, onScreen: Boolean) = onScreen && slide == position
}
