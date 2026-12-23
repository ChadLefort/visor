package com.visor.frame.logic

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

class EyeInks(val shell: Int, val shade: Int, val hollow: Int, val accent: Int)

class EyePixels(private val cells: Int, private val inks: EyeInks) {
  val pixels = IntArray(cells * cells)
  private val radius = cells * 0.49
  private val lens: IntArray
  private val us: DoubleArray
  private val vs: DoubleArray
  private val thresholds: DoubleArray

  init {
    val inside = ArrayList<Int>()
    for (at in pixels.indices) {
      val u = place(at % cells)
      val v = place(at / cells)
      val r = hypot(u, v)
      if (r <= LENS) inside += at else if (r <= 1) pixels[at] = shell(u, v, r, threshold(at % cells, at / cells))
    }
    lens = inside.toIntArray()
    us = DoubleArray(lens.size) { place(lens[it] % cells) }
    vs = DoubleArray(lens.size) { place(lens[it] / cells) }
    thresholds = DoubleArray(lens.size) { threshold(lens[it] % cells, lens[it] / cells) }
  }

  fun look(x: Double, y: Double, lid: Double, t: Double) {
    for (i in lens.indices) {
      val u = us[i]
      val v = vs[i]
      pixels[lens[i]] = if (abs(v) > 0.46 * (1 - lid)) {
        if ((0.34 - v * 0.6 - u * 0.4).coerceIn(0.0, 1.0) > thresholds[i]) inks.shell else inks.shade
      } else {
        lensInk(u - x * 0.13, v - y * 0.13, t, thresholds[i])
      }
    }
  }

  private fun place(cell: Int) = (cell + 0.5 - cells / 2.0) / radius

  private fun shell(u: Double, v: Double, r: Double, threshold: Double): Int {
    val lit = 0.8 * sqrt(1 - r * r) - 0.24 * u - 0.36 * v
    if (r <= 0.5) return if ((0.35 - lit * 0.9).coerceIn(0.0, 1.0) > threshold) inks.shell else inks.shade
    val groove = if (abs(r - 0.86) < 0.012 || abs(r - 0.58) < 0.01) 0.4 else 0.0
    val turn = (atan2(v, u) / PI * 6 + 12.5) % 1
    val bolt = if (abs(turn - 0.5) < 0.035 && r > 0.88 && r < 0.96) 0.45 else 0.0
    val grain = (Dither.speckle(floor(u * 160 + 0.5), floor(v * 160 + 0.5)) - 0.5) * 0.08
    val front = (0.31 + lit * 0.63 - groove - bolt + grain).coerceIn(0.1, 1.0)
    val rim = ((r - 0.8) / 0.2).coerceIn(0.0, 1.0).pow(1.4) * 0.5
    if (rim > front * 0.8) return if ((0.14 + rim * 0.62 - groove - bolt).coerceIn(0.0, 1.0) > threshold) inks.accent else inks.hollow
    return if (front > threshold) inks.shell else inks.hollow
  }

  private fun lensInk(x: Double, y: Double, t: Double, threshold: Double): Int {
    if (hypot(x + 0.095, y + 0.1) < (0.6 / radius).coerceAtLeast(0.04)) return inks.shell
    val q = hypot(x, y)
    val small = radius < SMALLEST_WITH_SPOKES
    val light = when {
      q < 0.1 -> if (small) 0.0 else 0.05
      q < 0.265 && small -> 1.0
      q < 0.265 -> 1.05 - abs(q - 0.15) * 4.2 + sin(atan2(y, x) * 22 + sin(q * 40) * 1.4 + t * 0.5) * 0.13
      q < 0.3 -> 0.02
      else -> 0.42 - (q - 0.3) * 2.4
    }
    return if (light.coerceIn(0.0, 1.0) > threshold) inks.accent else inks.shade
  }

  companion object {
    private const val LENS = 0.455
    private const val SMALLEST_WITH_SPOKES = 30

    private fun threshold(x: Int, y: Int): Double {
      var value = 0
      for (bit in 0..2) {
        val across = x shr bit and 1
        val down = y shr bit and 1
        value = value * 4 + ((across xor down) * 2 + down)
      }
      return (value + 0.5) / 64
    }
  }
}
