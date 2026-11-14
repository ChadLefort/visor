package com.visor.frame.ui

import com.visor.frame.generated.SentinelPixels
import com.visor.frame.theme.Tokens

/**
 * Sentinel's pixels from `@visor/brand`, composed as the brand's `sentinelGrid` does: the body and
 * the lens's dark glass, the pupil moved whole pixels and showing only through the lens, then the
 * glint over it. The steel tones are fixed; the eye is the theme's accent and its edge the accent
 * halfway to black.
 */
object SentinelArt {
  const val SIZE = SentinelPixels.SIZE
  private const val CLEAR = -1
  private val GLOW = SentinelPixels.TONES.indexOf("glow")
  private val GLOW_DIM = SentinelPixels.TONES.indexOf("glowdim")

  private fun tones(layer: String) = IntArray(SIZE * SIZE) { if (layer[it] == '.') CLEAR else layer[it] - 'a' }

  private val body = tones(SentinelPixels.BODY)
  private val lens = tones(SentinelPixels.LENS)
  private val pupil = tones(SentinelPixels.PUPIL)
  private val glint = tones(SentinelPixels.GLINT)

  private val steel = IntArray(SentinelPixels.TONES.size) { index ->
    SentinelPixels.STEEL[SentinelPixels.TONES[index]]?.let(Tokens::parse) ?: 0
  }

  /** The mark's tones, row by row, with the pupil `dx` and `dy` mark pixels off centre. */
  fun grid(dx: Int, dy: Int): IntArray {
    val out = body.copyOf()
    for (i in out.indices) if (lens[i] != CLEAR) out[i] = lens[i]
    for (y in 0 until SIZE) for (x in 0 until SIZE) {
      val tone = pupil[y * SIZE + x]
      if (tone == CLEAR) continue
      val tx = x + dx
      val ty = y + dy
      if (tx !in 0 until SIZE || ty !in 0 until SIZE) continue
      val at = ty * SIZE + tx
      if (lens[at] != CLEAR || (dx == 0 && dy == 0)) out[at] = tone
    }
    for (i in out.indices) if (glint[i] != CLEAR) out[i] = glint[i]
    return out
  }

  /** The mark as ARGB pixels, clear where it's clear, for a 64 by 64 bitmap. */
  fun colors(dx: Int, dy: Int, accent: Int): IntArray {
    val dim = Tokens.scaled(accent, 0.5)
    return grid(dx, dy).let { tones ->
      IntArray(tones.size) { i ->
        when (val tone = tones[i]) {
          CLEAR -> 0
          GLOW -> accent or (0xff shl 24)
          GLOW_DIM -> dim
          else -> steel[tone]
        }
      }
    }
  }
}
