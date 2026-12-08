package com.visor.frame.logic

import com.visor.frame.data.Entity
import com.visor.frame.data.EntityKind
import com.visor.frame.data.Instants
import com.visor.frame.data.Night
import com.visor.frame.generated.FrameCardRules
import com.visor.frame.generated.FrameLayoutContract
import com.visor.frame.generated.FrameWeather
import java.util.Locale
import java.util.TimeZone
import org.junit.Assert.assertEquals
import org.junit.Test

class SharedCasesTest {
  @Test
  fun tellsWhetherALightDimsAndItsColorAsTheSharedRulesDo() {
    for (case in FrameCardRules.LIGHT_CASES) {
      val kind = if (case.kind == "light") EntityKind.LIGHT else EntityKind.SWITCH
      val entity = Entity(
        "light.case", kind, "Case", null, "off", false,
        brightness = case.brightness, colorTemp = case.colorTemp, minColorTemp = case.minColorTemp, rgb = case.rgb,
        dimmable = case.dimmable,
      )
      assertEquals(case.name, case.dims, Entities.dimmable(entity))
      assertEquals(case.name, case.color, Entities.bulbColor(entity))
    }
  }

  @Test
  fun givesAFanItsSpeedButtonsAsTheSharedRulesDo() {
    for (case in FrameCardRules.FAN_SPEED_CASES) {
      val entity = Entity("fan.case", EntityKind.FAN, "Case", null, "on", false, speeds = case.speeds)
      assertEquals(case.name, case.shows, Devices.fanSpeeds(entity))
    }
  }

  @Test
  fun saysWhenAToDoIsDueAsTheSharedRulesDo() {
    val zone = TimeZone.getTimeZone("America/New_York")
    val formats = Formats(Locale.US, zone, is24 = false)
    for (case in FrameCardRules.DUE_CASES) {
      val noon = Instants.parse("${case.today}T12:00:00", zone) ?: error("Bad day ${case.today}")
      assertEquals("${case.due} on ${case.today}", case.label, formats.due(case.due, case.overdue, noon))
    }
  }

  @Test
  fun tellsTheNightHoursAsTheSharedRulesDo() {
    for (case in FrameLayoutContract.NIGHT_CASES) {
      assertEquals(case.name, case.dark, Schedule.isNight(case.minute, Night(case.start, case.end)))
    }
    assertEquals(false, Schedule.isNight(0, null))
  }

  @Test
  fun tellsNightFromTheNextSunriseAndSunsetAsTheSharedRulesDo() {
    for (case in FrameWeather.SUN_CASES) {
      assertEquals(case.name, case.down, WeatherText.down(case.sunrise, case.sunset, case.now))
    }
  }

  @Test
  fun hitsTimelineBlocksAsTheSharedRulesDo() {
    for (case in FrameCardRules.TIMELINE_HIT_CASES) {
      val blocks = case.blocks.map { Agenda.Block(it.id, it.id, it.from, it.to) }
      assertEquals(case.name, case.hit, Agenda.hitBlock(blocks, case.x, case.y, case.width, case.touchWidth, case.maxY))
    }
  }
}
