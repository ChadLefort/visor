package com.visor.frame.logic

import com.visor.frame.data.Phase
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.floor

object Motion {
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

  fun spin(t: Long, reduced: Boolean): Float {
    val turned = if (reduced) 0.0 else (t % 2000 / 1000.0).coerceAtMost(1.0)
    return (180 * (1 - cos(PI * turned))).toFloat()
  }

  fun word(index: Int, t: Long, reduced: Boolean): Float {
    if (reduced) return 1f
    val start = 200 + index * 280L
    if (t <= start) return 0.45f
    val left = 1 - ((t - start) / 180.0).coerceAtMost(1.0)
    return (0.45 + 0.55 * (1 - left * left)).toFloat()
  }
}
