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

  fun isNight(minuteOfDay: Int, night: Night?): Boolean {
    val start = night?.let { minutesOf(it.start) } ?: return false
    val end = minutesOf(night.end) ?: return false
    if (start == end) return false
    return if (start < end) minuteOfDay in start until end else minuteOfDay >= start || minuteOfDay < end
  }

  // oxlint-disable-next-line visor/comments -- mirrors the shared TypeScript rule
  /** `frameNightOffset` in `@visor/frame-shared/wire/frame`, tested against its `NIGHT_OFFSET_CASES`. */
  fun nightOffset(year: Int, month: Int, day: Int): Pair<Int, Int> {
    val days = (Instants.days(year, month, day) - Instants.days(2020, 1, 1)).toInt()
    return Pair(Math.floorMod(days * 37, 49) - 24, Math.floorMod(days * 53, 25) - 12)
  }

  fun nextReload(now: Long, formats: Formats): Long {
    val today = formats.dayStart(now) + 3 * Instants.HOUR
    // A day of 23 or 25 hours shifts 3 AM by an hour; dayStart of the next day keeps it local.
    return if (today > now) today else formats.dayStart(today + Instants.DAY + 2 * Instants.HOUR) + 3 * Instants.HOUR
  }
}

object Agenda {
  private const val HOUR = Instants.HOUR

  fun todaysEvents(events: List<Event>, now: Long): List<Event> = events
    .filter { it.allDay || it.end == null || it.end > now }
    .sortedWith(compareBy<Event> { it.allDay }.thenBy { it.start })

  fun startsSoon(event: Event, now: Long) = !event.allDay && event.start > now && event.start - now <= 3 * HOUR

  data class NextUp(val next: Event?, val then: Event?, val allDay: List<Event>)

  fun nextUp(events: List<Event>, now: Long): NextUp {
    val timed = todaysEvents(events, now).filter { !it.allDay }
    return NextUp(timed.getOrNull(0), timed.getOrNull(1), events.filter { it.allDay })
  }

  data class Block(val id: String, val title: String, val from: Float, val to: Float)

  data class Span(val from: Float, val to: Float)

  data class DayLine(val now: Float, val blocks: List<Block>, val hours: List<Pair<Float, String>>, val nights: List<Span>) {
    val dusk get() = nights.firstOrNull { it.from > 0f }?.from
  }

  /** Home Assistant sends the next sunrise and sunset: sunset < sunrise means the sun is up now. */
  private fun daylight(sunrise: Long?, sunset: Long?): List<Pair<Long, Long>> = when {
    sunrise == null || sunset == null -> emptyList()
    sunset < sunrise -> listOf(sunrise - Instants.DAY to sunset, sunrise to sunset + Instants.DAY)
    else -> listOf(sunrise to sunset)
  }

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

  fun hitBlock(blocks: List<Block>, x: Float, y: Float, width: Float, touchWidth: Float, maxY: Float): String? {
    if (width <= 0f || y < 0f || y > maxY) return null
    var directId: String? = null
    var directSpan = Float.MAX_VALUE
    for (block in blocks) {
      val left = block.from * width
      val right = block.to * width
      if (x in left..right) {
        val span = right - left
        if (directId == null || span <= directSpan) {
          directId = block.id
          directSpan = span
        }
      }
    }
    if (directId != null) return directId
    var bestId: String? = null
    var bestDistance = Float.MAX_VALUE
    for (block in blocks) {
      val left = block.from * width
      val right = block.to * width
      val pad = maxOf(0f, (touchWidth - (right - left)) / 2f)
      if (x < left - pad || x > right + pad) continue
      val distance = if (x < left) left - x else x - right
      if (bestId == null || distance < bestDistance) {
        bestId = block.id
        bestDistance = distance
      }
    }
    return bestId
  }
}
