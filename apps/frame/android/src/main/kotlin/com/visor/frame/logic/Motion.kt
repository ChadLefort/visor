package com.visor.frame.logic

import com.visor.frame.data.Phase
import kotlin.math.abs
import kotlin.math.floor

/**
 * The voice motion Visor shares with the Voice PE's LED ring, as functions of the time since a
 * phase began, so the views only sample them and the tests can check them. The halo eases its
 * opacity alone; the pupil steps whole mark pixels; the bars step in sevenths. Nothing moves while
 * idle, and with reduced motion (the system's animator scale at 0) nothing moves at all.
 */
object Motion {
  const val WAKE_MS = 180L
  const val LISTEN_MS = 2600L
  const val THINK_HALO_MS = 1600L
  const val SCAN_MS = 1400L
  const val SPEAK_MS = 1100L
  const val LOOK_MS = 4000L

  /** The halo's resting opacity: shown, still. */
  const val HALO_REST = 0.5f

  private val LISTEN = floatArrayOf(0f, .5f, .18f, .85f, .30f, .6f, .46f, 1f, .62f, .55f, .80f, .9f, 1f, .5f)
  private val SPEAK = floatArrayOf(0f, .55f, .12f, 1f, .24f, .7f, .38f, .95f, .55f, .6f, .70f, 1f, .85f, .65f, 1f, .55f)

  /** The loader's Scan: the pupil's x in mark pixels at each eighth-ish of 1.4 s. */
  private val SCAN_AT = floatArrayOf(0f, .08f, .16f, .24f, .32f, .40f, .48f, .56f, .64f, .72f, .80f, .88f)
  private val SCAN_X = intArrayOf(0, -1, -2, -3, -2, -1, 0, 1, 2, 3, 2, 1)

  /** Listening: the pupil looks down at you, then a pixel either way. */
  private val LOOK_AT = floatArrayOf(0f, .35f, .55f, .80f)
  private val LOOK_X = intArrayOf(0, -1, 0, 1)

  /** CSS's ease-in-out and ease-out. */
  private val EASE_IN_OUT = Bezier(0.42, 0.0, 0.58, 1.0)
  private val EASE_OUT = Bezier(0.0, 0.0, 0.58, 1.0)

  /** Whether a phase has any motion: idle, the reply left up after the satellite went quiet, has none. */
  fun moving(phase: Phase, reduced: Boolean) = !reduced && phase != Phase.IDLE

  /** The halo's opacity `t` ms into a phase. */
  fun halo(phase: Phase, t: Long, reduced: Boolean): Float {
    if (reduced) return HALO_REST
    return when (phase) {
      Phase.IDLE -> HALO_REST
      Phase.LISTENING ->
        if (t < WAKE_MS) HALO_REST * EASE_OUT.at(t / WAKE_MS.toDouble()).toFloat()
        else keyframes(LISTEN, ((t - WAKE_MS) % LISTEN_MS) / LISTEN_MS.toFloat())
      Phase.THINKING -> {
        val cycle = t / THINK_HALO_MS
        val progress = (t % THINK_HALO_MS) / THINK_HALO_MS.toDouble()
        val directed = if (cycle % 2 == 0L) progress else 1 - progress
        (0.3 + 0.3 * EASE_IN_OUT.at(directed)).toFloat()
      }
      Phase.SPEAKING -> keyframes(SPEAK, (t % SPEAK_MS) / SPEAK_MS.toFloat())
    }
  }

  /** The pupil's offset in whole mark pixels `t` ms into a phase. */
  fun pupil(phase: Phase, t: Long, reduced: Boolean): Pair<Int, Int> {
    if (reduced) return 0 to 0
    return when (phase) {
      Phase.LISTENING -> stepped(LOOK_AT, LOOK_X, (t % LOOK_MS) / LOOK_MS.toFloat()) to 1
      Phase.THINKING -> stepped(SCAN_AT, SCAN_X, (t % SCAN_MS) / SCAN_MS.toFloat()) to 0
      else -> 0 to 0
    }
  }

  const val BARS = 15

  /** A meter bar's height, from 1/8 to all of it, `t` ms into a phase; still unless it's sounding. */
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

  /** Whether the listening caret shows: on for the first half of each second. */
  fun caret(t: Long, reduced: Boolean) = reduced || t % 1000 < 500

  /** The thinking spinner's turn, in degrees. */
  fun spin(t: Long, reduced: Boolean) = if (reduced) 0f else (t % 1000) * 0.36f

  /** A reply word's opacity while Visor speaks: each comes up once, 0.28 s after the last. */
  fun word(index: Int, t: Long, reduced: Boolean): Float {
    if (reduced) return 1f
    val start = 200 + index * 280L
    if (t <= start) return 0.45f
    val progress = ((t - start) / 180.0).coerceAtMost(1.0)
    return (0.45 + 0.55 * EASE_OUT.at(progress)).toFloat()
  }

  /** When every word of a reply is up, after which the words need no more frames. */
  fun wordsDone(count: Int) = 200 + count * 280L + 180

  /** Opacity between keyframes `[at, value, at, value...]`, eased in and out on each stretch. */
  private fun keyframes(frames: FloatArray, progress: Float): Float {
    var i = 0
    while (i + 2 < frames.size && frames[i + 2] <= progress) i += 2
    if (i + 2 >= frames.size) return frames[frames.size - 1]
    val from = frames[i]
    val to = frames[i + 2]
    val local = if (to > from) (progress - from) / (to - from) else 1f
    val eased = EASE_IN_OUT.at(local.toDouble()).toFloat()
    return frames[i + 1] + (frames[i + 3] - frames[i + 1]) * eased
  }

  /** The value of the last keyframe reached: steps(1, end). */
  private fun stepped(at: FloatArray, values: IntArray, progress: Float): Int {
    var value = values[0]
    for (i in at.indices) if (at[i] <= progress) value = values[i]
    return value
  }

  /** A CSS cubic-bezier timing function. */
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
