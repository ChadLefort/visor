package com.visor.frame.data

import java.util.TimeZone

/**
 * ISO 8601 instants as Visor and Home Assistant write them, like `2026-11-12T15:00:00.000Z` or
 * `2026-11-12T10:00:00-05:00`, to epoch milliseconds. Android 6 has no java.time. One without a
 * zone is local time.
 */
object Instants {
  private val ISO = Regex(
    """^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:?\d{2})?$""",
  )

  fun parse(text: String?, zone: TimeZone = TimeZone.getDefault()): Long? {
    val match = ISO.matchEntire(text?.trim() ?: return null) ?: return null
    val g = match.groupValues
    val month = g[2].toInt()
    val day = g[3].toInt()
    val hour = g[4].toInt()
    val minute = g[5].toInt()
    val second = g[6].ifEmpty { "0" }.toInt()
    if (month !in 1..12 || day !in 1..31 || hour > 23 || minute > 59 || second > 60) return null
    val millis = g[7].padEnd(3, '0').take(3).ifEmpty { "0" }.toInt()
    val local = days(g[1].toInt(), month, day) * DAY + hour * HOUR + minute * MINUTE + second * 1000L + millis
    return when (val offset = g[8]) {
      "" -> local - zone.getOffset(local - zone.rawOffset)
      "Z" -> local
      else -> {
        val digits = offset.substring(1).replace(":", "")
        val shift = digits.substring(0, 2).toInt() * HOUR + digits.substring(2).toInt() * MINUTE
        if (offset[0] == '+') local - shift else local + shift
      }
    }
  }

  /** Days from 1970-01-01 to a proleptic Gregorian date (Howard Hinnant's days_from_civil). */
  fun days(year: Int, month: Int, day: Int): Long {
    val y = (if (month <= 2) year - 1 else year).toLong()
    val era = Math.floorDiv(y, 400L)
    val yoe = y - era * 400
    val mp = (month + 9) % 12
    val doy = (153 * mp + 2) / 5 + day - 1
    val doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
    return era * 146097 + doe - 719468
  }

  const val MINUTE = 60_000L
  const val HOUR = 3_600_000L
  const val DAY = 86_400_000L
}
