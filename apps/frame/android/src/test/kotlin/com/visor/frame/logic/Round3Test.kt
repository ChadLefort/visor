package com.visor.frame.logic

import com.visor.frame.data.Entity
import com.visor.frame.data.EntityKind
import com.visor.frame.data.Focus
import java.util.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class Round3Test {
  @Test
  fun fitsPhotosWithoutOddCrops() {
    // A 1280 by 720 photo loses under a tenth across to fill 1280 by 800: it fills.
    assertTrue(PhotoFit.covers(1280, 720, 1280, 800))
    val filled = PhotoFit.place(1280, 720, 0, 0, 1280, 800, false)
    assertEquals(800f, filled.height, 0.01f)
    // A 4:3 photo would lose a sixth: it shows whole, centred.
    assertFalse(PhotoFit.covers(1067, 800, 1280, 800))
    val square = PhotoFit.place(800, 800, 0, 0, 1280, 800, false)
    assertEquals(240f, square.left, 0.01f)
    assertEquals(800f, square.width, 0.01f)
    // Fill always covers.
    val forced = PhotoFit.place(800, 800, 0, 0, 1280, 800, true)
    assertEquals(1280f, forced.width, 0.01f)
    // Portrait pairs: two halves with 16 px between.
    assertEquals(listOf(listOf(0, 0, 632, 800), listOf(648, 0, 632, 800)), PhotoFit.boxes(2, 1280, 800).map { it.toList() })
    val tall = PhotoFit.place(533, 800, 648, 0, 632, 800, false)
    assertEquals(648f + (632 - 533) / 2f, tall.left, 0.5f)
    assertTrue(PhotoFit.portrait(533, 800))
    assertFalse(PhotoFit.portrait(800, 800))
  }

  @Test
  fun cropsFilledPhotosAroundTheirFocus() {
    // A 4:3 photo filling 1280 by 800 is 1280 by 960: 160 px to crop down, none across.
    // Without a focus the point 40% down goes to the middle, as far as the crop allows: for a 4:3
    // photo that's its top.
    val top = PhotoFit.place(1200, 900, 0, 0, 1280, 800, true)
    assertEquals(0f, top.top, 0.01f)
    assertEquals(0f, top.left, 0.01f)
    // A tall photo, 1280 by 1707 filled, crops so its point 40% down sits at the middle.
    val tallFilled = PhotoFit.place(1200, 1600, 0, 0, 1280, 800, true)
    assertEquals(400f, tallFilled.top + 0.4f * tallFilled.height, 0.01f)
    // A face at the middle: the crop is shared above and below.
    assertEquals(-80f, PhotoFit.place(1200, 900, 0, 0, 1280, 800, true, Focus(0.5f, 0.5f)).top, 0.01f)
    // A face near the bottom: as far down as the photo still covers the screen, no further.
    assertEquals(-160f, PhotoFit.place(1200, 900, 0, 0, 1280, 800, true, Focus(0.5f, 0.95f)).top, 0.01f)
    // A face near the top keeps the top, never a gap above.
    assertEquals(0f, PhotoFit.place(1200, 900, 0, 0, 1280, 800, true, Focus(0.5f, 0.1f)).top, 0.01f)
    // Across: a wide photo (2400 by 800 at scale 1) with its face 960 px in sits it at the middle.
    val wide = PhotoFit.place(2400, 800, 0, 0, 1280, 800, true, Focus(0.4f, 0.5f))
    assertEquals(640f, wide.left + 0.4f * wide.width, 0.01f)
    assertEquals(0f, wide.top, 0.01f)
    // A face a tenth in can't reach the middle: the photo's left edge stays at the screen's.
    assertEquals(0f, PhotoFit.place(2400, 800, 0, 0, 1280, 800, true, Focus(0.1f, 0.5f)).left, 0.01f)
    // Without a focus a wide photo is centred across.
    assertEquals(-560f, PhotoFit.place(2400, 800, 0, 0, 1280, 800, true).left, 0.01f)
    // A portrait pair's half crops by its own focus, inside its own box.
    val half = PhotoFit.place(600, 1200, 648, 0, 632, 800, true, Focus(0.5f, 0.6f))
    assertEquals(648f, half.left, 0.01f)
    assertEquals(400f, half.top + 0.6f * half.height, 0.01f)
    // Whole photos stay whole and centred, focus or not.
    val whole = PhotoFit.place(800, 800, 0, 0, 1280, 800, false, Focus(0.1f, 0.9f))
    assertEquals(240f, whole.left, 0.01f)
    assertEquals(0f, whole.top, 0.01f)
  }

  @Test
  fun ordersPhotosByAlbumShuffleOrRandom() {
    val album = PhotoOrder().apply { reset(4, "album") }
    assertEquals(0, album.first())
    assertEquals(listOf(1, 2, 3, 0), generateSequence(0) { album.next(it) }.drop(1).take(4).toList())

    val shuffle = PhotoOrder(Random(7)).apply { reset(5, "shuffle") }
    var at = shuffle.first()
    val firstRound = mutableListOf(at)
    repeat(4) { at = shuffle.next(at).also { firstRound += it } }
    assertEquals((0 until 5).toSet(), firstRound.toSet())
    // Peek is what next answers, even across a reshuffle, and a new deck never repeats the last photo.
    val peeked = shuffle.peek(at)
    assertNotEquals(at, peeked)
    assertEquals(peeked, shuffle.next(at))
    at = peeked
    val secondRound = mutableListOf(at)
    repeat(4) { at = shuffle.next(at).also { secondRound += it } }
    assertEquals((0 until 5).toSet(), secondRound.toSet())

    val random = PhotoOrder(Random(3)).apply { reset(3, "random") }
    var shown = random.first()
    repeat(200) {
      val peek = random.peek(shown)
      val next = random.next(shown)
      assertEquals(peek, next)
      assertNotEquals(shown, next)
      shown = next
    }
    assertEquals("album", PhotoOrder().apply { reset(3, "sideways") }.mode)
  }

  private fun thermostat(state: String, action: String?) = Entity(
    "climate.thermostat", EntityKind.CLIMATE, "Thermostat", "home", state, false,
    current = 72.0, target = 71.0, unit = "°F", humidity = 45.0, hvacAction = action,
    hvacModes = listOf("off", "heat", "cool"), fanModes = listOf("on", "auto", "diffuse"),
    presets = listOf("NoHold", "HoldUntil", "PermanentHold", "TemporaryHold", "VacationHold"),
  )

  @Test
  fun saysTheThermostatByWhatItIsDoingThenItsMode() {
    assertEquals(Entities.ClimateStatus("snowflake", "muted", "Idle, cool at 71°"), Entities.climateStatus(thermostat("cool", "idle")))
    assertEquals(Entities.ClimateStatus("flame", "orange", "Heating to 71°"), Entities.climateStatus(thermostat("heat", "heating")))
    assertEquals(Entities.ClimateStatus("snowflake", "blue", "Cooling to 71°"), Entities.climateStatus(thermostat("cool", "cooling")))
    assertEquals(Entities.ClimateStatus("power", "muted", "Off"), Entities.climateStatus(thermostat("off", "off")))
    assertEquals("thermometer", Entities.climateStatus(thermostat("heat_cool", "idle")).icon)
    assertEquals("Idle, heat and cool at 71°", Entities.climateStatus(thermostat("heat_cool", "idle")).text)
    assertEquals("fan", Entities.climateStatus(thermostat("fan_only", "idle")).icon)
    assertEquals("droplet", Entities.climateStatus(thermostat("dry", "idle")).icon)
    assertEquals("Idle, cool at 71°, 72° now, 45% humidity", Entities.climateText(thermostat("cool", "idle")))
  }

  @Test
  fun humanizesHomeAssistantsNames() {
    assertEquals("Heat and cool", Entities.humanize("heat_cool"))
    assertEquals("Fan only", Entities.humanize("fan_only"))
    assertEquals("No hold", Entities.humanize("NoHold"))
    assertEquals("Permanent hold", Entities.humanize("PermanentHold"))
    assertEquals("Hold until", Entities.humanize("HoldUntil"))
    assertEquals("Diffuse", Entities.humanize("diffuse"))
    assertEquals("Off", Entities.humanize("off"))
  }

  @Test
  fun picksCoverIconsByDeviceClass() {
    fun cover(deviceClass: String?) = Entity("cover.x", EntityKind.COVER, "X", null, "closed", false, deviceClass = deviceClass)
    assertEquals("garage", Entities.coverIcon(cover("garage")))
    assertEquals("fence", Entities.coverIcon(cover("gate")))
    assertEquals("door", Entities.coverIcon(cover("door")))
    assertEquals("window", Entities.coverIcon(cover("window")))
    for (blind in listOf("blind", "shade", "shutter", "curtain", "awning")) assertEquals("blinds", Entities.coverIcon(cover(blind)))
    assertEquals("arrowUpDown", Entities.coverIcon(cover(null)))
    assertEquals("arrowUpDown", Entities.coverIcon(cover("damper")))
    for (name in listOf("arrowUpDown", "blinds", "fence", "window", "snowflake", "thermometer", "droplet", "power")) {
      assertTrue(name, com.visor.frame.generated.FrameGlyphs.SHAPES.containsKey(name))
    }
  }

  @Test
  fun colorsWeatherIconsByCondition() {
    val sun = 0xffe5c07b.toInt()
    val cloud = 0xffc9ced6.toInt()
    val rain = 0xff569cd6.toInt()
    val snow = 0xff9cdcfe.toInt()
    // Each part in its own color: a yellow sun with a grey cloud, a grey cloud with blue drops.
    assertEquals(sun to null, WeatherText.tones("sunny"))
    assertEquals(0xffd7dae0.toInt() to null, WeatherText.tones("clear-night"))
    assertEquals(sun to cloud, WeatherText.tones("partlycloudy"))
    assertEquals(cloud to null, WeatherText.tones("cloudy"))
    assertEquals(0xffaeb5c0.toInt() to null, WeatherText.tones("fog"))
    for (wet in listOf("rainy", "pouring")) assertEquals(cloud to rain, WeatherText.tones(wet))
    for (cold in listOf("snowy", "snowy-rainy", "hail")) assertEquals(cloud to snow, WeatherText.tones(cold))
    for (storm in listOf("lightning", "lightning-rainy")) assertEquals(cloud to 0xffe5c07b.toInt(), WeatherText.tones(storm))
    for (other in listOf("windy", "windy-variant", "new-condition")) assertEquals(cloud to null, WeatherText.tones(other))
    // Severe weather in its warning orange.
    assertEquals(0xffd19a66.toInt() to null, WeatherText.tones("exceptional"))
    assertEquals(5, com.visor.frame.generated.FrameGlyphs.PARTS["cloud-sun"]?.at)
    assertEquals(1, com.visor.frame.generated.FrameGlyphs.PARTS["cloud-rain"]?.at)
  }

  @Test
  fun picksTheBackdropByConditionAndTheSun() {
    val sky = mapOf(
      "sunny" to "clear-day", "clear-night" to "clear-night", "partlycloudy" to "partly-cloudy", "cloudy" to "cloudy",
      "windy" to "cloudy", "windy-variant" to "cloudy", "exceptional" to "cloudy", "rainy" to "rain", "pouring" to "rain",
      "lightning" to "storm", "lightning-rainy" to "storm", "snowy" to "snow", "snowy-rainy" to "snow", "hail" to "snow",
      "fog" to "fog", "something-new" to "cloudy",
    )
    for ((condition, backdrop) in sky) assertEquals(condition, backdrop, WeatherText.backdrop(condition, night = false))
    // Clear and partly cloudy by day take their night skies once the sun is down; the rest keep theirs.
    assertEquals("clear-night", WeatherText.backdrop("sunny", night = true))
    assertEquals("partly-cloudy-night", WeatherText.backdrop("partlycloudy", night = true))
    assertEquals("rain", WeatherText.backdrop("rainy", night = true))
    // Home Assistant sends the next sunrise and sunset: the sunrise first means it's night.
    val forecast = { rise: Long, set: Long -> com.visor.frame.data.Forecast(null, emptyList(), emptyList(), rise, set) }
    assertTrue(WeatherText.night(forecast(1_000, 2_000), 500))
    assertFalse(WeatherText.night(forecast(2_000, 1_000), 500))
    assertFalse(WeatherText.night(null, 500))
    // Every backdrop has its art, drawn on the 296 by 200 box.
    for (backdrop in sky.values.toSet() + "partly-cloudy-night") assertTrue(backdrop, com.visor.frame.generated.FrameWeather.ART.getValue(backdrop).shapes.isNotEmpty())
  }

  @Test
  fun tintsTheThermostatByItsModeNotWhatItsDoing() {
    assertEquals("blue", Entities.modeTone("cool"))
    assertEquals("orange", Entities.modeTone("heat"))
    assertEquals("accent", Entities.modeTone("heat_cool"))
    assertEquals("accent", Entities.modeTone("auto"))
    assertEquals(null, Entities.modeTone("off"))
    assertEquals("snowflake", Entities.modeIcon("cool"))
    assertEquals("flame", Entities.modeIcon("heat"))
  }
}
