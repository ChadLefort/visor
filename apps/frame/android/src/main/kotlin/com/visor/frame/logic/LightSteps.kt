package com.visor.frame.logic

import com.visor.frame.generated.FrameLayoutContract
import kotlin.math.abs

/**
 * A light's five quick brightness steps: marks on its sliders that a tap lands on and a drag snaps
 * to, and the buttons under them where there's room.
 */
object LightSteps {
  /** The steps when the owner hasn't chosen any: `FRAME_LIGHT_STEPS`. */
  val DEFAULT = FrameLayoutContract.LIGHT_STEPS

  /** How near a drag comes to a step before it snaps there, in percent. */
  const val SNAP = 3

  /** How near the brightness is to a step for its button to light, in percent. */
  const val LIT = 2

  /** Five whole numbers from 1 to 100, each above the last; anything else reads as none. */
  fun parse(values: List<Any?>): List<Int>? {
    val steps = values.map { value -> (value as? Number)?.toDouble()?.takeIf { it % 1.0 == 0.0 && it in 1.0..100.0 }?.toInt() ?: return null }
    return steps.takeIf { it.size == DEFAULT.size && it.zipWithNext().all { (a, b) -> b > a } }
  }

  /** A dragged level, snapped to a step within [SNAP]. */
  fun snap(level: Int, steps: List<Int>): Int = steps.firstOrNull { abs(it - level) <= SNAP } ?: level

  /**
   * The step a tap lands on: the nearest whose mark is within `reach` px of the finger, `at` px
   * along a track `length` px long from its 0 end, or null.
   */
  fun hit(at: Float, length: Float, steps: List<Int>, reach: Float): Int? =
    steps.minByOrNull { abs(it / 100f * length - at) }?.takeIf { abs(it / 100f * length - at) <= reach }

  /** The step whose button lights for a brightness, within [LIT], or null. */
  fun lit(level: Int, steps: List<Int>): Int? = steps.firstOrNull { abs(it - level) <= LIT }
}
