package com.visor.frame.logic

import com.visor.frame.data.Layout
import com.visor.frame.data.TemperatureReading
import com.visor.frame.data.Usage
import com.visor.frame.generated.FrameServerText
import org.junit.Assert.assertEquals
import org.junit.Test

class ServerTextTest {
  @Test
  fun saysSizesAndRatesAsTheSharedRulesDo() {
    for (case in FrameServerText.USAGE_CASES) assertEquals(case.text, ServerText.usage(Usage(case.used, case.total)))
    for (case in FrameServerText.BYTES_CASES) assertEquals(case.text, ServerText.bytes(case.bytes))
    for (case in FrameServerText.RATE_CASES) assertEquals(case.text, ServerText.rate(case.bytes))
    for (case in FrameServerText.NICE_RATE_CASES) assertEquals(case.text, ServerText.rate(ServerText.niceBytes(case.bytes)))
  }

  @Test
  fun tonesAMeterAsTheSharedRulesDo() {
    for (case in FrameServerText.TONE_CASES) assertEquals("${case.percent}%", case.tone, ServerText.tone(case.percent))
  }

  @Test
  fun tonesTemperaturesAndGroupsSensorsAsTheSharedRulesDo() {
    for (case in FrameServerText.TEMP_TONE_CASES) {
      assertEquals("${case.celsius}C", case.tone, ServerText.temperatureTone(case.celsius))
    }
    for (case in FrameServerText.TEMP_CEILING_CASES) {
      assertEquals(case.ceiling, ServerText.temperatureCeiling(case.values), 0.001)
    }
    for (case in FrameServerText.THERMAL_ZONE_CASES) {
      val summary = ServerText.summarizeTemperatures(case.sensors.map { TemperatureReading(it.name, it.celsius) })
      assertEquals(case.name, case.grouped, summary.grouped)
      assertEquals(case.name, case.total, summary.total)
      assertEquals(
        case.name,
        case.zones.map { ThermalZone(it.name, it.peak, it.min, it.count, it.detail) },
        summary.zones,
      )
    }
  }

  @Test
  fun saysHowLongItsBeenUpAsTheSharedRulesDo() {
    for (case in FrameServerText.UPTIME_CASES) assertEquals(case.text, ServerText.uptime(case.seconds))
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
