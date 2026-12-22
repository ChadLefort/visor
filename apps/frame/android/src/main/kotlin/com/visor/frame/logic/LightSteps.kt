package com.visor.frame.logic

import com.visor.frame.generated.FrameCardRules
import com.visor.frame.generated.FrameLayoutContract
import kotlin.math.abs
import kotlin.math.roundToInt

// oxlint-disable-next-line visor/comments -- mirrors the shared TypeScript rule
/** `tapLevel`, `dragLevel` and `activeStep` in `@visor/frame-shared/devices/lights`, tested against its `FRAME_LIGHT_STEP_CASES`. */
object LightSteps {
  val DEFAULT = FrameLayoutContract.LIGHT_STEPS
  const val REACH = FrameCardRules.LIGHT_REACH

  fun parse(values: List<Any?>): List<Int>? {
    val steps = values.map { value -> (value as? Number)?.toDouble()?.takeIf { it % 1.0 == 0.0 && it in 1.0..100.0 }?.toInt() ?: return null }
    return steps.takeIf { it.size == DEFAULT.size && it.zipWithNext().all { (a, b) -> b > a } }
  }

  fun level(at: Float, length: Float): Int = (at / length.coerceAtLeast(1f) * 100).roundToInt().coerceIn(0, 100)

  fun snap(level: Int, steps: List<Int>): Int =
    steps.minByOrNull { abs(it - level) }?.takeIf { abs(it - level) <= FrameCardRules.LIGHT_SNAP } ?: level

  fun tap(at: Float, length: Float, steps: List<Int>, reach: Float): Int {
    fun mark(step: Int) = abs(step / 100f * length - at)
    return steps.minByOrNull(::mark)?.takeIf { mark(it) <= reach } ?: level(at, length)
  }

  fun lit(level: Int, steps: List<Int>): Int? = steps.firstOrNull { abs(it - level) <= FrameCardRules.LIGHT_LIT }
}
