package com.visor.frame.logic

import com.visor.frame.generated.FrameTalkEye
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.pow

class TalkDots(cells: Int, radius: Double, reach: Double) {
  val at: IntArray
  private val needs: DoubleArray
  private val strength: DoubleArray

  val size get() = at.size

  init {
    val middle = (cells - 1) / 2.0
    val places = ArrayList<Int>()
    val needed = ArrayList<Double>()
    val strengths = ArrayList<Double>()
    for (y in 0 until cells) for (x in 0 until cells) {
      val away = hypot(x - middle, y - middle)
      if (away <= radius || away >= radius * reach) continue
      val near = 1 - away / (radius * reach)
      val rim = exp(-(away - radius) / (radius * 0.24))
      val shows = Dither.speckle(x * 5.0 + 1, y * 3.0 + 1) / (near.pow(1.5) * 0.0265 + rim * 0.018) / FrameTalkEye.CROWD
      if (shows >= 1) continue
      places += y * cells + x
      needed += shows
      strengths += (0.08 + near.pow(1.9) * 0.44 + rim * 0.2) * (0.55 + Dither.speckle(y * 3.0 + 1, x * 5.0 + 1) * 0.6)
    }
    at = places.toIntArray()
    needs = needed.toDoubleArray()
    strength = strengths.toDoubleArray()
  }

  fun needs(dot: Int) = needs[dot]
  fun strength(dot: Int) = strength[dot]

  fun light(dot: Int, glow: Double) =
    (strength[dot] * (FrameTalkEye.BASE + glow)).coerceAtMost(1.0) * ((glow - needs[dot]) / FrameTalkEye.FADE).coerceIn(0.0, 1.0)
}
