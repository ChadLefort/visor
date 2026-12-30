package com.visor.frame.logic

import com.visor.frame.data.Server
import com.visor.frame.data.Usage
import com.visor.frame.generated.FrameServerText
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.roundToInt

object ServerText {
  private fun unitFor(bytes: Double): Int {
    var unit = 0
    while (unit < FrameServerText.BYTE_UNITS.size - 1 && bytes / Math.pow(1024.0, unit.toDouble()) >= 1000) unit++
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
    return "${amount(bytes / Math.pow(1024.0, unit.toDouble()))} ${FrameServerText.BYTE_UNITS[unit]}"
  }

  fun usage(usage: Usage): String {
    val unit = unitFor(usage.total)
    val size = Math.pow(1024.0, unit.toDouble())
    return "${amount(usage.used / size)} of ${amount(usage.total / size)} ${FrameServerText.BYTE_UNITS[unit]}"
  }

  fun rate(bytes: Double) = "${bytes(bytes)}/s"

  fun percent(value: Double) = "${value.roundToInt()}%"

  fun temperature(celsius: Double) = "${celsius.roundToInt()} °C"

  fun tone(percent: Double) = when {
    percent >= FrameServerText.DISK_FULL_PERCENT -> "danger"
    percent >= FrameServerText.DISK_WARN_PERCENT -> "warning"
    else -> "normal"
  }

  fun temperatureTone(celsius: Double) = when {
    celsius >= FrameServerText.TEMP_HOT_C -> "danger"
    celsius >= FrameServerText.TEMP_WARN_C -> "warning"
    else -> "normal"
  }

  fun toneToken(tone: String, normal: String) = if (tone == "normal") normal else tone

  fun temperatureCeiling(values: List<Double>): Double {
    val peak = values.maxOrNull() ?: return 100.0
    return maxOf(80.0, ceil(peak / 10.0) * 10.0 + 10.0)
  }

  fun niceBytes(largest: Double): Double {
    val unit = unitFor(largest)
    val size = Math.pow(1024.0, unit.toDouble())
    val step = FrameServerText.NICE_BYTE_STEPS.firstOrNull { it * size >= largest } ?: 1024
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
