package com.visor.frame.logic

import com.visor.frame.data.Card
import com.visor.frame.data.Grid

object Centering {
  data class Offset(val x: Double, val y: Double)

  val NONE = Offset(0.0, 0.0)

  fun offset(cards: List<Card>, top: Int = 1): Offset {
    if (cards.isEmpty()) return NONE
    val left = cards.minOf { it.x }
    val right = cards.maxOf { it.x + it.w }
    val upper = cards.minOf { it.y }
    val lower = cards.maxOf { it.y + it.h }
    return Offset((Grid.COLUMNS - right - left) / 2.0, (Grid.ROWS + top - lower - upper) / 2.0)
  }
}
