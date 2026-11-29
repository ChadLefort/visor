package com.visor.frame.logic

import com.visor.frame.generated.FrameLayoutContract
import kotlin.math.abs

object LightSteps {
  val DEFAULT = FrameLayoutContract.LIGHT_STEPS
  const val SNAP = 3
  const val LIT = 2

  fun parse(values: List<Any?>): List<Int>? {
    val steps = values.map { value -> (value as? Number)?.toDouble()?.takeIf { it % 1.0 == 0.0 && it in 1.0..100.0 }?.toInt() ?: return null }
    return steps.takeIf { it.size == DEFAULT.size && it.zipWithNext().all { (a, b) -> b > a } }
  }

  fun snap(level: Int, steps: List<Int>): Int = steps.firstOrNull { abs(it - level) <= SNAP } ?: level

  fun hit(at: Float, length: Float, steps: List<Int>, reach: Float): Int? =
    steps.minByOrNull { abs(it / 100f * length - at) }?.takeIf { abs(it / 100f * length - at) <= reach }

  fun lit(level: Int, steps: List<Int>): Int? = steps.firstOrNull { abs(it - level) <= LIT }
}
