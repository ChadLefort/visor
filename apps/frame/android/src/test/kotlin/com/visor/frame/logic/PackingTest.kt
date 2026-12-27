package com.visor.frame.logic

import com.visor.frame.data.Card
import com.visor.frame.generated.FrameLayoutContract
import org.junit.Assert.assertEquals
import org.junit.Test

class PackingTest {
  private fun card(box: FrameLayoutContract.Box) = Card(box.id, "entity", "light.${box.id}", box.x, box.y, box.w, box.h)

  @Test
  fun packsAsVisorDoes() {
    for (case in FrameLayoutContract.PACK_CASES) {
      val pages = Packing.pack(case.cards.map(::card))
      val got = pages.map { page -> page.map { FrameLayoutContract.Box(it.id, it.x, it.y, it.w, it.h) } }
      assertEquals(case.name, case.pages, got)
    }
  }

  @Test
  fun readsATabInReadingOrder() {
    val page = listOf(Card("b", "entity", "light.b", 6, 3, 5, 2), Card("a", "entity", "light.a", 6, 1, 5, 2), Card("c", "entity", "light.c", 0, 3, 5, 2))
    assertEquals(listOf("a", "c", "b"), Packing.readingOrder(listOf(page)).map { it.id })
  }
}
