package com.visor.frame.logic

import kotlin.math.roundToLong

/**
 * Going from the dashboard to the photos and back as one crossfade. The dashboard stays whole until
 * the photos have a slide on screen, or none can come; then the photos fade in over it. A tap
 * during either fade turns it round from where it is, so nothing jumps.
 */
object IdleFade {
  /**
   * Whether the photos may fade in now: a slide is on screen, or none is on its way, because the
   * slideshow rests (at night, under the doorbell), the album is empty or the frame isn't paired.
   */
  fun ready(running: Boolean, slideOnScreen: Boolean, album: Int, paired: Boolean) =
    !running || slideOnScreen || album == 0 || !paired

  /**
   * A fade turned round, the screen coming in at opacity `coming` over the other: the other's
   * opacity over it instead that leaves the picture as it was.
   */
  fun turned(coming: Float) = 1f - coming.coerceIn(0f, 1f)

  /** What's left of a fade of `ms` for a screen at opacity `from` to come in whole. */
  fun left(from: Float, ms: Long) = (ms * (1f - from.coerceIn(0f, 1f))).roundToLong()
}

/**
 * The slide the photos keep on screen while the dashboard covers them, so going back shows it with
 * no decode: the one last put up, until a load replaces it, the album, fit or blur changes, or the
 * photos are let go.
 */
class KeptSlide {
  private var slide: Int? = null

  /** The slide at this album position is up. */
  fun shown(position: Int) {
    slide = position
  }

  /** What's up is no longer the slide to show: a new album, fit or blur, or the photos let go. */
  fun forget() {
    slide = null
  }

  /** Whether going back shows what's up as it is (`onScreen`), rather than loading `position`. */
  fun reusable(position: Int, onScreen: Boolean) = onScreen && slide == position
}
