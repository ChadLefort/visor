package com.visor.frame.logic

import com.visor.frame.data.Card
import com.visor.frame.generated.FrameLayoutContract
import org.junit.Assert.assertEquals
import org.junit.Test

class CenteringTest {
  private fun card(box: FrameLayoutContract.Box) = Card(box.id, "entity", "light.${box.id}", box.x, box.y, box.w, box.h)

  @Test
  fun centersAsVisorDoes() {
    for (case in FrameLayoutContract.CENTER_CASES) {
      assertEquals(case.name, Centering.Offset(case.x, case.y), Centering.offset(case.cards.map(::card)))
    }
  }

  @Test
  fun centersARoomPackedUnderItsChip() {
    val packed = Packing.pack(listOf(Card("a", "entity", "light.a", 6, 3, 5, 2), Card("b", "entity", "light.b", 6, 5, 5, 2)))
    assertEquals(Centering.Offset(3.0, 3.5), Centering.offset(packed.first()))
  }
}
