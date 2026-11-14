package com.visor.frame.data

import com.visor.frame.generated.FrameLayoutContract
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LayoutTest {
  @Test
  fun readsTabsOfCardsOnTheGrid() {
    val layout = Layout.parse(
      """{"scale":"compact","photoFit":"fill","later":1,
        "tabs":[{"id":"home","title":"Home","areaChips":true,"pages":[{"cards":[
          {"id":"t","kind":"entity","entity":"climate.thermostat","x":0,"y":1,"w":6,"h":9},
          {"id":"door","kind":"camera","entity":"camera.front_door_doorbell","x":6,"y":1,"w":6,"h":4,"extra":true}]}]},
          {"id":"tab-1","title":"Mine","areaChips":false,"center":true,"pages":[{"cards":[]}]}],
        "idle":[{"id":"c","kind":"clock","x":0,"y":7,"w":5,"h":3},{"id":"h","kind":"weather-hourly","x":0,"y":0,"w":4,"h":2}]}""",
    ) ?: error("unparsed")
    assertEquals(0.85f, layout.scale)
    assertEquals(true, layout.fill)
    assertEquals(listOf("home", "tab-1"), layout.tabs.map { it.id })
    assertEquals(true, layout.tabs[0].areaChips)
    // Centering is optional: unset, as older layouts have it, is off.
    assertEquals(listOf(false, true), layout.tabs.map { it.center })
    assertEquals(Card("t", "entity", "climate.thermostat", 0, 1, 6, 9), layout.tabs[0].cards[0])
    assertEquals("camera.front_door_doorbell", layout.tabs[0].cards[1].entity)
    // Only clock, weather-now, events, todos and needs sit over the photos.
    assertEquals(listOf("c"), layout.idle.map { it.id })
    assertTrue(layout.sent)
  }

  @Test
  fun pullsCardsInsideTheGridAndDropsWhatItCannotUse() {
    val cards = Layout.cards(
      org.json.JSONArray(
        """[{"id":"a","kind":"needs","x":14,"y":0,"w":4,"h":3},
           {"id":"b","kind":"events","x":15,"y":1,"w":1,"h":1},
           {"id":"c","kind":"garden","x":0,"y":5,"w":2,"h":2},
           {"id":"d","kind":"entity","x":0,"y":5,"w":2,"h":2},
           {"id":"a","kind":"todos","x":0,"y":8,"w":2,"h":2},
           {"id":"e","kind":"todos","x":0,"y":8,"w":2.5,"h":2},
           {"id":"f","kind":"todos","x":0,"y":8,"w":20,"h":20}]""",
      ),
      minRow = 1,
    )
    // Off the right edge and into the header: pulled to x 12, y 1. Overlapping ones go.
    assertEquals(Card("a", "needs", null, 12, 1, 4, 3), cards[0])
    assertEquals(listOf("a"), cards.map { it.id })
    // Too big for the grid: as big as it can be, under the header.
    val big = Layout.cards(org.json.JSONArray("""[{"id":"f","kind":"todos","x":3,"y":8,"w":20,"h":20}]"""), minRow = 1)
    assertEquals(listOf(Card("f", "todos", null, 0, 1, 16, 9)), big)
  }

  @Test
  fun keepsToTheSharedLimitsOnTabsCardsAndTitles() {
    val long = "x".repeat(FrameLayoutContract.TITLE_MAX + 10)
    val page = JSONObject().put("cards", JSONArray())
    val tabs = JSONArray((0..FrameLayoutContract.TABS_MAX).map { JSONObject().put("id", "t$it").put("title", long).put("areaChips", false).put("pages", JSONArray().put(page)) })
    val layout = Layout.parse(JSONObject().put("tabs", tabs).toString()) ?: error("unparsed")
    assertEquals(FrameLayoutContract.TABS_MAX, layout.tabs.size)
    assertEquals(FrameLayoutContract.TITLE_MAX, layout.tabs[0].title.length)
    // One-cell clocks, side by side under the header: more than a page holds.
    val clocks = (0 until FrameLayoutContract.PAGE_CARDS_MAX + 8).map {
      JSONObject().put("id", "c$it").put("kind", "clock").put("x", it % Grid.COLUMNS).put("y", 1 + it / Grid.COLUMNS).put("w", 1).put("h", 1).put("title", long)
    }
    val cards = Layout.cards(JSONArray(clocks), minRow = 1)
    assertEquals(FrameLayoutContract.PAGE_CARDS_MAX, cards.size)
    assertEquals(FrameLayoutContract.TITLE_MAX, cards[0].title?.length)
  }

  @Test
  fun standsInWithTodaysScreensUntilVisorSendsALayout() {
    assertNull(Layout.parse("""{"tabs":[]}"""))
    assertNull(Layout.parse("not json"))
    // Visor's default, `DEFAULT_FRAME_LAYOUT`: Today, an empty Home for the owner to fill, and Weather.
    val tabs = Layout.DEFAULT_TABS
    assertEquals(listOf("today", "home", "weather"), tabs.map { it.id })
    assertEquals(listOf("events", "weather-now", "needs", "todos", "working"), tabs[0].cards.map { it.kind })
    assertTrue(tabs[1].cards.isEmpty())
    assertTrue(tabs[1].areaChips)
    // Nothing overlaps, and nothing sits in the header.
    for (tab in tabs) {
      for ((i, a) in tab.cards.withIndex()) for (b in tab.cards.drop(i + 1)) assertTrue(!a.overlaps(b))
      assertTrue(tab.cards.all { it.y >= 1 && it.y + it.h <= Grid.ROWS })
    }
    assertEquals(listOf("clock", "events"), Layout().idle.map { it.kind })
  }

  @Test
  fun readsTheSensorHistory() {
    val history = History.parse(
      """{"sensor.temp":{"unit":"°F","points":[[1794470400,70.9],[1794466800,71.1],["x",1],[1794474000,71.7]]},"sensor.bad":{"unit":"%"}}""",
    ) ?: error("unparsed")
    assertEquals(listOf(1794466800000L, 1794470400000L, 1794474000000L), history["sensor.temp"]?.points?.map { it.first })
    assertEquals("°F", history["sensor.temp"]?.unit)
    assertNull(history["sensor.bad"])
    assertNull(History.parse("[]"))
  }

  @Test
  fun readsTheOwnersTitlesIconsStepsAndButtons() {
    val layout = Layout.parse(
      """{"scale":"standard","tabs":[{"id":"home","title":"Home","icon":"house","areaChips":false,"pages":[{"cards":[
        {"id":"a","kind":"entity","entity":"light.desk","x":0,"y":1,"w":4,"h":2,"title":"  Desk lamp  ","icon":"lamp-desk","steps":[5,20,30,60,90]},
        {"id":"b","kind":"entity","entity":"light.hall","x":4,"y":1,"w":4,"h":2,"title":"","icon":"not-an-icon","steps":[10,30]},
        {"id":"c","kind":"todos","x":8,"y":1,"w":4,"h":4,"title":"Chores","icon":"list-checks"},
        {"id":"d","kind":"entity","entity":"vacuum.doretta","x":12,"y":1,"w":4,"h":2,"controls":true}]}]},
        {"id":"tab-1","title":"Day","icon":"no-such-icon","areaChips":false,"pages":[{"cards":[]}]}]}""",
    )!!
    val (desk, hall, chores, doretta) = layout.tabs[0].cards
    assertEquals("Desk lamp", desk.title)
    assertEquals("lamp-desk", desk.icon)
    assertEquals(listOf(5, 20, 30, 60, 90), desk.steps)
    // A blank title, an unknown icon and steps that aren't five are left out, not the card.
    assertNull(hall.title)
    assertNull(hall.icon)
    assertNull(hall.steps)
    assertEquals("Chores" to "list-checks", chores.title to chores.icon)
    // A vacuum's buttons instead of its routines; unset, its routines.
    assertEquals(true to false, doretta.controls to desk.controls)
    assertEquals("house", layout.tabs[0].icon)
    assertNull(layout.tabs[1].icon)
  }

  @Test
  fun readsATabsPages() {
    val layout = Layout.parse(
      """{"tabs":[{"id":"home","title":"Home","areaChips":true,"pages":[
        {"cards":[{"id":"a","kind":"clock","x":0,"y":1,"w":5,"h":3}]},
        "not a page",
        {"cards":[{"id":"b","kind":"todos","x":0,"y":1,"w":5,"h":6}]},
        {"cards":[]},{"cards":[]},{"cards":[]},{"cards":[]}]},
        {"id":"day","title":"Day","areaChips":false,"cards":[{"id":"c","kind":"events","x":0,"y":1,"w":5,"h":4}]}]}""",
    )!!
    // `{ cards }` pages, at most FRAME_PAGES_MAX (5); one that isn't an object is left out.
    assertEquals(listOf(listOf("a"), listOf("b"), emptyList(), emptyList(), emptyList()), layout.tabs[0].pages.map { page -> page.map { it.id } })
    assertEquals(listOf("a", "b"), layout.tabs[0].cards.map { it.id })
    // `cards` on a tab is gone from the contract: such a tab has one empty page.
    assertEquals(listOf(emptyList<String>()), layout.tabs[1].pages.map { page -> page.map { it.id } })
  }
}
