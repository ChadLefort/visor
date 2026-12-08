package com.visor.frame.logic

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WeatherTextTest {
  @Test
  fun colorsWeatherIconsByCondition() {
    val sun = 0xffe5c07b.toInt()
    val cloud = 0xffc9ced6.toInt()
    val rain = 0xff569cd6.toInt()
    val snow = 0xff9cdcfe.toInt()
    assertEquals(sun to null, WeatherText.tones("sunny"))
    assertEquals(0xffd7dae0.toInt() to null, WeatherText.tones("clear-night"))
    assertEquals(sun to cloud, WeatherText.tones("partlycloudy"))
    assertEquals(cloud to null, WeatherText.tones("cloudy"))
    assertEquals(0xffaeb5c0.toInt() to null, WeatherText.tones("fog"))
    for (wet in listOf("rainy", "pouring")) assertEquals(cloud to rain, WeatherText.tones(wet))
    for (cold in listOf("snowy", "snowy-rainy", "hail")) assertEquals(cloud to snow, WeatherText.tones(cold))
    for (storm in listOf("lightning", "lightning-rainy")) assertEquals(cloud to 0xffe5c07b.toInt(), WeatherText.tones(storm))
    for (other in listOf("windy", "windy-variant", "new-condition")) assertEquals(cloud to null, WeatherText.tones(other))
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
    assertEquals("clear-night", WeatherText.backdrop("sunny", night = true))
    assertEquals("partly-cloudy-night", WeatherText.backdrop("partlycloudy", night = true))
    assertEquals("rain", WeatherText.backdrop("rainy", night = true))
    val forecast = { rise: Long, set: Long -> com.visor.frame.data.Forecast(null, emptyList(), emptyList(), rise, set) }
    assertTrue(WeatherText.night(forecast(1_000, 2_000), 500))
    assertFalse(WeatherText.night(forecast(2_000, 1_000), 500))
    assertFalse(WeatherText.night(null, 500))
    for (backdrop in sky.values.toSet() + "partly-cloudy-night") assertTrue(backdrop, com.visor.frame.generated.FrameWeather.ART.getValue(backdrop).shapes.isNotEmpty())
  }
}
