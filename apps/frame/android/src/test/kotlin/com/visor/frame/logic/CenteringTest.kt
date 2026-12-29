package com.visor.frame.logic

import com.visor.frame.cases.Cases
import com.visor.frame.cases.int
import com.visor.frame.data.Card
import com.visor.frame.data.JsonFields
import org.junit.Assert.assertEquals
import org.junit.Test

class CenteringTest {
  private fun card(box: JsonFields) =
    Card(box.string("id"), "entity", "light.${box.string("id")}", box.int("x"), box.int("y"), box.int("w"), box.int("h"))

  @Test
  fun centersAsVisorDoes() {
    for (case in Cases.of("center")) {
      val offset = case.obj("offset")
      assertEquals(
        case.string("name"),
        Centering.Offset(offset.number("x"), offset.number("y")),
        Centering.offset(case.list("cards", ::card)),
      )
    }
  }

  @Test
  fun centersARoomPackedUnderItsChip() {
    val packed = Packing.pack(listOf(Card("a", "entity", "light.a", 6, 3, 5, 2), Card("b", "entity", "light.b", 6, 5, 5, 2)))
    assertEquals(Centering.Offset(3.0, 3.5), Centering.offset(packed.first()))
  }
}
