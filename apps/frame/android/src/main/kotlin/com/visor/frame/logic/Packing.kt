package com.visor.frame.logic

import com.visor.frame.data.Card
import com.visor.frame.data.Grid

/**
 * Cards packed as Visor's `packCards` (`packages/shared/src/frame-layout.ts`) packs them, which an
 * area chip shows: in the order given (the caller's reading order: page, then y, then x), each at
 * its own size, clamped to the grid, in the first free spot scanning row by row from the top and
 * left; a card that doesn't fit on the page starts a new one at its top left. Checked against
 * `FRAME_PACK_CASES`.
 */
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

  /** The first free spot, top to bottom and left to right, where a card `w` by `h` fits beside the others. */
  private fun spot(placed: List<Card>, w: Int, h: Int, columns: Int, rows: Int, top: Int): Pair<Int, Int>? {
    for (y in top..top + rows - h) {
      for (x in 0..columns - w) {
        val box = Card("", "", null, x, y, w, h)
        if (placed.none { it.overlaps(box) }) return x to y
      }
    }
    return null
  }

  /** A tab's cards in reading order: page by page, then top to bottom, then left to right. */
  fun readingOrder(pages: List<List<Card>>): List<Card> = pages.flatMap { page -> page.sortedWith(compareBy({ it.y }, { it.x })) }
}
