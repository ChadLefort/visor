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

/**
 * How the frame says times and dates, in the device's language and time zone, as the web page's
 * `time/format.ts` does. Formatters cost more to make than to use, so each is made once. Main
 * thread only: SimpleDateFormat isn't thread safe.
 */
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
    calendar = Calendar.getInstance(zone, locale)
  }

  /**
   * Follows a new time zone, language or 12 or 24-hour clock; answers whether anything changed.
   * The frame calls it when Android says the time or the zone changed, and on each start.
   */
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

  /** The time as a clock face shows it, "7:42", without AM or PM. */
  fun clock(ms: Long): String = clock.format(Date(ms))

  /** "6:30 PM", or "18:30" on a 24-hour frame. */
  fun clockWithPeriod(ms: Long): String = clockPeriod.format(Date(ms))

  /** An event's time: "9:30" in the same half of the day as `now`, "6:30 PM" otherwise. */
  fun time(ms: Long, now: Long): String = if (is24 || pm(ms) == pm(now)) clock(ms) else clockWithPeriod(ms)

  /** An hour of the forecast: "8 AM". */
  fun hour(ms: Long): String = hour.format(Date(ms))

  /** "Wednesday, November 11". */
  fun date(ms: Long): String = longDate.format(Date(ms))

  /** The date said shorter and shorter, for a clock that has less room: "Thursday, November 12", "Thu, Nov 12", "Nov 12". */
  fun dates(ms: Long): List<String> = listOf(date(ms), "${shortWeekday(ms)}, ${monthDay.format(Date(ms))}", monthDay.format(Date(ms)))

  fun weekday(ms: Long): String = weekday.format(Date(ms))

  fun shortWeekday(ms: Long): String = shortWeekday.format(Date(ms))

  /** "Nov 8". */
  fun monthDay(ms: Long): String = monthDay.format(Date(ms))

  /** Midnight, local, of the day `ms` falls on. */
  fun dayStart(ms: Long): Long = calendarAt(ms).run {
    set(Calendar.HOUR_OF_DAY, 0)
    set(Calendar.MINUTE, 0)
    set(Calendar.SECOND, 0)
    set(Calendar.MILLISECOND, 0)
    timeInMillis
  }

  /** Whole local days from `now`'s day to `ms`'s day. */
  fun daysBetween(now: Long, ms: Long): Int = ((dayStart(ms) - dayStart(now)).toDouble() / Instants.DAY).roundToInt()

  /**
   * When something next happens, with its day once it isn't today: "12:21 PM", "Tomorrow 12:21 AM",
   * "Fri 9:00 AM" within a week, "Nov 20 9:00 AM" past it.
   */
  fun whenText(ms: Long, now: Long): String {
    val days = daysBetween(now, ms)
    if (days == 0) return time(ms, now)
    val time = clockWithPeriod(ms)
    if (days == 1) return "Tomorrow $time"
    return if (days in 2..6) "${shortWeekday(ms)} $time" else "${monthDay.format(Date(ms))} $time"
  }

  /** When something past began: "5:12 PM" today, else with its day, as [whenText] says it. */
  fun since(ms: Long, now: Long): String = if (daysBetween(now, ms) == 0) clockWithPeriod(ms) else whenText(ms, now)

  /**
   * A moment that came today or in the past week, said with its time in full: "4:57 PM", with
   * [today] "Today, 4:57 PM"; "Yesterday, 7:30 PM", "Tuesday, 7:30 PM", and "Nov 3, 7:30 PM" before,
   * as the web frame's `momentText`.
   */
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

  /** A local date as `YYYY-MM-DD`, the form to-do due dates and forecast days take. */
  fun dateKey(ms: Long): String = calendarAt(ms).run {
    String.format(Locale.ROOT, "%04d-%02d-%02d", get(Calendar.YEAR), get(Calendar.MONTH) + 1, get(Calendar.DAY_OF_MONTH))
  }

  /** Local midnight of a `YYYY-MM-DD` date, or null when it isn't one. */
  fun fromKey(key: String): Long? {
    val parts = key.split('-').mapNotNull { it.toIntOrNull() }
    if (parts.size != 3) return null
    return Calendar.getInstance(zone, locale).run {
      clear()
      set(parts[0], parts[1] - 1, parts[2])
      timeInMillis
    }
  }

  /** When a to-do is due, said the short way: "Overdue", "Today", "Tomorrow", "Fri" or "Nov 14". */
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

  /**
   * When something happens, from its start to its end: "2:00 to 3:30 PM" within one half of the
   * day, "11:30 AM to 12:15 PM" across noon, and its start alone without an end.
   */
  fun span(start: Long, end: Long?): String = when {
    end == null -> clockWithPeriod(start)
    is24 || pm(start) == pm(end) -> "${clock(start)} to ${clockWithPeriod(end)}"
    else -> "${clockWithPeriod(start)} to ${clockWithPeriod(end)}"
  }

  /** A day beside today, as a person says it: "Today", "Tomorrow", "Friday", else its date. */
  fun dayName(ms: Long, now: Long): String = when (val days = daysBetween(now, ms)) {
    0 -> "Today"
    1 -> "Tomorrow"
    in 2..6 -> weekday(ms)
    else -> date(ms)
  }

  /**
   * How far off a to-do's due day is, for its pill: "Overdue", "Due today", "Due tomorrow",
   * "In 5 days" or "In 3 weeks"; null for an undated one.
   */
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

  /**
   * When a to-do is due, under its title: "Overdue", "Today", "Tomorrow" or "Friday" this week,
   * then "Fri, Nov 27 · in 2 weeks".
   */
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

  /** Minutes since local midnight. */
  fun minuteOfDay(ms: Long): Int = calendarAt(ms).run { get(Calendar.HOUR_OF_DAY) * 60 + get(Calendar.MINUTE) }

  /** The local date's year, month (1 to 12) and day. */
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

    /** "1 h 48 m", how long something has lasted. */
    fun lasted(ms: Long) = span(ms)

    /** "in 1 h 48 m". */
    fun until(ms: Long) = "in ${span(ms)}"

    /** "12 m ago". */
    fun ago(ms: Long) = "${span(max(0, ms))} ago"

    /** "48°". */
    fun degrees(value: Double) = "${value.roundToInt()}°"

    /** A thermostat's value in halves: "70°", "21.5°". */
    fun halfDegrees(value: Double): String {
      val half = (value * 2).roundToInt() / 2.0
      return if (abs(half - half.roundToInt()) < 0.01) "${half.roundToInt()}°" else "$half°"
    }
  }
}
