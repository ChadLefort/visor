package com.visor.frame.ui

import com.visor.frame.generated.MascotPixels
import com.visor.frame.theme.Tokens

object MascotArt {
  const val SIZE = MascotPixels.SIZE
  private const val CLEAR = -1

  private fun tones(layer: String) = IntArray(SIZE * SIZE) { if (layer[it] == '.') CLEAR else layer[it] - 'a' }

  private val body = tones(MascotPixels.BODY)
  private val lens = tones(MascotPixels.LENS)
  private val pupil = tones(MascotPixels.PUPIL)
  private val glint = tones(MascotPixels.GLINT)

  private val inks = MascotPixels.INKS.map { it?.let(Tokens::parse) }

  fun grid(): IntArray {
    val out = body.copyOf()
    for (layer in listOf(lens, pupil, glint)) for (i in out.indices) if (layer[i] != CLEAR) out[i] = layer[i]
    return out
  }

  fun colors(accent: Int): IntArray {
    val solid = accent or (0xff shl 24)
    return grid().let { tones -> IntArray(tones.size) { if (tones[it] == CLEAR) 0 else inks[tones[it]] ?: solid } }
  }
}
