package com.visor.frame.logic

import com.visor.frame.data.DockFact
import com.visor.frame.data.Part
import java.text.NumberFormat
import java.util.Locale
import kotlin.math.roundToInt
import kotlin.math.roundToLong

/** Mirrors web `home/upkeep.ts`. */
object UpkeepText {
  const val DUE_PERCENT = 15.0

  fun due(part: Part): Boolean = part.percent?.let { it <= DUE_PERCENT } ?: (part.hours == 0.0)

  fun part(part: Part): String {
    if (due(part)) return if (part.kind == "sensor") "Clean soon" else "Replace soon"
    val hours = part.hours ?: return "${(part.percent ?: 0.0).roundToInt()}% left"
    val shown = if (hours >= 10) hours.roundToLong().toString() else ((hours * 10).roundToLong() / 10.0).let { if (it % 1.0 == 0.0) it.toLong().toString() else it.toString() }
    return "$shown h left"
  }

  fun fact(fact: DockFact): String = if (fact.problem) (if (fact.on) "Check it" else "Fine") else if (fact.on) "Attached" else "Not attached"

  fun wants(fact: DockFact): Boolean = fact.problem == fact.on

  fun length(minutes: Double): String {
    val whole = minutes.roundToInt()
    val hours = whole / 60
    val rest = whole % 60
    return when {
      hours == 0 -> "$rest min"
      rest == 0 -> "$hours h"
      else -> "$hours h $rest min"
    }
  }

  fun total(value: Double, unit: String? = null): String {
    val text = NumberFormat.getIntegerInstance(Locale.US).format(value.roundToLong())
    return if (unit != null) "$text $unit" else text
  }

  fun hoursSpan(from: String, to: String): String = "${twelve(from)} to ${twelve(to)}"

  private fun twelve(time: String): String {
    val (hour, minute) = time.split(':').map { it.toIntOrNull() ?: 0 }.let { (it.getOrNull(0) ?: 0) to (it.getOrNull(1) ?: 0) }
    val half = if (hour < 12) "AM" else "PM"
    return "${if (hour % 12 == 0) 12 else hour % 12}:${minute.toString().padStart(2, '0')} $half"
  }
}
