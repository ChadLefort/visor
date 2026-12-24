package com.visor.frame.logic

import com.visor.frame.data.Camera
import com.visor.frame.data.DockFact
import com.visor.frame.data.Entity
import com.visor.frame.data.EntityKind
import com.visor.frame.data.ForecastDay
import com.visor.frame.data.ForecastHour
import com.visor.frame.data.Instants
import com.visor.frame.data.Night
import com.visor.frame.data.Part
import com.visor.frame.data.WeatherNow
import com.visor.frame.generated.FrameCardRules
import com.visor.frame.generated.FrameLayoutContract
import com.visor.frame.generated.FrameMediaCases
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
  fun stepsALightAsTheSharedRulesDo() {
    for (case in FrameCardRules.LIGHT_TAP_CASES) {
      assertEquals("tap ${case.at} of ${case.length}", case.shows, LightSteps.tap(case.at, case.length, case.steps, LightSteps.REACH))
    }
    for (case in FrameCardRules.LIGHT_DRAG_CASES) assertEquals("drag ${case.level}", case.shows, LightSteps.snap(case.level, case.steps))
    for (case in FrameCardRules.LIGHT_LIT_CASES) assertEquals("lit ${case.level}", case.shows, LightSteps.lit(case.level, case.steps))
  }

  @Test
  fun saysHomeAssistantsNamesAsTheSharedRulesDo() {
    for ((name, shows) in FrameCardRules.HUMANIZE_CASES) assertEquals(name, shows, Entities.humanize(name))
  }

  @Test
  fun saysWhatAThermostatIsDoingAsTheSharedRulesDo() {
    for (case in FrameCardRules.CLIMATE_CASES) {
      val entity = Entity("climate.case", EntityKind.CLIMATE, "Case", null, case.state, false, target = case.target, hvacAction = case.hvacAction)
      val status = Entities.climateStatus(entity)
      assertEquals(case.name, case.icon to case.text, status.icon to status.text)
      assertEquals(case.name, case.action, Entities.climateAction(entity))
    }
  }

  @Test
  fun saysAnEntitysStateAsTheSharedRulesDo() {
    for (case in FrameCardRules.STATE_TEXT_CASES) {
      val kind = EntityKind.of(case.kind) ?: error("Unknown kind ${case.kind}")
      val entity = Entity(
        "${case.kind}.case", kind, "Case", null, case.state, false,
        unit = case.unit, brightness = case.brightness, mediaTitle = case.mediaTitle,
        hvacAction = case.hvacAction, target = case.target,
      )
      assertEquals("${case.kind} ${case.state}", case.shows, Entities.stateText(entity))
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
  fun snapsACoversTiltAsTheSharedRulesDo() {
    for (case in FrameCardRules.TILT_CASES) assertEquals("tilt ${case.tilt}", case.shows, Devices.tiltAt(case.tilt))
  }

  @Test
  fun saysWhenAToDoIsDueAsTheSharedRulesDo() {
    val zone = TimeZone.getTimeZone("America/New_York")
    val formats = Formats(Locale.US, zone, is24 = false)
    for (case in FrameCardRules.DUE_CASES) {
      val noon = Instants.parse("${case.today}T12:00:00", zone) ?: error("Bad day ${case.today}")
      assertEquals("${case.due} on ${case.today}", case.label, formats.due(case.due, case.overdue, noon))
      assertEquals("${case.due} on ${case.today}", case.long, formats.dueIn(case.due, case.overdue, noon))
    }
  }

  @Test
  fun saysTimesAndDaysAsTheSharedRulesDo() {
    val zone = TimeZone.getTimeZone("America/New_York")
    val formats = Formats(Locale.US, zone, is24 = false)
    fun local(text: String) = Instants.parse(text, zone) ?: error("Bad time $text")
    for (case in FrameCardRules.TIME_CASES) {
      val at = local(case.at)
      val now = local(case.now)
      val said = when (case.say) {
        "clock" -> formats.clock(at)
        "time" -> formats.time(at, now)
        "when" -> formats.whenText(at, now)
        "since" -> formats.since(at, now)
        "moment" -> formats.moment(at, now)
        "today" -> formats.moment(at, now, today = true)
        "span" -> formats.span(at, case.end?.let(::local))
        "dayName" -> formats.dayName(at, now)
        else -> error("Unknown case ${case.say}")
      }
      assertEquals("${case.say} ${case.at}", case.text, said)
    }
    for (case in FrameCardRules.DURATION_CASES) {
      val said = when (case.say) {
        "until" -> Formats.until(case.ms)
        "lasted" -> Formats.lasted(case.ms)
        "ago" -> Formats.ago(case.ms)
        else -> error("Unknown case ${case.say}")
      }
      assertEquals("${case.say} ${case.ms}", case.text, said)
    }
  }

  @Test
  fun saysACamerasLastRingOrMotionAsTheSharedRulesDo() {
    val zone = TimeZone.getTimeZone("America/New_York")
    val formats = Formats(Locale.US, zone, is24 = false)
    fun local(text: String) = Instants.parse(text, zone) ?: error("Bad time $text")
    for (case in FrameCardRules.CAMERA_EVENT_CASES) {
      val camera = Camera("Door", null, ring = case.ring?.let(::local), motion = case.motion?.let(::local))
      assertEquals(case.shows, case.shows, CameraText.lastEvent(camera, local(case.now), formats))
    }
    assertEquals("Nothing yet", CameraText.lastEvent(null, 0, formats))
  }

  @Test
  fun saysASensorReadingAsTheSharedRulesDo() {
    for (case in FrameCardRules.READING_CASES) {
      val reading = SensorText.number(case.state) ?: error("Not a number: ${case.state}")
      assertEquals(case.state, case.text, SensorText.value(reading, case.unit))
    }
  }

  @Test
  fun shufflesARoundOfPhotosAsTheSharedRulesDo() {
    for (case in FrameLayoutContract.SHUFFLE_CASES) {
      val draws = case.draws.iterator()
      assertEquals(case.name, case.round, PhotoOrder.round(case.count, case.last ?: -1, draws::next).toList())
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
  fun saysWhatAVacuumIsDoingAsTheSharedRulesDo() {
    for (case in FrameCardRules.VACUUM_STATUS_CASES) {
      val entity = Entity("vacuum.case", EntityKind.VACUUM, "Case", null, case.state, false, battery = case.battery)
      assertEquals("${case.state} ${case.battery}", case.shows, Vacuums.status(entity))
    }
    for ((option, shows) in FrameCardRules.VACUUM_OPTION_CASES) assertEquals(option, shows, Vacuums.optionLabel(option))
    for (case in FrameCardRules.VACUUM_SHOWN_OPTIONS_CASES) {
      assertEquals("${case.current}", case.shows, Vacuums.shownOptions(case.options, case.current))
    }
  }

  @Test
  fun saysAVacuumsUpkeepAsTheSharedRulesDo() {
    for (case in FrameCardRules.UPKEEP_PART_CASES) {
      val part = Part("sensor.case", "Case", case.kind, case.hours, case.percent)
      assertEquals(case.shows, case.due to case.shows, UpkeepText.due(part) to UpkeepText.part(part))
    }
    for (case in FrameCardRules.UPKEEP_FACT_CASES) {
      val fact = DockFact("binary_sensor.case", "Case", case.on, case.problem)
      assertEquals(case.shows, case.shows to case.wants, UpkeepText.fact(fact) to UpkeepText.wants(fact))
    }
    for ((minutes, shows) in FrameCardRules.UPKEEP_LENGTH_CASES) assertEquals(shows, UpkeepText.length(minutes))
    for (case in FrameCardRules.UPKEEP_TOTAL_CASES) assertEquals(case.shows, UpkeepText.total(case.value, case.unit))
    for (case in FrameCardRules.UPKEEP_SPAN_CASES) assertEquals(case.shows, UpkeepText.hoursSpan(case.from, case.to))
  }

  @Test
  fun spansASensorsGraphAsTheSharedRulesDo() {
    for (case in FrameCardRules.SENSOR_SCALE_CASES) {
      val points = case.values.mapIndexed { index, value -> index.toLong() to value }
      val domain = SensorView.domain(points, SensorRange.DAY, Instants.HOUR * 24)
      assertEquals(case.name, case.ticks, domain.ticks)
      assertEquals(case.name, case.low, domain.low, 1e-9)
      assertEquals(case.name, case.high, domain.high, 1e-9)
    }
  }

  @Test
  fun saysWhenRainGetsLikelyAsTheSharedRulesDo() {
    for (case in FrameWeather.RAIN_CASES) {
      val hours = case.hours.map { ForecastHour(it.at, 48.0, "cloudy", it.precipitation) }
      assertEquals(case.name, case.shows, WeatherText.rainHint(hours, case.now) { it.toString() })
    }
  }

  @Test
  fun saysTheWindUvAndMeasuresAsTheSharedRulesDo() {
    for ((bearing, shows) in FrameWeather.COMPASS_CASES) assertEquals("$bearing", shows, WeatherText.compass(bearing))
    for (case in FrameWeather.WIND_CASES) {
      val now = WeatherNow(48.0, "°F", "sunny", null, null, null, null, case.speed, case.bearing, case.unit, null)
      assertEquals("${case.speed} ${case.unit}", case.shows, WeatherText.wind(now))
    }
    for ((uv, shows) in FrameWeather.UV_CASES) assertEquals("$uv", shows, WeatherText.uv(uv))
    for (case in FrameWeather.MEASURE_CASES) assertEquals(case.shows, WeatherText.measure(case.value, case.unit))
  }

  @Test
  fun laysEachDayOnTheWeeksBarAsTheSharedRulesDo() {
    for (case in FrameWeather.WEEK_CASES) {
      val days = case.days.map { ForecastDay("2026-11-12", it.high, it.low, "sunny", null) }
      val range = WeatherText.weekRange(days, case.current)
      assertEquals(case.name, case.range, range)
      if (range == null) continue
      days.zip(case.rows).forEach { (day, row) ->
        assertEquals(case.name, row.first, WeatherText.share(day.low ?: day.high, range).toDouble(), 1e-6)
        assertEquals(case.name, row.second, WeatherText.share(day.high, range).toDouble(), 1e-6)
      }
      case.now?.let { assertEquals(case.name, it, WeatherText.share(case.current ?: error("No temperature now"), range).toDouble(), 1e-6) }
    }
  }

  @Test
  fun hitsTimelineBlocksAsTheSharedRulesDo() {
    for (case in FrameCardRules.TIMELINE_HIT_CASES) {
      val blocks = case.blocks.map { Agenda.Block(it.id, it.id, it.from, it.to) }
      assertEquals(case.name, case.hit, Agenda.hitBlock(blocks, case.x, case.y, case.width, case.touchWidth, case.maxY))
    }
  }

  private fun speaker(id: String, state: String = "playing", groups: Boolean = true, members: List<String> = emptyList()) = Entity(
    id, EntityKind.MEDIA, id, null, state, false,
    groupMembers = members, mediaControls = if (groups) listOf("group") else emptyList(),
  )

  @Test
  fun followsATrackAsTheSharedRulesDo() {
    val reported = 1_000_000L
    for (case in FrameMediaCases.POSITION_CASES) {
      val entity = speaker("media_player.case", case.state).copy(
        mediaPosition = case.position, mediaPositionAt = reported, mediaDuration = case.duration,
      )
      assertEquals(case.name, case.shows, Speakers.position(entity, case.state, reported + case.sinceMs))
    }
    for (case in FrameMediaCases.TIME_CASES) assertEquals(case.shows, Speakers.time(case.seconds))
  }

  @Test
  fun saysWhereASpeakerPlaysFromAsTheSharedRulesDo() {
    for (case in FrameMediaCases.LINE_CASES) {
      val entity = speaker("media_player.case", case.state).copy(mediaSource = case.source)
      assertEquals(case.shows, Speakers.line(case.room, entity, case.state))
    }
  }

  @Test
  fun groupsSpeakersAsTheSharedRulesDo() {
    for (case in FrameMediaCases.PLAY_ON_CASES) {
      val pinned = case.speakers.map { speaker(it.id, groups = it.groups, members = it.members) }
      val playing = pinned.first { it.id == case.speaker }
      assertEquals(case.name, case.shows, Speakers.playOn(playing, pinned).map { it.first.id to it.second })
    }
    for (case in FrameMediaCases.GROUP_CALL_CASES) {
      assertEquals(case.shows, Speakers.groupCall(speaker(case.speaker), speaker(case.other), case.on))
    }
  }
}
