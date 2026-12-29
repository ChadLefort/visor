package com.visor.frame.logic

import com.visor.frame.cases.Cases
import com.visor.frame.cases.numbers
import com.visor.frame.data.Layout
import com.visor.frame.data.Usage
import org.junit.Assert.assertEquals
import org.junit.Test

class ServerTextTest {
  private val cases = Cases.group("beszel")

  private fun each(kind: String) = cases.list(kind) { it }

  @Test
  fun saysSizesAndRatesAsTheSharedRulesDo() {
    for (case in each("usage")) assertEquals(case.string("text"), ServerText.usage(Usage(case.number("used"), case.number("total"))))
    for (case in each("bytes")) assertEquals(case.string("text"), ServerText.bytes(case.number("bytes")))
    for (case in each("rate")) assertEquals(case.string("text"), ServerText.rate(case.number("bytes")))
    for (case in each("niceRate")) assertEquals(case.string("text"), ServerText.rate(ServerText.niceBytes(case.number("bytes"))))
  }

  @Test
  fun tonesAMeterAsTheSharedRulesDo() {
    for (case in each("tone")) {
      val percent = case.number("percent")
      assertEquals("$percent%", case.string("tone"), ServerText.tone(percent))
    }
  }

  @Test
  fun tonesTemperaturesAsTheSharedRulesDo() {
    for (case in each("temperatureTone")) {
      val celsius = case.number("celsius")
      assertEquals("${celsius}C", case.string("tone"), ServerText.temperatureTone(celsius))
    }
    for (case in each("temperatureCeiling")) {
      assertEquals(case.number("ceiling"), ServerText.temperatureCeiling(case.numbers("values")), 0.001)
    }
  }

  @Test
  fun saysHowLongItsBeenUpAsTheSharedRulesDo() {
    for (case in each("uptime")) assertEquals(case.string("text"), ServerText.uptime(case.number("seconds")))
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
