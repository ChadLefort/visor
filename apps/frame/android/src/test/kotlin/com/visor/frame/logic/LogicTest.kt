package com.visor.frame.logic

import com.visor.frame.data.Entity
import com.visor.frame.data.EntityKind
import com.visor.frame.data.Event
import com.visor.frame.data.ForecastHour
import com.visor.frame.data.Instants
import com.visor.frame.data.WeatherNow
import com.visor.frame.generated.FrameLayoutContract
import java.util.Locale
import java.util.TimeZone
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LogicTest {
  private val zone = TimeZone.getTimeZone("America/New_York")
  private val formats = Formats(Locale.US, zone, is24 = false)
  private val now = Instants.parse("2026-11-12T07:42:00", zone) ?: 0
  private fun at(hours: Double) = now + (hours * Instants.HOUR).toLong()

  @Test
  fun saysWhenAToDoIsDue() {
    assertEquals("Overdue", formats.dueIn("2026-11-09", true, now))
    assertEquals("Due tomorrow", formats.dueIn("2026-11-13", false, now))
    assertEquals("In 5 days", formats.dueIn("2026-11-17", false, now))
    assertEquals("In 3 weeks", formats.dueIn("2026-12-03", false, now))
    assertNull(formats.dueIn(null, false, now))
  }

  @Test
  fun listsEveryWeatherReadingTheFullWeatherShows() {
    assertEquals("30.12 inHg", WeatherText.measure(30.123, "inHg"))
    assertEquals("10 mi", WeatherText.measure(10.0, "mi"))
    val current = WeatherNow(48.0, "°F", "sunny", 54.0, 39.0, 44.0, 62.0, 8.0, 315.0, "mph", 2.0, dewPoint = 36.0, pressure = 30.1, pressureUnit = "inHg")
    assertEquals(
      listOf("Wind" to "8 mph NW", "Humidity" to "62%", "UV index" to "2, low", "Dew point" to "36°", "Pressure" to "30.1 inHg"),
      WeatherText.details(current).map { it.second to it.third },
    )
  }

  @Test
  fun saysDatesAndHours() {
    assertEquals("Thursday, November 12", formats.date(now))
    assertEquals("2026-11-12", formats.dateKey(now))
    assertEquals("Overdue", formats.due("2026-11-01", true, now))
    assertEquals("Today", formats.due("2026-11-12", false, now))
    assertEquals("Tomorrow", formats.due("2026-11-13", false, now))
    assertEquals("Mon", formats.due("2026-11-16", false, now))
    assertEquals("Wed", formats.due("2026-11-18", false, now))
    assertEquals("Nov 19", formats.due("2026-11-19", false, now))
    assertEquals("Nov 30", formats.due("2026-11-30", false, now))
    assertEquals(null, formats.due(null, false, now))
    assertEquals(null, formats.due("someday", false, now))
    assertEquals("4 PM", formats.hour(Instants.parse("2026-11-12T16:00:00", zone) ?: 0))
    assertEquals("19:42", Formats(Locale.US, zone, is24 = true).clock(at(12.0)))
  }

  @Test
  fun followsANewTimeZoneAndClock() {
    val local = Formats(Locale.US, zone, is24 = false)
    assertEquals("7:42", local.clock(now))
    assertTrue(local.update(TimeZone.getTimeZone("Europe/London"), Locale.US, is24 = true))
    assertEquals("12:42", local.clock(now))
    assertFalse(local.update(TimeZone.getTimeZone("Europe/London"), Locale.US, is24 = true))
    assertEquals("Severe weather", WeatherText.label("exceptional"))
    assertTrue(com.visor.frame.generated.FrameGlyphs.SHAPES.containsKey(WeatherText.icon("exceptional")))
  }

  @Test
  fun stepsTheNightClockAsTheSharedRulesDo() {
    for (case in FrameLayoutContract.NIGHT_OFFSET_CASES) {
      assertEquals("${case.year}-${case.month}-${case.day}", case.x to case.y, Schedule.nightOffset(case.year, case.month, case.day))
    }
  }

  @Test
  fun reloadsAtTheNextThreeAm() {
    assertEquals(Instants.parse("2026-11-13T03:00:00", zone), Schedule.nextReload(now, formats))
    val early = Instants.parse("2026-11-12T01:00:00", zone) ?: 0
    assertEquals(Instants.parse("2026-11-12T03:00:00", zone), Schedule.nextReload(early, formats))
  }

  @Test
  fun ordersTodaysEvents() {
    val events = listOf(
      Event("all", "Holiday", now - Instants.HOUR, null, true),
      Event("later", "Dentist", at(4.3), at(5.0), false),
      Event("done", "Breakfast", at(-2.0), at(-1.0), false),
      Event("soon", "Standup", at(1.8), at(2.0), false),
    )
    assertEquals(listOf("soon", "later", "all"), Agenda.todaysEvents(events, now).map { it.id })
    assertTrue(Agenda.startsSoon(events[3], now))
    assertFalse(Agenda.startsSoon(events[1], now))
  }

  @Test
  fun drawsTheRestOfTheDayAsALine() {
    val events = listOf(
      Event("all", "Holiday", now - Instants.HOUR, null, true),
      Event("later", "Dentist", at(4.3), at(5.0), false),
      Event("done", "Breakfast", at(-2.0), at(-1.0), false),
      Event("soon", "Standup", at(1.8), at(2.0), false),
    )
    val (next, after, allDay) = Agenda.nextUp(events, now)
    assertEquals(listOf("soon", "later", "all"), listOf(next?.id, after?.id) + allDay.map { it.id })
    val line = Agenda.dayLine(events, now, Instants.parse("2026-11-13T06:45:00", zone), Instants.parse("2026-11-12T17:00:00", zone), formats)
    assertEquals(1.7f / 12, line.now, 0.001f)
    assertEquals(listOf("done", "soon", "later"), line.blocks.map { it.id })
    assertEquals(3.5f / 12, line.blocks[1].from, 0.001f)
    assertEquals(listOf("8 AM", "10 AM", "12 PM", "2 PM", "4 PM"), line.hours.map { it.second })
    assertEquals(listOf(0f, 0.0625f, 0.9166f, 1f), line.nights.flatMap { listOf(it.from, it.to) }.map { (it * 10000).toInt() / 10000f })
    assertEquals(11f / 12, line.dusk ?: 0f, 0.001f)
    assertEquals(emptyList<Agenda.Span>(), Agenda.dayLine(events, now, null, null, formats).nights)
  }

  @Test
  fun saysWhenAToDoIsDueUnderItsTitle() {
    assertEquals("Tomorrow", formats.dueLine("2026-11-13", false, now))
    assertEquals("Saturday", formats.dueLine("2026-11-14", false, now))
    assertEquals("Fri, Nov 27 · in 2 weeks", formats.dueLine("2026-11-27", false, now))
    assertEquals("Overdue", formats.dueLine("2026-11-01", true, now))
    assertNull(formats.dueLine(null, false, now))
  }

  @Test
  fun saysTheWeather() {
    assertEquals("Partly cloudy", WeatherText.label("partlycloudy"))
    assertEquals("cloud-sun", WeatherText.icon("partlycloudy"))
    assertEquals("Weather", WeatherText.label("meteor-shower"))
    val current = WeatherNow(48.0, "°F", "partlycloudy", 54.0, 39.0, 44.0, 62.0, 8.4, 315.0, "mph", 2.0)
    assertEquals("H 54° · L 39°", WeatherText.range(current.high, current.low))
    assertEquals("L 39°", WeatherText.range(null, current.low))
    assertNull(WeatherText.range(null, null))
  }

  @Test
  fun takesTheNextTwelveHours() {
    val hours = (0 until 24).map { ForecastHour(now - 42 * Instants.MINUTE + it * Instants.HOUR, 48.0, "cloudy", null) }
    val next = WeatherText.nextHours(com.visor.frame.data.Forecast(null, hours, emptyList(), null, null), now)
    assertEquals(hours.take(12), next)
  }

  private fun entity(kind: EntityKind, state: String, block: Entity.() -> Entity = { this }) =
    Entity("$kind.x", kind, "X", null, state, false).block()

  @Test
  fun saysEntityStates() {
    assertEquals("Off", Entities.stateText(entity(EntityKind.LIGHT, "on"), "off"))
    val heat = entity(EntityKind.CLIMATE, "heat") { copy(current = 68.0, target = 70.0, hvacAction = "heating") }
    assertEquals("Heating to 70°, 68° now", Entities.climateText(heat))
    assertEquals("Idle, heat at 70°, 68° now", Entities.climateText(heat.copy(hvacAction = "idle")))
    assertEquals("Off, 68° now", Entities.climateText(heat.copy(state = "off")))
    assertEquals("Heating to 21.5°", Entities.climateText(heat.copy(current = null, target = 21.5)))
  }

  @Test
  fun drivesLightsLocksAndCovers() {
    val light = entity(EntityKind.LIGHT, "on") { copy(colorTemp = 2300.0, minColorTemp = 2200.0, maxColorTemp = 4500.0) }
    assertEquals(listOf(2200, 2700, 4000), Entities.whitesFor(light).map { it.kelvin })
    assertEquals(Entities.WHITES[0].color, Entities.bulbColor(light))
    assertEquals(0xffff8000.toInt(), Entities.bulbColor(light.copy(rgb = listOf(255.0, 128.0, 0.0))))
    assertEquals("unlock", Entities.lockCall(entity(EntityKind.LOCK, "locked"))?.service)
    assertEquals("lock", Entities.lockCall(entity(EntityKind.LOCK, "unlocked"))?.service)
    // A cover never picks its call from its state, which may be only a guess: its buttons do.
    assertNull(Entities.lockCall(entity(EntityKind.COVER, "open")))
    assertNull(Entities.lockCall(entity(EntityKind.COVER, "closed")))
    assertNull(Entities.lockCall(light))
  }

  @Test
  fun saysHowLongAStateHasLastedAndWhatASheetOffers() {
    val coffee = Entity("switch.coffee", EntityKind.SWITCH, "Coffee", null, "on", false, since = now - 12 * Instants.MINUTE)
    assertEquals("On for 12 m", Entities.lastedSince(coffee, "on", now, formats))
    assertNull(Entities.lastedSince(coffee, "unavailable", now, formats))
    assertNull(Entities.lastedSince(coffee.copy(since = null), "on", now, formats))
    val chell = Entity("person.resident", EntityKind.PERSON, "Chell", null, "home", false, since = now - 150 * Instants.MINUTE)
    assertEquals("Home since 5:12 AM", Entities.lastedSince(chell, "home", now, formats))
    assertEquals("Away", Entities.stateText(chell, "not_home"))
    assertEquals("Work", Entities.stateText(chell, "Work"))

    assertEquals("1.2 kW", Entities.powerText(com.visor.frame.data.Power(1200.0, "W")))
    assertEquals("4.3 W", Entities.powerText(com.visor.frame.data.Power(4.25, "W")))
    assertEquals("5 W", Entities.powerText(com.visor.frame.data.Power(5.0, "W")))

    val alarm = Entity("alarm_control_panel.home", EntityKind.ALARM, "Alarm", null, "disarmed", true, code = "number")
    assertFalse(Entities.isArmed(alarm))
    assertTrue(Entities.isArmed(alarm.copy(state = "armed_night")))
    assertNull(Entities.codeFor(alarm, arming = true))
    assertEquals("number", Entities.codeFor(alarm, arming = false))
    assertEquals("number", Entities.codeFor(alarm.copy(codeToArm = true), arming = true))

    assertTrue(Entities.hasSheet(alarm))
    assertTrue(Entities.hasSheet(Entity("cover.garage", EntityKind.COVER, "Garage", null, "closed", true)))
    assertFalse(Entities.hasSheet(Entity("cover.desk", EntityKind.COVER, "Desk", null, "closed", false)))
    assertFalse(Entities.hasSheet(Entity("light.porch", EntityKind.LIGHT, "Porch", null, "off", false)))
  }
}
