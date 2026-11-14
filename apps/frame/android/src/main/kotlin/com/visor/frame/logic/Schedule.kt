package com.visor.frame.logic

import com.visor.frame.data.Event
import com.visor.frame.data.Instants
import com.visor.frame.data.Night

object Schedule {
  private fun minutesOf(time: String): Int? {
    val parts = time.split(':')
    if (parts.size != 2) return null
    val hours = parts[0].toIntOrNull() ?: return null
    val minutes = parts[1].toIntOrNull() ?: return null
    return (hours * 60 + minutes).takeIf { it < 24 * 60 && minutes < 60 }
  }

  /** Whether a local minute of the day falls in the night hours, which may cross midnight. */
  fun isNight(minuteOfDay: Int, night: Night?): Boolean {
    val start = night?.let { minutesOf(it.start) } ?: return false
    val end = minutesOf(night.end) ?: return false
    if (start == end) return false
    return if (start < end) minuteOfDay in start until end else minuteOfDay >= start || minuteOfDay < end
  }

  /**
   * Where the night clock sits on a local date, in pixels off centre: a small step each day, so
   * the dim clock doesn't burn into one place over weeks. The same steps as the web page's.
   */
  fun nightOffset(year: Int, month: Int, day: Int): Pair<Int, Int> {
    val days = (Instants.days(year, month, day) - Instants.days(2020, 1, 1)).toInt()
    return Pair(Math.floorMod(days * 37, 49) - 24, Math.floorMod(days * 53, 25) - 12)
  }

  /** The next 3 AM, local, after `now`. */
  fun nextReload(now: Long, formats: Formats): Long {
    val today = formats.dayStart(now) + 3 * Instants.HOUR
    // A day of 23 or 25 hours shifts 3 AM by an hour; dayStart of the next day keeps it local.
    return if (today > now) today else formats.dayStart(today + Instants.DAY + 2 * Instants.HOUR) + 3 * Instants.HOUR
  }
}

object Agenda {
  private const val HOUR = Instants.HOUR

  /**
   * Today's events still on, timed ones in start order and all-day ones after. One goes at its
   * `end`; one without an end stays until Visor drops it from the section.
   */
  fun todaysEvents(events: List<Event>, now: Long): List<Event> = events
    .filter { it.allDay || it.end == null || it.end > now }
    .sortedWith(compareBy<Event> { it.allDay }.thenBy { it.start })

  /** A timed event that starts within three hours, for an "in 1 h 48 m". */
  fun startsSoon(event: Event, now: Long) = !event.allDay && event.start > now && event.start - now <= 3 * HOUR

  /** The event on now or next today, the timed one after it, and today's all-day ones. */
  data class NextUp(val next: Event?, val then: Event?, val allDay: List<Event>)

  fun nextUp(events: List<Event>, now: Long): NextUp {
    val timed = todaysEvents(events, now).filter { !it.allDay }
    return NextUp(timed.getOrNull(0), timed.getOrNull(1), events.filter { it.allDay })
  }

  /** An event on the day's line, from and to as shares of it. */
  data class Block(val id: String, val title: String, val from: Float, val to: Float)

  /** A stretch of the line, from and to as shares of it. */
  data class Span(val from: Float, val to: Float)

  /** The rest of the day as a line: now, its events, every second hour's label, and the night. */
  data class DayLine(val now: Float, val blocks: List<Block>, val hours: List<Pair<Float, String>>, val nights: List<Span>) {
    /** Where the night after daylight starts on the line, for its moon. */
    val dusk get() = nights.firstOrNull { it.from > 0f }?.from
  }

  /**
   * Sunlight around now from the next sunrise and sunset: a sunset before the sunrise means the sun
   * is up, so today's light runs from a day before that sunrise, and tomorrow's from it.
   */
  private fun daylight(sunrise: Long?, sunset: Long?): List<Pair<Long, Long>> = when {
    sunrise == null || sunset == null -> emptyList()
    sunset < sunrise -> listOf(sunrise - Instants.DAY to sunset, sunrise to sunset + Instants.DAY)
    else -> listOf(sunrise to sunset)
  }

  /**
   * The rest of the day as a line, from the hour before this one to twelve hours on, as the web
   * frame's `dayLine` draws it: each timed event (half an hour without an end), now, the night
   * outside the sun's hours, and every second hour's label.
   */
  fun dayLine(events: List<Event>, now: Long, sunrise: Long?, sunset: Long?, formats: Formats): DayLine {
    val start = now - now % Instants.MINUTE - (formats.minuteOfDay(now) % 60) * Instants.MINUTE - HOUR
    val end = start + 12 * HOUR
    fun at(time: Long) = (time.coerceIn(start, end) - start).toFloat() / (end - start)
    val blocks = events.filter { !it.allDay }.mapNotNull { event ->
      val to = event.end ?: (event.start + HOUR / 2)
      if (to > start && event.start < end) Block(event.id, event.title, at(event.start), at(to)) else null
    }.sortedBy { it.from }
    val hours = (1..11).map { start + it * HOUR }.filter { formats.minuteOfDay(it) / 60 % 2 == 0 }.map { at(it) to formats.hour(it) }
    val sun = daylight(sunrise, sunset)
    val nights = mutableListOf<Span>()
    var cursor = start
    for ((from, to) in sun) {
      if (from > cursor) nights += Span(at(cursor), at(from))
      cursor = maxOf(cursor, to)
    }
    if (sun.isNotEmpty() && cursor < end) nights += Span(at(cursor), 1f)
    return DayLine(at(now), blocks, hours, nights.filter { it.to > it.from })
  }
}
