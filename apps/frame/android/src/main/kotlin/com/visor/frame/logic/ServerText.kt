package com.visor.frame.logic

import com.visor.frame.data.Server
import com.visor.frame.data.Usage
import kotlin.math.floor
import kotlin.math.roundToInt

// oxlint-disable-next-line visor/comments -- Beszel's own unit labels
/** Binary (1024) units labeled KB/MB/GB/TB, as Beszel labels them. */
object ServerText {
  private val UNITS = listOf("B", "KB", "MB", "GB", "TB")
  private val STEPS = listOf(1, 2, 4, 5, 8, 10, 20, 40, 50, 80, 100, 200, 400, 500, 800, 1000)

  const val WARN_PERCENT = 80.0
  const val FULL_PERCENT = 90.0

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

  fun usage(usage: Usage): String {
    val unit = unitFor(usage.total)
    val size = Math.pow(1024.0, unit.toDouble())
    return "${amount(usage.used / size)} of ${amount(usage.total / size)} ${UNITS[unit]}"
  }

  fun rate(bytes: Double) = "${bytes(bytes)}/s"

  fun percent(value: Double) = "${value.roundToInt()}%"

  fun tone(percent: Double) = when {
    percent >= FULL_PERCENT -> "danger"
    percent >= WARN_PERCENT -> "warning"
    else -> "normal"
  }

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

  fun status(server: Server) = when (server.status) {
    "down" -> "Down"
    "paused" -> "Paused"
    "pending" -> "Waiting for its agent"
    else -> server.uptime?.let(::uptime) ?: "Up"
  }

  fun foot(server: Server, room: Int = 3): String = listOfNotNull(
    if (server.recv != null && server.sent != null) "↓ ${rate(server.recv)}  ↑ ${rate(server.sent)}" else null,
    server.temperature?.let { "${it.roundToInt()} °C" },
    server.containers?.let { "$it ${if (it == 1) "container" else "containers"}" }
      ?: server.load?.let { "load ${"%.1f".format(it)}" },
  ).take(room).joinToString(" · ")
}
