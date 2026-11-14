package com.visor.frame.logic

import com.visor.frame.generated.FrameLayoutContract

/**
 * When the dashboard goes back to the photos: the owner's `idleAfter` seconds after the last
 * touch, or never with 0, until the photos button. A new choice counts at once, from then.
 * Night hours still win: the dashboard goes to the night clock when they start, whatever the choice.
 */
object IdleAfter {
  /** The choices Settings offers, in seconds; 0 is Never: `FRAME_IDLE_AFTER`. */
  val CHOICES = FrameLayoutContract.IDLE_AFTER.toSet()
  const val DEFAULT = FrameLayoutContract.IDLE_AFTER_DEFAULT

  /** The layout's `idleAfter`, or the default for anything Settings doesn't offer. */
  fun parse(value: Any?): Int = (value as? Number)?.toDouble()?.takeIf { it % 1.0 == 0.0 }?.toInt()?.takeIf { it in CHOICES } ?: DEFAULT

  /** How long after a touch the photos come back, in ms, or null for never; Never waits the default in the night hours. */
  fun delayMs(seconds: Int, night: Boolean = false): Long? = when {
    seconds != 0 -> seconds * 1000L
    night -> DEFAULT * 1000L
    else -> null
  }

  /** Whether the dashboard goes back now: night hours just began while it showed. */
  fun nightWins(showing: Boolean, nightBegan: Boolean) = showing && nightBegan
}
