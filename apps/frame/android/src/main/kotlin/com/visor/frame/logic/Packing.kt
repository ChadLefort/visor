package com.visor.frame.logic

import com.visor.frame.data.Card
import com.visor.frame.data.Grid

object Packing {
  fun pack(cards: List<Card>, columns: Int = Grid.COLUMNS, rows: Int = Grid.ROWS - 1): List<List<Card>> {
    val top = Grid.ROWS - rows
    val pages = mutableListOf(mutableListOf<Card>())
    for (card in cards) {
      val w = minOf(card.w, columns)
      val h = minOf(card.h, rows)
      val page = pages.last()
      val spot = spot(page, w, h, columns, rows, top)
      if (spot != null) page += card.copy(x = spot.first, y = spot.second, w = w, h = h)
      else pages += mutableListOf(card.copy(x = 0, y = top, w = w, h = h))
    }
    return pages
  }

  private fun spot(placed: List<Card>, w: Int, h: Int, columns: Int, rows: Int, top: Int): Pair<Int, Int>? {
    for (y in top..top + rows - h) {
      for (x in 0..columns - w) {
        val box = Card("", "", null, x, y, w, h)
        if (placed.none { it.overlaps(box) }) return x to y
      }
    }
    return null
  }

  fun readingOrder(pages: List<List<Card>>): List<Card> = pages.flatMap { page -> page.sortedWith(compareBy({ it.y }, { it.x })) }
}
