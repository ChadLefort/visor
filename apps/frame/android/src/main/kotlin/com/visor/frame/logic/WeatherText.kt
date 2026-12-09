package com.visor.frame.logic

import com.visor.frame.data.Forecast
import com.visor.frame.data.ForecastDay
import com.visor.frame.data.ForecastHour
import com.visor.frame.data.Weather
import com.visor.frame.data.WeatherNow
import com.visor.frame.generated.FrameGlyphs
import com.visor.frame.generated.FrameWeather
import kotlin.math.roundToInt

object WeatherText {
  fun tones(condition: String): Pair<Int, Int?> {
    val shown = FrameWeather.condition(condition)
    val parts = FrameGlyphs.PARTS[shown.icon] ?: return FrameWeather.COLORS.getValue(shown.tone) to null
    return FrameWeather.COLORS.getValue(parts.first) to FrameWeather.COLORS.getValue(parts.second)
  }

  fun backdrop(condition: String, night: Boolean): String {
    val sky = FrameWeather.condition(condition).backdrop
    return if (night) FrameWeather.NIGHT[sky] ?: sky else sky
  }

  fun night(forecast: Forecast?, now: Long): Boolean {
    val rise = forecast?.sunrise ?: return false
    val set = forecast.sunset ?: return false
    return down(rise, set, now)
  }

  /**
   * Home Assistant sends the next sunrise and sunset: it's night when sunrise comes first. If both
   * are stale before the next update, the later one decides.
   */
  fun down(sunrise: Long, sunset: Long, now: Long): Boolean {
    val coming = listOf(sunrise, sunset).filter { it > now }
    return when (coming.size) {
      2 -> sunrise < sunset
      1 -> coming[0] == sunrise
      else -> sunset > sunrise
    }
  }

  fun label(condition: String) = FrameWeather.condition(condition).label

  fun icon(condition: String) = FrameWeather.condition(condition).icon

  fun summary(weather: Weather) = listOfNotNull(
    label(weather.condition),
    weather.high?.let { "high ${Formats.degrees(it)}" },
    weather.low?.let { "low ${Formats.degrees(it)}" },
  ).joinToString(", ")

  fun range(high: Double?, low: Double?): String? =
    listOfNotNull(high?.let { "H ${Formats.degrees(it)}" }, low?.let { "L ${Formats.degrees(it)}" }).joinToString(" · ").ifEmpty { null }

  const val LIKELY = 50.0

  fun rainHint(hours: List<ForecastHour>, now: Long, hourText: (Long) -> String): String? {
    val hour = nextHours(hours, now, 24).firstOrNull { (it.precipitation ?: 0.0) >= LIKELY } ?: return null
    return if (hour.at <= now) "Rain likely now" else "Rain likely from ${hourText(hour.at)}"
  }

  private val COMPASS = listOf("N", "NE", "E", "SE", "S", "SW", "W", "NW")

  fun compass(bearing: Double): String = COMPASS[Math.floorMod((bearing / 45.0).roundToInt(), 8)]

  fun wind(now: WeatherNow): String? {
    val speed = now.windSpeed ?: return null
    return listOfNotNull("${speed.roundToInt()}", now.windUnit?.takeIf { it.isNotEmpty() }, now.windBearing?.let(::compass)).joinToString(" ")
  }

  fun uv(index: Double): String {
    val value = index.roundToInt()
    val band = when {
      value <= 2 -> "low"
      value <= 5 -> "moderate"
      value <= 7 -> "high"
      value <= 10 -> "very high"
      else -> "extreme"
    }
    return "$value, $band"
  }

  fun percent(value: Double) = "${value.roundToInt()}%"

  fun measure(value: Double, unit: String?): String {
    val hundredths = (value * 100).roundToInt()
    val number = if (hundredths % 100 == 0) "${hundredths / 100}" else "${hundredths / 100.0}"
    return listOfNotNull(number, unit?.takeIf { it.isNotEmpty() }).joinToString(" ")
  }

  fun details(now: WeatherNow?): List<Triple<String, String, String>> = listOfNotNull(
    now?.let(::wind)?.let { Triple("wind", "Wind", it) },
    now?.humidity?.let { Triple("droplets", "Humidity", percent(it)) },
    now?.uv?.let { Triple("sun", "UV index", uv(it)) },
    now?.dewPoint?.let { Triple("droplet", "Dew point", Formats.degrees(it)) },
    now?.pressure?.let { Triple("gauge", "Pressure", measure(it, now.pressureUnit)) },
    now?.visibility?.let { Triple("eye", "Visibility", measure(it, now.visibilityUnit)) },
    now?.cloudCoverage?.let { Triple("cloud", "Cloud cover", percent(it)) },
  )

  fun nextHours(forecast: Forecast, now: Long) = nextHours(forecast.hourly, now, 12)

  private fun nextHours(hours: List<ForecastHour>, now: Long, count: Int) = hours.filter { it.at + 3_600_000 > now }.take(count)

  fun weekRange(days: List<ForecastDay>, current: Double?): Pair<Double, Double>? {
    if (days.isEmpty()) return null
    val low = days.minOf { it.low ?: it.high }
    val high = days.maxOf { it.high }
    return if (current == null) low to high else minOf(low, current) to maxOf(high, current)
  }

  fun share(value: Double, range: Pair<Double, Double>): Float {
    val span = range.second - range.first
    if (span <= 0) return 0.5f
    return ((value - range.first) / span).coerceIn(0.0, 1.0).toFloat()
  }
}
