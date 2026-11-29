package com.visor.frame.logic

import com.visor.frame.data.Entity
import com.visor.frame.data.EntityKind
import com.visor.frame.data.HomeCall
import com.visor.frame.data.Instants
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.roundToInt

enum class SensorRange(val days: String?, val label: String, val hours: Int) {
  DAY(null, "24 h", 24),
  WEEK("7", "7 days", 7 * 24),
  MONTH("30", "30 days", 30 * 24),
}

/** Mirrors web `home/sensor.ts`. */
object SensorView {
  data class Stat(val label: String, val value: Double, val note: String)

  data class Domain(val start: Long, val end: Long, val low: Double, val high: Double, val ticks: List<Double>)

  private val STEPS = listOf(0.1, 0.2, 0.5, 1.0, 2.0, 5.0, 10.0, 20.0, 50.0, 100.0, 200.0, 500.0, 1000.0, 2000.0, 5000.0)

  private fun round(value: Double) = (value * 10).roundToInt() / 10.0

  fun stats(points: List<Pair<Long, Double>>, range: SensorRange, now: Long, formats: Formats): List<Stat>? {
    if (points.isEmpty()) return null
    val today = if (range == SensorRange.DAY) points.filter { it.first >= formats.dayStart(now) } else emptyList()
    val span = today.ifEmpty { points }
    val low = span.minBy { it.second }
    val high = span.maxBy { it.second }
    val average = points.sumOf { it.second } / points.size
    fun at(ms: Long) = if (range == SensorRange.DAY) "at ${formats.clockWithPeriod(ms)}" else formats.monthDay(ms)
    val word = if (today.isNotEmpty()) " today" else ""
    return listOf(
      Stat("Low$word", round(low.second), at(low.first)),
      Stat("High$word", round(high.second), at(high.first)),
      Stat("Average", round(average), if (range == SensorRange.DAY) "24 hours" else "${range.days} days"),
    )
  }

  fun domain(points: List<Pair<Long, Double>>, range: SensorRange, now: Long): Domain {
    val lowest = points.minOf { it.second }
    val highest = points.maxOf { it.second }
    // A flat reading gets a band around it, so it draws across the middle.
    val pad = if (lowest == highest) max(abs(lowest) * 0.04, 1.0) / 2 else 0.0
    val low = lowest - pad
    val high = highest + pad
    val step = STEPS.firstOrNull { (high - low) / it <= 3 } ?: STEPS.last()
    val bottom = floor(low / step) * step
    val top = ceil(high / step) * step
    val lines = ((top - bottom) / step).roundToInt() + 1
    return Domain(now - range.hours * Instants.HOUR, now, bottom, top, List(lines) { round(bottom + it * step) })
  }

  fun at(point: Pair<Long, Double>, domain: Domain): Pair<Float, Float> = Pair(
    ((point.first - domain.start).toDouble() / max(1L, domain.end - domain.start)).toFloat(),
    (1 - (point.second - domain.low) / (domain.high - domain.low).takeIf { it != 0.0 }.let { it ?: 1.0 }).toFloat(),
  )

  fun marks(domain: Domain, range: SensorRange, formats: Formats): List<Pair<Float, String>> {
    val every = when (range) {
      SensorRange.DAY -> 4 * Instants.HOUR
      SensorRange.WEEK -> Instants.DAY
      SensorRange.MONTH -> 5 * Instants.DAY
    }
    val day = formats.dayStart(domain.start) + Instants.DAY
    val marks = ArrayList<Pair<Float, String>>()
    var at = day - ((day - domain.start) / every) * every
    while (at < domain.end) {
      val x = ((at - domain.start).toDouble() / (domain.end - domain.start)).toFloat()
      if (x in 0f..0.92f) marks += x to when (range) {
        SensorRange.DAY -> formats.hour(at)
        SensorRange.WEEK -> formats.shortWeekday(at)
        SensorRange.MONTH -> formats.monthDay(at)
      }
      at += every
    }
    return marks + (1f to "Now")
  }
}

/** Mirrors web `home/media.ts`. */
object Speakers {
  fun can(entity: Entity, control: String) = control in entity.mediaControls

  fun position(entity: Entity, state: String, now: Long): Double? {
    val at = entity.mediaPosition ?: return null
    val since = if (state == "playing" && entity.mediaPositionAt != null) max(0L, now - entity.mediaPositionAt) / 1000.0 else 0.0
    val moved = at + since
    return entity.mediaDuration?.let { minOf(moved, it) } ?: moved
  }

  fun time(seconds: Double): String {
    val whole = max(0, floor(seconds).toInt())
    val hours = whole / 3600
    val minutes = (whole % 3600) / 60
    val rest = (whole % 60).toString().padStart(2, '0')
    return if (hours > 0) "$hours:${minutes.toString().padStart(2, '0')}:$rest" else "$minutes:$rest"
  }

  private val REPEATS = listOf("off", "all", "one")

  fun nextRepeat(repeat: String?): String = REPEATS[(REPEATS.indexOf(repeat ?: "off").coerceAtLeast(0) + 1) % REPEATS.size]

  fun line(room: String?, entity: Entity, state: String): String? {
    val doing = entity.mediaSource?.takeIf { state == "playing" || state == "paused" }?.let { "$state from $it" }
    return when {
      room != null && doing != null -> "$room, $doing"
      room != null -> room
      else -> doing?.replaceFirstChar { it.uppercase() }
    }
  }

  fun playOn(entity: Entity, entities: List<Entity>): List<Pair<Entity, Boolean>> {
    if (!can(entity, "group")) return emptyList()
    val members = entity.groupMembers.toSet()
    return listOf(entity to true) + entities
      .filter { it.kind == EntityKind.MEDIA && it.id != entity.id && can(it, "group") }
      .map { it to (it.id in members) }
  }

  fun groupCall(entity: Entity, other: Entity, on: Boolean): HomeCall =
    if (on) HomeCall(other.id, "unjoin") else HomeCall(entity.id, "join", members = listOf(other.id))
}
