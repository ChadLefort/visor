package com.visor.frame.logic

import com.visor.frame.data.Forecast
import com.visor.frame.data.ForecastDay
import com.visor.frame.data.ForecastHour
import com.visor.frame.data.Weather
import com.visor.frame.data.WeatherNow
import com.visor.frame.generated.FrameGlyphs
import com.visor.frame.generated.FrameWeather
import kotlin.math.roundToInt

/** How the frame says and draws the weather. Its conditions are `FRAME_CONDITIONS`, generated. */
object WeatherText {
  /**
   * A condition's icon colors from `FRAME_WEATHER_COLORS`: the first part's and, for a two-tone
   * icon ([FrameGlyphs.PARTS]), the rest's. Partly cloudy is a yellow sun with a grey cloud; rain,
   * storms and snow a grey cloud with blue drops, a yellow bolt or snow.
   */
  fun tones(condition: String): Pair<Int, Int?> {
    val shown = FrameWeather.condition(condition)
    val parts = FrameGlyphs.PARTS[shown.icon] ?: return FrameWeather.COLORS.getValue(shown.tone) to null
    return FrameWeather.COLORS.getValue(parts.first) to FrameWeather.COLORS.getValue(parts.second)
  }

  /**
   * The sky behind the big temperature: clear and partly cloudy by day take their night skies after
   * sunset, which [night] tells from Home Assistant's next sunrise and sunset.
   */
  fun backdrop(condition: String, night: Boolean): String {
    val sky = FrameWeather.condition(condition).backdrop
    return if (night) FrameWeather.NIGHT[sky] ?: sky else sky
  }

  /** Whether the sun is down at [now], as the web's `sunDown`; see [down]. */
  fun night(forecast: Forecast?, now: Long): Boolean {
    val rise = forecast?.sunrise ?: return false
    val set = forecast.sunset ?: return false
    return down(rise, set, now)
  }

  /**
   * Whether the sun is down, from Home Assistant's next sunrise and sunset: night when the sunrise
   * comes first. Should both have passed before Visor sends new ones, the later of them says.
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

  /** "Partly cloudy, high 54°, low 39°". */
  fun summary(weather: Weather) = listOfNotNull(
    label(weather.condition),
    weather.high?.let { "high ${Formats.degrees(it)}" },
    weather.low?.let { "low ${Formats.degrees(it)}" },
  ).joinToString(", ")

  /** The day's range as the Now card says it: "H 54° · L 39°", or null with neither. */
  fun range(high: Double?, low: Double?): String? =
    listOfNotNull(high?.let { "H ${Formats.degrees(it)}" }, low?.let { "L ${Formats.degrees(it)}" }).joinToString(" · ").ifEmpty { null }

  /** The chance of rain the frame calls likely, in percent. */
  const val LIKELY = 50.0

  /**
   * "Rain likely from 4 PM": the first coming hour whose chance of precipitation is at least half,
   * "Rain likely now" when that's the current hour, or null when no hour is.
   */
  fun rainHint(hours: List<ForecastHour>, now: Long, formats: Formats): String? {
    val hour = hours.firstOrNull { it.at + 3_600_000 > now && (it.precipitation ?: 0.0) >= LIKELY } ?: return null
    return if (hour.at <= now) "Rain likely now" else "Rain likely from ${formats.hour(hour.at)}"
  }

  private val COMPASS = listOf("N", "NE", "E", "SE", "S", "SW", "W", "NW")

  /** Where the wind comes from, as one of eight points. */
  fun compass(bearing: Double): String = COMPASS[Math.floorMod((bearing / 45.0).roundToInt(), 8)]

  /** "8 mph NW". */
  fun wind(now: WeatherNow): String? {
    val speed = now.windSpeed ?: return null
    return listOfNotNull("${speed.roundToInt()}", now.windUnit, now.windBearing?.let(::compass)).joinToString(" ")
  }

  /** The UV index with its band, "2, low". */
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

  /** A reading to at most two decimals with its unit: "30.12 inHg", "10 mi". */
  fun measure(value: Double, unit: String?): String {
    val hundredths = (value * 100).roundToInt()
    val number = if (hundredths % 100 == 0) "${hundredths / 100}" else "${hundredths / 100.0}"
    return listOfNotNull(number, unit?.takeIf { it.isNotEmpty() }).joinToString(" ")
  }

  /**
   * The readings of the weather now as icon, label and value, each only when Home Assistant reports
   * it: wind, humidity, the UV index, dew point, pressure, visibility and cloud cover.
   */
  fun details(now: WeatherNow?): List<Triple<String, String, String>> = listOfNotNull(
    now?.let(::wind)?.let { Triple("wind", "Wind", it) },
    now?.humidity?.let { Triple("droplets", "Humidity", percent(it)) },
    now?.uv?.let { Triple("sun", "UV index", uv(it)) },
    now?.dewPoint?.let { Triple("droplet", "Dew point", Formats.degrees(it)) },
    now?.pressure?.let { Triple("gauge", "Pressure", measure(it, now.pressureUnit)) },
    now?.visibility?.let { Triple("eye", "Visibility", measure(it, now.visibilityUnit)) },
    now?.cloudCoverage?.let { Triple("cloud", "Cloud cover", percent(it)) },
  )

  /** The next twelve hours from the one now on. */
  fun nextHours(forecast: Forecast, now: Long) = forecast.hourly.filter { it.at + 3_600_000 > now }.take(12)

  /** The week's lowest low and highest high, which every day's range bar spans. */
  fun weekRange(days: List<ForecastDay>): Pair<Double, Double>? {
    if (days.isEmpty()) return null
    val low = days.minOf { it.low ?: it.high }
    val high = days.maxOf { it.high }
    return low to high
  }

  /** Where a temperature sits on the week's range, 0 to 1. */
  fun share(value: Double, range: Pair<Double, Double>): Float {
    val span = range.second - range.first
    if (span <= 0) return 0.5f
    return ((value - range.first) / span).coerceIn(0.0, 1.0).toFloat()
  }
}
