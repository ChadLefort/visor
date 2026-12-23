package com.visor.frame.logic

import com.visor.frame.data.Phase
import kotlin.math.abs
import kotlin.math.floor

object Motion {
  private val EASE_OUT = Bezier(0.0, 0.0, 0.58, 1.0)

  const val BARS = 15

  fun bar(index: Int, phase: Phase, t: Long, reduced: Boolean): Float {
    if (reduced || (phase != Phase.LISTENING && phase != Phase.SPEAKING)) return 0.125f
    val duration = ((0.32 + ((index * 37) % 7) * 0.07) * 1000).toLong()
    val delay = (((index * 53) % 11) * 0.06 * 1000).toLong()
    val local = t + delay
    val cycle = local / duration
    val progress = (local % duration) / duration.toFloat()
    val directed = if (cycle % 2 == 0L) progress else 1 - progress
    val step = floor(directed * 7).coerceAtMost(7f) / 7f
    return 0.125f + 0.875f * step
  }

  fun caret(t: Long, reduced: Boolean) = reduced || t % 1000 < 500

  fun spin(t: Long, reduced: Boolean) = if (reduced) 0f else (t % 1000) * 0.36f

  fun word(index: Int, t: Long, reduced: Boolean): Float {
    if (reduced) return 1f
    val start = 200 + index * 280L
    if (t <= start) return 0.45f
    val progress = ((t - start) / 180.0).coerceAtMost(1.0)
    return (0.45 + 0.55 * EASE_OUT.at(progress)).toFloat()
  }

  private class Bezier(private val x1: Double, private val y1: Double, private val x2: Double, private val y2: Double) {
    private fun curve(a1: Double, a2: Double, t: Double): Double {
      val u = 1 - t
      return 3 * u * u * t * a1 + 3 * u * t * t * a2 + t * t * t
    }

    fun at(x: Double): Double {
      if (x <= 0) return 0.0
      if (x >= 1) return 1.0
      var low = 0.0
      var high = 1.0
      var t = x
      repeat(30) {
        val value = curve(x1, x2, t)
        if (abs(value - x) < 1e-5) return curve(y1, y2, t)
        if (value < x) low = t else high = t
        t = (low + high) / 2
      }
      return curve(y1, y2, t)
    }
  }
}
