package com.visor.frame.logic

import com.visor.frame.data.Forecast
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WeatherTextTest {
  @Test
  fun colorsAnIconWithOneToneOrTwo() {
    val sun = 0xffe5c07b.toInt()
    assertEquals(sun to null, WeatherText.tones("sunny"))
    assertEquals(sun to 0xffc9ced6.toInt(), WeatherText.tones("partlycloudy"))
  }

  @Test
  fun picksTheBackdropByConditionAndTheSun() {
    assertEquals("partly-cloudy-night", WeatherText.backdrop("partlycloudy", night = true))
    assertEquals("rain", WeatherText.backdrop("rainy", night = true))
    assertTrue(WeatherText.night(Forecast(null, emptyList(), emptyList(), 1_000, 2_000), 500))
    assertFalse(WeatherText.night(null, 500))
  }
}
