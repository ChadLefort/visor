package com.visor.frame.logic

import com.visor.frame.data.Card
import com.visor.frame.data.Grid

/**
 * A centered tab's page as Visor's `centerOffset` (`packages/shared/src/frame-layout.ts`) draws
 * it: its cards as one block, their bounds moved to the middle of the grid below row `top`, by
 * half a cell when the space left is odd. Checked against `FRAME_CENTER_CASES`.
 */
object Centering {
  /** How far the cards move, in cells. */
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
