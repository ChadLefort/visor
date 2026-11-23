package com.visor.frame.logic

import com.visor.frame.data.Entity
import com.visor.frame.data.EntityKind
import com.visor.frame.data.Event
import com.visor.frame.data.ForecastDay
import com.visor.frame.data.ForecastHour
import com.visor.frame.data.Instants
import com.visor.frame.data.Night
import com.visor.frame.data.WeatherNow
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
  /** Thursday, November 12, 2026, 7:42 AM in New York. */
  private val now = Instants.parse("2026-11-12T07:42:00", zone) ?: 0
  private fun at(hours: Double) = now + (hours * Instants.HOUR).toLong()

  @Test
  fun saysAnEventsSpanDayAndAToDosDueDay() {
    val nine = Instants.parse("2026-11-12T09:00:00", zone) ?: 0
    assertEquals("9:00 to 9:30 AM", formats.span(nine, nine + 30 * Instants.MINUTE))
    assertEquals("11:30 AM to 12:15 PM", formats.span(nine + 150 * Instants.MINUTE, nine + 195 * Instants.MINUTE))
    assertEquals("9:00 AM", formats.span(nine, null))
    assertEquals("Overdue", formats.dueIn("2026-11-09", true, now))
    assertEquals("Due tomorrow", formats.dueIn("2026-11-13", false, now))
    assertEquals("In 5 days", formats.dueIn("2026-11-17", false, now))
    assertEquals("In 3 weeks", formats.dueIn("2026-12-03", false, now))
    assertNull(formats.dueIn(null, false, now))
    assertEquals("Today", formats.dayName(nine, now))
    assertEquals("Saturday", formats.dayName(nine + 2 * Instants.DAY, now))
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
  fun saysTimesAndDatesAsTheWebPageDoes() {
    assertEquals("7:42", formats.clock(now))
    assertEquals("9:30", formats.time(at(1.8), now))
    assertEquals("6:30 PM", formats.time(Instants.parse("2026-11-12T18:30:00", zone) ?: 0, now))
    assertEquals("Thursday, November 12", formats.date(now))
    assertEquals("Tomorrow 9:00 AM", formats.whenText(Instants.parse("2026-11-13T09:00:00", zone) ?: 0, now))
    assertEquals("Sat 9:00 AM", formats.whenText(Instants.parse("2026-11-14T09:00:00", zone) ?: 0, now))
    assertEquals("Nov 20 9:00 AM", formats.whenText(Instants.parse("2026-11-20T09:00:00", zone) ?: 0, now))
    assertEquals("in 1 h 48 m", Formats.until(108 * Instants.MINUTE))
    assertEquals("in 5 m", Formats.until(5 * Instants.MINUTE))
    assertEquals("2 h ago", Formats.ago(2 * Instants.HOUR))
    assertEquals("2026-11-12", formats.dateKey(now))
    assertEquals("Overdue", formats.due("2026-11-01", true, now))
    assertEquals("Today", formats.due("2026-11-12", false, now))
    assertEquals("Tomorrow", formats.due("2026-11-13", false, now))
    assertEquals("Mon", formats.due("2026-11-16", false, now))
    // A weekday through six days out, then the date; nothing for an undated to-do.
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
  fun knowsTheNightHoursAcrossMidnight() {
    val night = Night("22:00", "07:00")
    assertTrue(Schedule.isNight(23 * 60, night))
    assertTrue(Schedule.isNight(6 * 60 + 59, night))
    assertFalse(Schedule.isNight(7 * 60, night))
    assertFalse(Schedule.isNight(12 * 60, night))
    assertTrue(Schedule.isNight(13 * 60, Night("12:00", "14:00")))
    assertFalse(Schedule.isNight(0, Night("00:00", "00:00")))
    assertFalse(Schedule.isNight(0, null))
  }

  @Test
  fun stepsTheNightClockAsTheWebPageDoes() {
    assertEquals(-22 to 9, Schedule.nightOffset(2026, 11, 12))
    assertEquals(15 to 9, Schedule.nightOffset(2027, 1, 1))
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
    // 6 AM to 6 PM, now at 7:42; the sun set at 5 PM and rose at 6:45.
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
    assertEquals("NW", WeatherText.compass(315.0))
    assertEquals("N", WeatherText.compass(350.0))
    assertEquals("E", WeatherText.compass(100.0))
    assertEquals("2, low", WeatherText.uv(2.0))
    assertEquals("6, high", WeatherText.uv(6.4))
    assertEquals("11, extreme", WeatherText.uv(11.0))
    val current = WeatherNow(48.0, "°F", "partlycloudy", 54.0, 39.0, 44.0, 62.0, 8.4, 315.0, "mph", 2.0)
    assertEquals("8 mph NW", WeatherText.wind(current))
    assertEquals("H 54° · L 39°", WeatherText.range(current.high, current.low))
    assertEquals("L 39°", WeatherText.range(null, current.low))
    assertNull(WeatherText.range(null, null))
  }

  @Test
  fun findsTheFirstLikelyRain() {
    val hours = (0 until 12).map { ForecastHour(now - 42 * Instants.MINUTE + it * Instants.HOUR, 48.0, "cloudy", listOf(10.0, 10.0, 5.0, 5.0, 0.0, 0.0, 10.0, 20.0, 40.0, 60.0, 40.0, 20.0)[it]) }
    assertEquals("Rain likely from 4 PM", WeatherText.rainHint(hours, now, formats))
    assertEquals("Rain likely now", WeatherText.rainHint(hours.map { it.copy(precipitation = 80.0) }, now, formats))
    assertNull(WeatherText.rainHint(hours.map { it.copy(precipitation = 40.0) }, now, formats))
    assertEquals(12, WeatherText.nextHours(com.visor.frame.data.Forecast(null, hours + hours.map { it.copy(at = it.at + 12 * Instants.HOUR) }, emptyList(), null, null), now).size)
  }

  @Test
  fun spansTheWeeksRange() {
    val days = listOf(ForecastDay("2026-11-12", 54.0, 39.0, "partlycloudy", 60.0), ForecastDay("2026-11-13", 61.0, 44.0, "sunny", 0.0), ForecastDay("2026-11-14", 47.0, null, "sunny", 0.0))
    val range = WeatherText.weekRange(days) ?: error("no range")
    assertEquals(39.0 to 61.0, range)
    assertEquals(0f, WeatherText.share(39.0, range))
    assertEquals(1f, WeatherText.share(61.0, range))
    assertEquals(0.5f, WeatherText.share(50.0, range))
  }

  private fun entity(kind: EntityKind, state: String, block: Entity.() -> Entity = { this }) =
    Entity("$kind.x", kind, "X", null, state, false).block()

  @Test
  fun saysEntityStates() {
    assertEquals("On, 80%", Entities.stateText(entity(EntityKind.LIGHT, "on") { copy(brightness = 80.4) }))
    assertEquals("On", Entities.stateText(entity(EntityKind.LIGHT, "on")))
    assertEquals("Off", Entities.stateText(entity(EntityKind.LIGHT, "on"), "off"))
    assertEquals("Unavailable", Entities.stateText(entity(EntityKind.SWITCH, "unavailable")))
    assertEquals("Locked", Entities.stateText(entity(EntityKind.LOCK, "locked")))
    assertEquals("Open", Entities.stateText(entity(EntityKind.BINARY_SENSOR, "on")))
    assertEquals("Playing, Morning", Entities.stateText(entity(EntityKind.MEDIA, "playing") { copy(mediaTitle = "Morning") }))
    assertEquals("21.5 °C", Entities.stateText(entity(EntityKind.SENSOR, "21.5") { copy(unit = "°C") }))
    val heat = entity(EntityKind.CLIMATE, "heat") { copy(current = 68.0, target = 70.0, hvacAction = "heating") }
    assertEquals("Heating to 70°, 68° now", Entities.climateText(heat))
    assertEquals("Idle, heat at 70°, 68° now", Entities.climateText(heat.copy(hvacAction = "idle")))
    assertEquals("Off, 68° now", Entities.climateText(heat.copy(state = "off")))
    assertEquals("Heating to 21.5°", Entities.climateText(heat.copy(current = null, target = 21.5)))
    assertEquals("1 light on", Entities.lightsOnText(listOf(entity(EntityKind.LIGHT, "on"), entity(EntityKind.LIGHT, "off"))))
    assertEquals("Heat and cool", Entities.modeLabel("heat_cool"))
    assertEquals("Fan only", Entities.modeLabel("fan_only"))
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
