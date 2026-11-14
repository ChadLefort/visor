package com.visor.frame.logic

import com.visor.frame.data.Server
import com.visor.frame.data.Usage
import kotlin.math.floor
import kotlin.math.roundToInt

/**
 * How the frame says Beszel's readings, as `beszel-format.ts` does for the web: binary units named
 * GB and MB as Beszel names them, one decimal under 100, and meters yellow from 80% and red from 90%.
 */
object ServerText {
  private val UNITS = listOf("B", "KB", "MB", "GB", "TB")
  private val STEPS = listOf(1, 2, 4, 5, 8, 10, 20, 40, 50, 80, 100, 200, 400, 500, 800, 1000)

  const val WARN_PERCENT = 80.0
  const val FULL_PERCENT = 90.0

  // The largest unit that keeps the number under 1000, so 1000 bytes read as 1 KB.
  private fun unitFor(bytes: Double): Int {
    var unit = 0
    while (unit < UNITS.size - 1 && bytes / Math.pow(1024.0, unit.toDouble()) >= 1000) unit++
    return unit
  }

  private fun amount(value: Double): String =
    if (value < 100) {
      val tenths = (value * 10).roundToInt()
      if (tenths % 10 == 0) "${tenths / 10}" else "${tenths / 10}.${tenths % 10}"
    } else {
      "${value.roundToInt()}"
    }

  fun bytes(bytes: Double): String {
    val unit = unitFor(bytes)
    return "${amount(bytes / Math.pow(1024.0, unit.toDouble()))} ${UNITS[unit]}"
  }

  /** Used of total in the total's unit, like `11.5 of 16 GB`. */
  fun usage(usage: Usage): String {
    val unit = unitFor(usage.total)
    val size = Math.pow(1024.0, unit.toDouble())
    return "${amount(usage.used / size)} of ${amount(usage.total / size)} ${UNITS[unit]}"
  }

  fun rate(bytes: Double) = "${bytes(bytes)}/s"

  fun percent(value: Double) = "${value.roundToInt()}%"

  /** `normal`, `warning` or `danger`, as the meter's fill. */
  fun tone(percent: Double) = when {
    percent >= FULL_PERCENT -> "danger"
    percent >= WARN_PERCENT -> "warning"
    else -> "normal"
  }

  /** A round top for an axis of bytes, so its labels read like `4 MB/s` and its middle `2 MB/s`. */
  fun niceBytes(largest: Double): Double {
    val unit = unitFor(largest)
    val size = Math.pow(1024.0, unit.toDouble())
    val step = STEPS.firstOrNull { it * size >= largest } ?: 1024
    return step * size
  }

  fun uptime(seconds: Double): String {
    val (count, unit) = when {
      seconds >= 86_400 -> floor(seconds / 86_400).toInt() to "day"
      seconds >= 3600 -> floor(seconds / 3600).toInt() to "hour"
      else -> maxOf(1, floor(seconds / 60).toInt()) to "minute"
    }
    return "Up $count $unit${if (count == 1) "" else "s"}"
  }

  /** How the system stands, in words: its uptime, or that it's down, paused or waiting. */
  fun status(server: Server) = when (server.status) {
    "down" -> "Down"
    "paused" -> "Paused"
    "pending" -> "Waiting for its agent"
    else -> server.uptime?.let(::uptime) ?: "Up"
  }

  /** The card's foot: network both ways, then its temperature and containers, as many as fit. */
  fun foot(server: Server, room: Int = 3): String = listOfNotNull(
    if (server.recv != null && server.sent != null) "↓ ${rate(server.recv)}  ↑ ${rate(server.sent)}" else null,
    server.temperature?.let { "${it.roundToInt()} °C" },
    server.containers?.let { "$it ${if (it == 1) "container" else "containers"}" }
      ?: server.load?.let { "load ${"%.1f".format(it)}" },
  ).take(room).joinToString(" · ")
}
