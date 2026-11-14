package com.visor.frame.logic

import com.visor.frame.data.Layout
import com.visor.frame.data.Usage
import org.junit.Assert.assertEquals
import org.junit.Test

class ServerTextTest {
  private val gib = 1024.0 * 1024 * 1024

  @Test
  fun saysSizesAsTheWebFrameDoes() {
    assertEquals("11.5 of 16 GB", ServerText.usage(Usage(11.5 * gib, 16 * gib)))
    assertEquals("205 of 254 GB", ServerText.usage(Usage(205.4 * gib, 254 * gib)))
    assertEquals("0.9 of 1.9 TB", ServerText.usage(Usage(900 * gib, 1900 * gib)))
    assertEquals("307 of 430 MB", ServerText.usage(Usage(0.3 * gib, 0.42 * gib)))
    assertEquals("1 KB", ServerText.bytes(1000.0))
    assertEquals("0 B", ServerText.bytes(0.0))
    assertEquals("1.4 MB/s", ServerText.rate(1.4 * 1024 * 1024))
    assertEquals("2 MB/s", ServerText.rate(ServerText.niceBytes(1.4 * 1024 * 1024)))
  }

  @Test
  fun turnsYellowAt80AndRedAt90() {
    assertEquals(listOf("normal", "warning", "warning", "danger"), listOf(79.9, 80.0, 89.9, 90.0).map(ServerText::tone))
  }

  @Test
  fun saysHowLongItsBeenUp() {
    assertEquals("Up 41 days", ServerText.uptime(41 * 86_400.0 + 5))
    assertEquals("Up 1 day", ServerText.uptime(86_400.0))
    assertEquals("Up 2 hours", ServerText.uptime(7200.0))
  }

  @Test
  fun aServerCardNeedsItsSystem() {
    val layout = Layout.parse(
      """{"tabs":[{"id":"servers","title":"Servers","areaChips":false,"pages":[{"cards":[
        {"id":"atlas","kind":"server","system":"atlas","x":0,"y":1,"w":5,"h":4},
        {"id":"none","kind":"server","x":5,"y":1,"w":5,"h":4},
        {"id":"busy","kind":"containers","system":"atlas","x":10,"y":1,"w":5,"h":4}
      ]}]}]}""",
    )!!
    assertEquals(listOf("atlas" to "atlas", "busy" to null), layout.tabs[0].cards.map { it.id to it.system })
  }
}
