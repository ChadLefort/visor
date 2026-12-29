package com.visor.frame.logic

import com.visor.frame.cases.Cases
import com.visor.frame.cases.entity
import com.visor.frame.cases.float
import com.visor.frame.cases.int
import com.visor.frame.cases.intOrNull
import com.visor.frame.cases.ints
import com.visor.frame.cases.long
import com.visor.frame.cases.numbers
import com.visor.frame.cases.strings
import com.visor.frame.data.Camera
import com.visor.frame.data.DockFact
import com.visor.frame.data.Entity
import com.visor.frame.data.EntityKind
import com.visor.frame.data.ForecastDay
import com.visor.frame.data.ForecastHour
import com.visor.frame.data.HomeCall
import com.visor.frame.data.Instants
import com.visor.frame.data.Night
import com.visor.frame.data.Part
import com.visor.frame.data.WeatherNow
import com.visor.frame.theme.Tokens
import java.util.Locale
import java.util.TimeZone
import org.junit.Assert.assertEquals
import org.junit.Test

class SharedCasesTest {
  @Test
  fun tellsWhetherALightDimsAndItsColorAsTheSharedRulesDo() {
    for (case in Cases.of("light")) {
      val light = case.obj("light")
      val entity = light.entity(light.stringOrNull("kind")?.let(EntityKind::of) ?: EntityKind.LIGHT)
      assertEquals(case.string("name"), case.boolean("dimmable"), Entities.dimmable(entity))
      assertEquals(case.string("name"), Tokens.parse(case.string("color")), Entities.bulbColor(entity))
    }
  }

  @Test
  fun stepsALightAsTheSharedRulesDo() {
    for (case in Cases.of("lightTap")) {
      val (at, length) = case.float("at") to case.float("length")
      assertEquals("tap $at of $length", case.int("shows"), LightSteps.tap(at, length, case.ints("steps"), LightSteps.REACH))
    }
    for (case in Cases.of("lightDrag")) {
      val level = case.int("level")
      assertEquals("drag $level", case.int("shows"), LightSteps.snap(level, case.ints("steps")))
    }
    for (case in Cases.of("lightLit")) {
      val level = case.int("level")
      assertEquals("lit $level", case.intOrNull("shows"), LightSteps.lit(level, case.ints("steps")))
    }
  }

  @Test
  fun saysHomeAssistantsNamesAsTheSharedRulesDo() {
    for (case in Cases.of("humanize")) assertEquals(case.string("shows"), Entities.humanize(case.string("of")))
  }

  @Test
  fun saysWhatAThermostatIsDoingAsTheSharedRulesDo() {
    for (case in Cases.of("climate")) {
      val name = case.string("name")
      val shows = case.obj("shows")
      val entity = case.obj("climate").entity(EntityKind.CLIMATE)
      val status = Entities.climateStatus(entity)
      assertEquals(name, shows.string("icon") to shows.string("text"), status.icon to status.text)
      assertEquals(name, case.string("action"), Entities.climateAction(entity))
    }
  }

  @Test
  fun saysAnEntitysStateAsTheSharedRulesDo() {
    for (case in Cases.of("stateText")) {
      val entity = case.entity()
      assertEquals("${entity.kind} ${entity.state}", case.string("shows"), Entities.stateText(entity))
    }
  }

  @Test
  fun givesAFanItsSpeedButtonsAsTheSharedRulesDo() {
    for (case in Cases.of("fanSpeed")) {
      val shows = case.list("shows") { FanSpeed(it.int("percent"), it.string("label")) }
      assertEquals(case.string("name"), shows, Devices.fanSpeeds(case.entity(EntityKind.FAN)))
    }
  }

  @Test
  fun snapsACoversTiltAsTheSharedRulesDo() {
    for (case in Cases.of("tilt")) {
      val tilt = case.number("tilt")
      assertEquals("tilt $tilt", case.int("shows"), Devices.tiltAt(tilt))
    }
  }

  @Test
  fun saysWhenAToDoIsDueAsTheSharedRulesDo() {
    val zone = TimeZone.getTimeZone("America/New_York")
    val formats = Formats(Locale.US, zone, is24 = false)
    for (case in Cases.of("due")) {
      val (due, today, overdue) = Triple(case.stringOrNull("due"), case.string("today"), case.boolean("overdue"))
      val noon = Instants.parse("${today}T12:00:00", zone) ?: error("Bad day $today")
      assertEquals("$due on $today", case.stringOrNull("label"), formats.due(due, overdue, noon))
      assertEquals("$due on $today", case.stringOrNull("long"), formats.dueIn(due, overdue, noon))
    }
  }

  @Test
  fun saysTimesAndDaysAsTheSharedRulesDo() {
    val zone = TimeZone.getTimeZone("America/New_York")
    val formats = Formats(Locale.US, zone, is24 = false)
    fun local(text: String) = Instants.parse(text, zone) ?: error("Bad time $text")
    for (case in Cases.of("time")) {
      val at = local(case.string("at"))
      val now = local(case.string("now"))
      val said = when (val say = case.string("say")) {
        "clock" -> formats.clock(at)
        "time" -> formats.time(at, now)
        "when" -> formats.whenText(at, now)
        "since" -> formats.since(at, now)
        "moment" -> formats.moment(at, now)
        "today" -> formats.moment(at, now, today = true)
        "span" -> formats.span(at, case.stringOrNull("end")?.let(::local))
        "dayName" -> formats.dayName(at, now)
        else -> error("Unknown case $say")
      }
      assertEquals("${case.string("say")} ${case.string("at")}", case.string("text"), said)
    }
    for (case in Cases.of("duration")) {
      val ms = case.long("ms")
      val said = when (val say = case.string("say")) {
        "until" -> Formats.until(ms)
        "lasted" -> Formats.lasted(ms)
        "ago" -> Formats.ago(ms)
        else -> error("Unknown case $say")
      }
      assertEquals("${case.string("say")} $ms", case.string("text"), said)
    }
  }

  @Test
  fun saysACamerasLastRingOrMotionAsTheSharedRulesDo() {
    val zone = TimeZone.getTimeZone("America/New_York")
    val formats = Formats(Locale.US, zone, is24 = false)
    fun local(text: String) = Instants.parse(text, zone) ?: error("Bad time $text")
    for (case in Cases.of("cameraEvent")) {
      val camera = Camera("Door", null, ring = case.stringOrNull("ring")?.let(::local), motion = case.stringOrNull("motion")?.let(::local))
      assertEquals(case.string("shows"), CameraText.lastEvent(camera, local(case.string("now")), formats))
    }
    assertEquals("Nothing yet", CameraText.lastEvent(null, 0, formats))
  }

  @Test
  fun saysASensorReadingAsTheSharedRulesDo() {
    for (case in Cases.of("reading")) {
      val state = case.string("state")
      val reading = SensorText.number(state) ?: error("Not a number: $state")
      assertEquals(state, case.string("text"), SensorText.value(reading, case.stringOrNull("unit")))
    }
  }

  @Test
  fun shufflesARoundOfPhotosAsTheSharedRulesDo() {
    for (case in Cases.of("shuffle")) {
      val draws = case.numbers("draws").iterator()
      val round = PhotoOrder.round(case.int("count"), case.intOrNull("last") ?: -1, draws::next)
      assertEquals(case.string("name"), case.ints("round"), round.toList())
    }
  }

  @Test
  fun tellsTheNightHoursAsTheSharedRulesDo() {
    for (case in Cases.of("night")) {
      val night = case.obj("night").let { Night(it.string("start"), it.string("end")) }
      assertEquals(case.string("name"), case.boolean("dark"), Schedule.isNight(case.int("minute"), night))
    }
    assertEquals(false, Schedule.isNight(0, null))
  }

  @Test
  fun tellsNightFromTheNextSunriseAndSunsetAsTheSharedRulesDo() {
    for (case in Cases.of("sun")) {
      val down = WeatherText.down(case.long("sunrise"), case.long("sunset"), case.long("now"))
      assertEquals(case.string("name"), case.boolean("down"), down)
    }
  }

  @Test
  fun saysWhatAVacuumIsDoingAsTheSharedRulesDo() {
    for (case in Cases.of("vacuumStatus")) {
      val entity = case.entity(EntityKind.VACUUM)
      assertEquals("${entity.state} ${entity.battery}", case.string("shows"), Vacuums.status(entity))
    }
    for (case in Cases.of("vacuumOption")) assertEquals(case.string("shows"), Vacuums.optionLabel(case.string("of")))
    for (case in Cases.of("vacuumShownOptions")) {
      val current = case.stringOrNull("current")
      assertEquals("$current", case.strings("shows"), Vacuums.shownOptions(case.strings("options"), current))
    }
  }

  @Test
  fun saysAVacuumsUpkeepAsTheSharedRulesDo() {
    for (case in Cases.of("upkeepPart")) {
      val part = case.obj("part").let { Part("sensor.case", "Case", it.string("kind"), it.numberOrNull("hours"), it.numberOrNull("percent")) }
      assertEquals(case.boolean("due") to case.string("shows"), UpkeepText.due(part) to UpkeepText.part(part))
    }
    for (case in Cases.of("upkeepFact")) {
      val fact = DockFact("binary_sensor.case", "Case", case.boolean("on"), case.boolean("problem"))
      assertEquals(case.string("shows") to case.boolean("wants"), UpkeepText.fact(fact) to UpkeepText.wants(fact))
    }
    for (case in Cases.of("upkeepLength")) assertEquals(case.string("shows"), UpkeepText.length(case.number("of")))
    for (case in Cases.of("upkeepTotal")) assertEquals(case.string("shows"), UpkeepText.total(case.number("value"), case.stringOrNull("unit")))
    for (case in Cases.of("upkeepSpan")) assertEquals(case.string("shows"), UpkeepText.hoursSpan(case.string("from"), case.string("to")))
  }

  @Test
  fun spansASensorsGraphAsTheSharedRulesDo() {
    for (case in Cases.of("sensorScale")) {
      val name = case.string("name")
      val shows = case.obj("shows")
      val points = case.numbers("values").mapIndexed { index, value -> index.toLong() to value }
      val domain = SensorView.domain(points, SensorRange.DAY, Instants.HOUR * 24)
      assertEquals(name, shows.numbers("ticks"), domain.ticks)
      assertEquals(name, shows.number("low"), domain.low, 1e-9)
      assertEquals(name, shows.number("high"), domain.high, 1e-9)
    }
  }

  @Test
  fun saysWhenRainGetsLikelyAsTheSharedRulesDo() {
    fun at(text: String) = Instants.parse(text) ?: error("Bad time $text")
    for (case in Cases.of("rain")) {
      val hours = case.list("hours") { ForecastHour(at(it.string("at")), 48.0, "cloudy", it.numberOrNull("precipitation")) }
      val shows = case.stringOrNull("likely")?.let { if (it == "now") "Rain likely now" else "Rain likely from ${at(it)}" }
      assertEquals(case.string("name"), shows, WeatherText.rainHint(hours, at(case.string("now"))) { it.toString() })
    }
  }

  @Test
  fun saysTheWindUvAndMeasuresAsTheSharedRulesDo() {
    for (case in Cases.of("compass")) {
      val bearing = case.number("of")
      assertEquals("$bearing", case.string("shows"), WeatherText.compass(bearing))
    }
    for (case in Cases.of("wind")) {
      val (speed, bearing, unit) = Triple(case.numberOrNull("windSpeed"), case.numberOrNull("windBearing"), case.stringOrNull("windUnit"))
      val now = WeatherNow(48.0, "°F", "sunny", null, null, null, null, speed, bearing, unit, null)
      assertEquals("$speed $unit", case.stringOrNull("shows"), WeatherText.wind(now))
    }
    for (case in Cases.of("uv")) assertEquals(case.string("shows"), WeatherText.uv(case.number("of")))
    for (case in Cases.of("measure")) assertEquals(case.string("shows"), WeatherText.measure(case.number("value"), case.stringOrNull("unit")))
  }

  @Test
  fun laysEachDayOnTheWeeksBarAsTheSharedRulesDo() {
    for (case in Cases.of("week")) {
      val name = case.string("name")
      val current = case.numberOrNull("current")
      val shows = case.objOrNull("shows")
      val days = case.list("days") { ForecastDay("2026-11-12", it.number("high"), it.numberOrNull("low"), "sunny", null) }
      val range = WeatherText.weekRange(days, current)
      assertEquals(name, shows?.numbers("range"), range?.toList())
      if (shows == null || range == null) continue
      days.zip(shows.list("rows") { it }).forEach { (day, row) ->
        assertEquals(name, row.number("low"), WeatherText.share(day.low ?: day.high, range).toDouble(), 1e-6)
        assertEquals(name, row.number("high"), WeatherText.share(day.high, range).toDouble(), 1e-6)
      }
      shows.numberOrNull("now")?.let { assertEquals(name, it, WeatherText.share(current ?: error("No temperature now"), range).toDouble(), 1e-6) }
    }
  }

  @Test
  fun hitsTimelineBlocksAsTheSharedRulesDo() {
    for (case in Cases.of("timelineHit")) {
      val blocks = case.list("blocks") { Agenda.Block(it.string("id"), it.string("id"), it.float("from"), it.float("to")) }
      val hit = Agenda.hitBlock(blocks, case.float("x"), case.float("y"), case.float("width"), case.float("touchWidth"), case.float("maxY"))
      assertEquals(case.string("name"), case.stringOrNull("hit"), hit)
    }
  }

  private fun speaker(id: String, state: String = "playing", groups: Boolean = true, members: List<String> = emptyList()) = Entity(
    id, EntityKind.MEDIA, id, null, state, false,
    groupMembers = members, mediaControls = if (groups) listOf("group") else emptyList(),
  )

  @Test
  fun followsATrackAsTheSharedRulesDo() {
    val reported = 1_000_000L
    for (case in Cases.of("mediaPosition")) {
      val state = case.string("state")
      val entity = speaker("media_player.case", state).copy(
        mediaPosition = case.numberOrNull("position"), mediaPositionAt = reported, mediaDuration = case.numberOrNull("duration"),
      )
      val position = Speakers.position(entity, state, reported + case.long("sinceMs"))
      assertEquals(case.string("name"), case.numberOrNull("shows"), position)
    }
    for (case in Cases.of("trackTime")) assertEquals(case.string("shows"), Speakers.time(case.number("seconds")))
  }

  @Test
  fun saysWhereASpeakerPlaysFromAsTheSharedRulesDo() {
    for (case in Cases.of("mediaLine")) {
      val state = case.string("state")
      val entity = speaker("media_player.case", state).copy(mediaSource = case.stringOrNull("source"))
      assertEquals(case.string("shows"), Speakers.line(case.stringOrNull("room"), entity, state))
    }
  }

  @Test
  fun groupsSpeakersAsTheSharedRulesDo() {
    for (case in Cases.of("playOn")) {
      val pinned = case.list("speakers") { speaker(it.string("id"), groups = it.boolean("groups"), members = it.strings("members")) }
      val playing = pinned.first { it.id == case.string("speaker") }
      val shows = case.list("shows") { it.string("id") to it.boolean("on") }
      assertEquals(case.string("name"), shows, Speakers.playOn(playing, pinned).map { it.first.id to it.second })
    }
    for (case in Cases.of("groupCall")) {
      val shows = case.obj("shows").let { HomeCall(it.string("entity"), it.string("service"), members = it.objOrNull("data")?.strings("members")) }
      assertEquals(shows, Speakers.groupCall(speaker(case.string("speaker")), speaker(case.string("other")), case.boolean("on")))
    }
  }
}
