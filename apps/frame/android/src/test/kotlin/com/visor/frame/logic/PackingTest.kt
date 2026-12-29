package com.visor.frame.logic

import com.visor.frame.cases.Cases
import com.visor.frame.cases.int
import com.visor.frame.data.Card
import com.visor.frame.data.JsonFields
import org.junit.Assert.assertEquals
import org.junit.Test

class PackingTest {
  private fun card(box: JsonFields) =
    Card(box.string("id"), "entity", "light.${box.string("id")}", box.int("x"), box.int("y"), box.int("w"), box.int("h"))

  @Test
  fun packsAsVisorDoes() {
    for (case in Cases.of("pack")) {
      assertEquals(case.string("name"), case.lists("pages", ::card), Packing.pack(case.list("cards", ::card)))
    }
  }

  @Test
  fun readsATabInReadingOrder() {
    val page = listOf(Card("b", "entity", "light.b", 6, 3, 5, 2), Card("a", "entity", "light.a", 6, 1, 5, 2), Card("c", "entity", "light.c", 0, 3, 5, 2))
    assertEquals(listOf("a", "c", "b"), Packing.readingOrder(listOf(page)).map { it.id })
  }
}
