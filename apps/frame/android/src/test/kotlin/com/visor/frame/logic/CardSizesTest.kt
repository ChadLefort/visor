package com.visor.frame.logic

import com.visor.frame.data.Instants
import com.visor.frame.data.Series
import com.visor.frame.generated.FrameCardRules
import java.util.Locale
import java.util.TimeZone
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CardSizesTest {
  private fun shows(rule: String, w: Int, h: Int): String = when (rule) {
    "climate" -> when (CardSizes.climate(w, h)) {
      CardSizes.Climate.NUMBER -> "small"
      CardSizes.Climate.ROW -> "row"
      CardSizes.Climate.DIAL -> "dial"
    }
    "sensor" -> if (CardSizes.sensorGraph(w)) "graph" else "value"
    "light" -> if (CardSizes.lightBar(h)) "bar" else "small"
    "stepButtons" -> CardSizes.stepButtons(w, h).toString()
    "hours" -> CardSizes.hours(w).toString()
    "hoursUnderChips" -> CardSizes.hours(w, FrameCardRules.CHIPS_CELL_WIDTH).toString()
    "events" -> if (CardSizes.nextUp(w, h)) "next" else "list"
    "titled" -> CardSizes.titled(h).toString()
    "needs" -> if (CardSizes.needsList(w, h)) "list" else "pill"
    "weatherNow" -> when (CardSizes.weatherNow(w, h)) {
      CardSizes.WeatherNow.SMALL -> "small"
      CardSizes.WeatherNow.MEDIUM -> "medium"
      CardSizes.WeatherNow.LARGE -> "full"
    }
    "camera" -> if (CardSizes.cameraLive(w, h)) "live" else "small"
    "server" -> CardSizes.server(w, h).let { look ->
      when {
        look.row -> "row"
        look.details -> listOfNotNull("details", "foot".takeIf { look.foot }, "os".takeIf { look.os }).joinToString(" ")
        else -> "meters"
      }
    }
    else -> error("No port of the size rule $rule")
  }

  @Test
  fun picksWhatACardShowsFromItsSizeAsTheSharedRulesDo() {
    for (case in FrameCardRules.SIZE_CASES) {
      assertEquals("${case.rule} at ${case.w} by ${case.h}", case.shows, shows(case.rule, case.w, case.h))
    }
  }

  @Test
  fun turnsAFingerOnTheDialIntoATarget() {
    val range = 50.0 to 90.0
    assertEquals(0f, Dial.fraction(50.0, range))
    assertEquals(1f, Dial.fraction(95.0, range))
    assertEquals(70.0, Dial.valueAt(100f, 0f, 100f, 100f, range, 1.0), 0.0)
    assertEquals(50.0, Dial.valueAt(0f, 200f, 100f, 100f, range, 1.0), 0.0)
    assertEquals(83.0, Dial.valueAt(200f, 100f, 100f, 100f, range, 1.0), 0.0)
    assertEquals(90.0, Dial.valueAt(110f, 200f, 100f, 100f, range, 1.0), 0.0)
    assertEquals(50.0, Dial.valueAt(90f, 200f, 100f, 100f, range, 1.0), 0.0)
    assertEquals(FrameCardRules.DIAL_CELSIUS, Dial.range("°C"))
    assertEquals(FrameCardRules.DIAL_FAHRENHEIT, Dial.range("°F"))
    assertEquals(21.0, Dial.valueAt(100f, 0f, 100f, 100f, 10.0 to 32.0, 0.5), 0.0)
  }

  @Test
  fun saysASensorsDay() {
    val zone = TimeZone.getTimeZone("America/New_York")
    val formats = Formats(Locale.US, zone, is24 = false)
    val now = Instants.parse("2026-11-12T12:00:00", zone) ?: 0
    val series = Series("°F", (0..24).map { now - (24 - it) * Instants.HOUR to 70.7 + if (it > 18) 1.0 else 0.0 })
    assertEquals("71.7°", SensorText.value(71.7, "°F"))
    assertEquals("61.8%", SensorText.value(61.8, "%"))
    assertEquals("12 kWh", SensorText.value(12.0, "kWh"))
    assertEquals("70.7° to 71.7° today", SensorText.range(series, now, formats))
    assertEquals("Up 1° since 6 AM", SensorText.trend(series, 71.7, now, formats))
    assertEquals("Steady", SensorText.trend(Series("%", series.points.map { it.first to 60.0 }), 60.0, now, formats))
    val plot = SensorText.plot(series, 100f, 40f)
    assertEquals(0f, plot.first().first, 0.001f)
    assertEquals(100f, plot.last().first, 0.001f)
    assertTrue(plot.last().second < plot.first().second)
    assertTrue(plot.all { it.second in 0f..40f })
    assertEquals("blue", SensorText.color("°F"))
    assertEquals("purple", SensorText.color("%"))
    assertEquals(null, SensorText.number("unavailable"))
  }

  @Test
  fun plansTheDialAsTheWebDoes() {
    for (case in FrameCardRules.DIAL_PLAN_CASES) {
      val label = "${case.width} by ${case.height} at ${case.scale}, footer ${case.footer}"
      val plan = Dial.plan(case.width, case.height, case.scale, case.footer)
      assertEquals(label, case.diameter, plan.diameter, 0.01f)
      assertEquals(label, case.steps, plan.steps)
      assertEquals(label, case.showsFooter, plan.footer)
    }
    for (case in FrameCardRules.DIAL_TEXT_CASES) {
      val text = Dial.text(case.diameter, case.scale)
      assertEquals("action at ${case.diameter}", case.action, text.action, 0.01f)
      assertEquals("target at ${case.diameter}", case.target, text.target, 0.01f)
      assertEquals("now at ${case.diameter}", case.now, text.now, 0.01f)
    }
  }

  @Test
  fun drawsTheDaysCurveSmoothWithoutOvershooting() {
    val points = listOf(0f to 50f, 10f to 50f, 20f to 10f, 30f to 12f, 40f to 40f)
    val segments = SensorText.monotone(points)
    assertEquals(points.size - 1, segments.size)
    segments.forEachIndexed { i, (a, b) ->
      val low = minOf(points[i].second, points[i + 1].second)
      val high = maxOf(points[i].second, points[i + 1].second)
      for ((_, y) in listOf(a, b)) assertTrue("segment $i: $y", y in low - 0.001f..high + 0.001f)
    }
    assertEquals(50f, segments[0].first.second, 0.001f)
    assertEquals(50f, segments[0].second.second, 0.001f)
  }
}
