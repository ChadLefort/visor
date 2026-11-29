package com.visor.frame.ui

import com.visor.frame.generated.MascotPixels
import com.visor.frame.theme.Tokens

object MascotArt {
  const val SIZE = MascotPixels.SIZE
  private const val CLEAR = -1
  private val GLOW = MascotPixels.TONES.indexOf("glow")
  private val GLOW_DIM = MascotPixels.TONES.indexOf("glowdim")

  private fun tones(layer: String) = IntArray(SIZE * SIZE) { if (layer[it] == '.') CLEAR else layer[it] - 'a' }

  private val body = tones(MascotPixels.BODY)
  private val lens = tones(MascotPixels.LENS)
  private val pupil = tones(MascotPixels.PUPIL)
  private val glint = tones(MascotPixels.GLINT)

  private val steel = IntArray(MascotPixels.TONES.size) { index ->
    MascotPixels.STEEL[MascotPixels.TONES[index]]?.let(Tokens::parse) ?: 0
  }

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
