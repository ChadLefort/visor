package com.visor.frame.logic

import com.visor.frame.data.Instants
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.roundToInt
import kotlin.math.roundToLong

// oxlint-disable-next-line visor/comments -- SimpleDateFormat is not thread-safe
/** Main thread only: `SimpleDateFormat` is not thread-safe. */
class Formats(
  private var locale: Locale = Locale.getDefault(),
  zone: TimeZone = TimeZone.getDefault(),
  private var is24: Boolean = false,
) {
  var zone: TimeZone = zone
    private set

  private fun format(pattern: String) = SimpleDateFormat(pattern, locale).apply { timeZone = zone }

  private var clock = format("")
  private var clockPeriod = format("")
  private var hour = format("")
  private var longDate = format("")
  private var weekday = format("")
  private var shortWeekday = format("")
  private var monthDay = format("")
  private var monthYear = format("")
  private var calendar = Calendar.getInstance(zone, locale)

  init {
    make()
  }

  private fun make() {
    clock = format(if (is24) "H:mm" else "h:mm")
    clockPeriod = format(if (is24) "H:mm" else "h:mm a")
    hour = format(if (is24) "H:00" else "h a")
    longDate = format("EEEE, MMMM d")
    weekday = format("EEEE")
    shortWeekday = format("EEE")
    monthDay = format("MMM d")
    monthYear = format("LLLL yyyy")
    calendar = Calendar.getInstance(zone, locale)
  }

  fun update(zone: TimeZone, locale: Locale, is24: Boolean): Boolean {
    if (zone.id == this.zone.id && zone.rawOffset == this.zone.rawOffset && locale == this.locale && is24 == this.is24) return false
    this.zone = zone
    this.locale = locale
    this.is24 = is24
    make()
    return true
  }

  private fun calendarAt(ms: Long) = calendar.apply { timeInMillis = ms }

  private fun pm(ms: Long) = calendarAt(ms).get(Calendar.AM_PM) == Calendar.PM

  fun clock(ms: Long): String = clock.format(Date(ms))

  fun clockWithPeriod(ms: Long): String = clockPeriod.format(Date(ms))

  fun time(ms: Long, now: Long): String = if (is24 || pm(ms) == pm(now)) clock(ms) else clockWithPeriod(ms)

  fun hour(ms: Long): String = hour.format(Date(ms))

  fun date(ms: Long): String = longDate.format(Date(ms))

  fun dates(ms: Long): List<String> = listOf(date(ms), "${shortWeekday(ms)}, ${monthDay.format(Date(ms))}", monthDay.format(Date(ms)))

  fun weekday(ms: Long): String = weekday.format(Date(ms))

  fun shortWeekday(ms: Long): String = shortWeekday.format(Date(ms))

  fun monthDay(ms: Long): String = monthDay.format(Date(ms))

  fun monthYear(ms: Long): String = monthYear.format(Date(ms))

  fun dayStart(ms: Long): Long = calendarAt(ms).run {
    set(Calendar.HOUR_OF_DAY, 0)
    set(Calendar.MINUTE, 0)
    set(Calendar.SECOND, 0)
    set(Calendar.MILLISECOND, 0)
    timeInMillis
  }

  fun daysBetween(now: Long, ms: Long): Int = ((dayStart(ms) - dayStart(now)).toDouble() / Instants.DAY).roundToInt()

  fun whenText(ms: Long, now: Long): String {
    val days = daysBetween(now, ms)
    if (days == 0) return time(ms, now)
    val time = clockWithPeriod(ms)
    if (days == 1) return "Tomorrow $time"
    return if (days in 2..6) "${shortWeekday(ms)} $time" else "${monthDay.format(Date(ms))} $time"
  }

  fun since(ms: Long, now: Long): String = if (daysBetween(now, ms) == 0) clockWithPeriod(ms) else whenText(ms, now)

  fun moment(ms: Long, now: Long, today: Boolean = false): String {
    val days = daysBetween(now, ms)
    val time = clockWithPeriod(ms)
    return when {
      days == 0 -> if (today) "Today, $time" else time
      days == -1 -> "Yesterday, $time"
      days in -6..-2 -> "${weekday(ms)}, $time"
      else -> "${monthDay.format(Date(ms))}, $time"
    }
  }

  fun dateKey(ms: Long): String = calendarAt(ms).run {
    String.format(Locale.ROOT, "%04d-%02d-%02d", get(Calendar.YEAR), get(Calendar.MONTH) + 1, get(Calendar.DAY_OF_MONTH))
  }

  fun dayAt(year: Int, month: Int, day: Int): Long = Calendar.getInstance(zone, locale).run {
    clear()
    set(year, month - 1, day)
    timeInMillis
  }

  fun fromKey(key: String): Long? {
    val parts = key.split('-').mapNotNull { it.toIntOrNull() }
    if (parts.size != 3) return null
    return dayAt(parts[0], parts[1], parts[2])
  }

  fun due(due: String?, overdue: Boolean, now: Long): String? {
    if (overdue) return "Overdue"
    val at = due?.let(::fromKey) ?: return null
    val days = daysBetween(now, at)
    return when {
      days <= 0 -> "Today"
      days == 1 -> "Tomorrow"
      days < 7 -> shortWeekday(at)
      else -> monthDay.format(Date(at))
    }
  }

  fun span(start: Long, end: Long?): String = when {
    end == null -> clockWithPeriod(start)
    is24 || pm(start) == pm(end) -> "${clock(start)} to ${clockWithPeriod(end)}"
    else -> "${clockWithPeriod(start)} to ${clockWithPeriod(end)}"
  }

  fun dayName(ms: Long, now: Long): String = when (val days = daysBetween(now, ms)) {
    0 -> "Today"
    1 -> "Tomorrow"
    in 2..6 -> weekday(ms)
    else -> date(ms)
  }

  fun dueIn(due: String?, overdue: Boolean, now: Long): String? {
    if (overdue) return "Overdue"
    val at = due?.let(::fromKey) ?: return null
    val days = daysBetween(now, at)
    return when {
      days <= 0 -> "Due today"
      days == 1 -> "Due tomorrow"
      days < 14 -> "In $days days"
      else -> "In ${(days / 7.0).roundToInt()} weeks"
    }
  }

  fun dueLine(due: String?, overdue: Boolean, now: Long): String? {
    val at = due?.let(::fromKey)
    if (overdue || at == null) return this.due(due, overdue, now)
    val days = daysBetween(now, at)
    return when {
      days <= 1 -> this.due(due, overdue, now)
      days < 7 -> weekday(at)
      else -> "${shortWeekday(at)}, ${monthDay.format(Date(at))} · ${dueIn(due, overdue, now)?.lowercase(locale)}"
    }
  }

  fun minuteOfDay(ms: Long): Int = calendarAt(ms).run { get(Calendar.HOUR_OF_DAY) * 60 + get(Calendar.MINUTE) }

  fun ymd(ms: Long): Triple<Int, Int, Int> = calendarAt(ms).run {
    Triple(get(Calendar.YEAR), get(Calendar.MONTH) + 1, get(Calendar.DAY_OF_MONTH))
  }

  companion object {
    private fun span(ms: Long): String {
      val minutes = max(1L, (ms.toDouble() / Instants.MINUTE).roundToLong())
      if (minutes < 60) return "$minutes m"
      val hours = minutes / 60
      val rest = minutes % 60
      return if (rest > 0) "$hours h $rest m" else "$hours h"
    }

    fun lasted(ms: Long) = span(ms)

    fun until(ms: Long) = "in ${span(ms)}"

    fun ago(ms: Long) = "${span(max(0, ms))} ago"

    fun degrees(value: Double) = "${value.roundToInt()}°"

    fun halfDegrees(value: Double): String {
      val half = (value * 2).roundToInt() / 2.0
      return if (abs(half - half.roundToInt()) < 0.01) "${half.roundToInt()}°" else "$half°"
    }
  }
}
