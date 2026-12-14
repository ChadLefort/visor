package com.visor.frame.logic

import com.visor.frame.data.Server
import com.visor.frame.data.TemperatureReading
import com.visor.frame.data.Usage
import com.visor.frame.generated.FrameServerText
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.roundToInt

data class ThermalZone(val name: String, val peak: Double, val min: Double, val count: Int, val detail: String?)

data class ThermalSummary(val zones: List<ThermalZone>, val grouped: Boolean, val total: Int)

object ServerText {
  private val THERMAL_ZONE_ORDER = listOf("CPU Die", "CPU Cores", "GPU", "SoC", "Board PMU", "SSD", "Battery")
  private val CORE_SENSOR = Regex("^core\\s+\\d+$", RegexOption.IGNORE_CASE)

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

  fun temperatureCeiling(values: List<Double>): Double {
    val peak = values.maxOrNull() ?: return 100.0
    return maxOf(80.0, ceil(peak / 10.0) * 10.0 + 10.0)
  }

  private fun isCalibrationSensor(name: String): Boolean {
    val lower = name.lowercase()
    return lower == "pmu tcal" || lower.endsWith(" tcal")
  }

  private fun classifyThermalZone(name: String): String {
    val lower = name.lowercase()
    return when {
      lower.startsWith("pmu tdie") -> "CPU Die"
      lower.startsWith("pmu tp") && lower.endsWith("g") -> "GPU"
      lower.startsWith("pmu tp") && lower.endsWith("s") -> "SoC"
      lower.startsWith("pmu tdev") -> "Board PMU"
      CORE_SENSOR.matches(name.trim()) -> "CPU Cores"
      lower.startsWith("nand") || lower.startsWith("nvme") || lower == "composite" || "ssd" in lower -> "SSD"
      "battery" in lower || "bat0" in lower -> "Battery"
      else -> name
    }
  }

  private fun zoneDetail(name: String, members: List<TemperatureReading>, min: Double, peak: Double): String? {
    if (members.size > 1) {
      val low = min.roundToInt()
      val high = peak.roundToInt()
      return if (low == high) "${members.size} sensors · $high °C" else "${members.size} sensors · $low–$high °C"
    }
    val only = members.firstOrNull()?.name
    return if (only != null && only != name) only else null
  }

  private fun zoneOrder(name: String): Int = THERMAL_ZONE_ORDER.indexOf(name).takeIf { it >= 0 } ?: THERMAL_ZONE_ORDER.size

  fun summarizeTemperatures(sensors: List<TemperatureReading>): ThermalSummary {
    val sorted = sensors.sortedWith(compareByDescending<TemperatureReading> { it.celsius }.thenBy { it.name })
    if (sorted.size <= FrameServerText.TEMP_GROUP_THRESHOLD) {
      return ThermalSummary(
        zones = sorted.map { ThermalZone(it.name, it.celsius, it.celsius, 1, null) },
        grouped = false,
        total = sorted.size,
      )
    }
    val primary = sorted.filterNot { isCalibrationSensor(it.name) }
    val active = primary.ifEmpty { sorted }
    val groups = LinkedHashMap<String, MutableList<TemperatureReading>>()
    for (sensor in active) groups.getOrPut(classifyThermalZone(sensor.name)) { ArrayList() }.add(sensor)
    val zones = groups.entries.map { (name, members) ->
      val peak = members.maxOf { it.celsius }
      val min = members.minOf { it.celsius }
      ThermalZone(name, peak, min, members.size, zoneDetail(name, members, min, peak))
    }.sortedWith(compareBy<ThermalZone> { zoneOrder(it.name) }.thenByDescending { it.peak }.thenBy { it.name })
    return ThermalSummary(zones, grouped = true, total = sorted.size)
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
