package com.visor.frame.logic

import com.visor.frame.data.Entity
import com.visor.frame.data.EntityKind
import com.visor.frame.data.HomeCall
import com.visor.frame.data.Power
import com.visor.frame.generated.FrameCardRules
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt

data class White(val kelvin: Int, val label: String, val color: Int)

/** Mirrors web `home/entity.ts`. */
object Entities {
  val TOGGLES = setOf(EntityKind.LIGHT, EntityKind.SWITCH, EntityKind.FAN)
  val WHITES = FrameCardRules.WHITES

  fun isOn(state: String) = state == "on"

  fun climateAction(entity: Entity) = when {
    entity.state == "off" || entity.hvacAction == "off" -> "Off"
    entity.hvacAction == "heating" -> "Heating"
    entity.hvacAction == "cooling" -> "Cooling"
    else -> "Idle"
  }

  /**
   * Falls back to inferring dimmability when an older Visor omits [Entity.dimmable]: Home Assistant
   * only reports brightness while a light is on, so check color/white capabilities too.
   */
  fun dimmable(entity: Entity) = entity.kind == EntityKind.LIGHT && (
    entity.dimmable ?: (entity.brightness != null || entity.minColorTemp != null || entity.colorTemp != null || entity.rgb != null)
    )

  fun unavailable(entity: Entity) = entity.state == "unavailable" || entity.state == "unknown"

  fun whitesFor(entity: Entity): List<White> {
    val min = entity.minColorTemp ?: return emptyList()
    val max = entity.maxColorTemp ?: return emptyList()
    return WHITES.filter { it.kelvin >= min && it.kelvin <= max }
  }

  fun bulbColor(entity: Entity): Int {
    entity.rgb?.let { (r, g, b) ->
      return (0xff shl 24) or (channel(r) shl 16) or (channel(g) shl 8) or channel(b)
    }
    val kelvin = entity.colorTemp ?: return WHITES[1].color
    return WHITES.minBy { abs(it.kelvin - kelvin) }.color
  }

  private fun channel(value: Double) = value.roundToInt().coerceIn(0, 255)

  private fun capital(text: String) = text.replaceFirstChar { it.uppercaseChar() }.replace('_', ' ')

  fun stateText(entity: Entity, state: String = entity.state): String {
    if (state == "unavailable" || state == "unknown") return "Unavailable"
    return when (entity.kind) {
      EntityKind.LIGHT -> if (!isOn(state)) "Off" else entity.brightness?.let { "On, ${it.roundToInt()}%" } ?: "On"
      EntityKind.SWITCH -> if (isOn(state)) "On" else "Off"
      EntityKind.FAN -> Devices.fanStatus(entity, isOn(state))
      EntityKind.LOCK, EntityKind.COVER -> capital(state)
      EntityKind.BINARY_SENSOR -> if (isOn(state)) "Open" else "Closed"
      EntityKind.MEDIA -> listOfNotNull(capital(state), entity.mediaTitle).joinToString(", ")
      EntityKind.CLIMATE -> climateText(entity)
      EntityKind.VACUUM -> Vacuums.status(entity, state)
      EntityKind.PERSON -> when (state) {
        "home" -> "Home"
        "not_home" -> "Away"
        else -> state
      }
      else -> entity.unit?.let { "$state $it" } ?: capital(state)
    }
  }

  data class ClimateStatus(val icon: String, val color: String, val text: String)

  fun climateStatus(entity: Entity): ClimateStatus {
    val target = entity.target?.let(Formats::halfDegrees)
    val mode = entity.state
    if (mode == "off" || entity.hvacAction == "off") return ClimateStatus("power", "muted", "Off")
    return when (entity.hvacAction) {
      "heating", "preheating" -> ClimateStatus("flame", "orange", target?.let { "Heating to $it" } ?: "Heating")
      "cooling" -> ClimateStatus("snowflake", "blue", target?.let { "Cooling to $it" } ?: "Cooling")
      else -> {
        val doing = humanize(mode).lowercase()
        val at = target?.let { " at $it" } ?: ""
        val text = if (entity.hvacAction == null) "${humanize(mode)}$at" else "Idle, $doing$at"
        ClimateStatus(modeIcon(mode), "muted", text)
      }
    }
  }

  fun climateShort(entity: Entity): String = climateStatus(entity).text.substringBefore(" at ").substringBefore(" to ")

  fun modeColor(entity: Entity) = when {
    entity.hvacAction == "cooling" || entity.state == "cool" -> "blue"
    entity.hvacAction == "heating" || entity.state == "heat" -> "orange"
    entity.state == "off" -> "dim"
    else -> "accent"
  }

  fun modeTone(mode: String): String? = when (mode) {
    "cool" -> "blue"
    "heat" -> "orange"
    "heat_cool", "auto" -> "accent"
    else -> null
  }

  fun modeIcon(mode: String) = when (mode) {
    "cool" -> "snowflake"
    "heat" -> "flame"
    "fan_only" -> "fan"
    "dry" -> "droplet"
    "off" -> "power"
    else -> "thermometer"
  }

  fun climateReading(entity: Entity): String? = listOfNotNull(
    entity.current?.let { "${Formats.halfDegrees(it)} now" },
    entity.humidity?.let { "${it.roundToInt()}% humidity" },
  ).joinToString(", ").ifEmpty { null }

  fun climateText(entity: Entity): String = listOfNotNull(climateStatus(entity).text, climateReading(entity)).joinToString(", ")

  fun humanize(name: String): String {
    if (name == "heat_cool") return "Heat and cool"
    val words = name
      .replace(Regex("([a-z0-9])([A-Z])"), "$1 $2")
      .replace(Regex("([A-Z]+)([A-Z][a-z])"), "$1 $2")
      .split('_', '-', ' ')
      .filter { it.isNotEmpty() }
    if (words.isEmpty()) return name
    return words.mapIndexed { index, word ->
      val lower = if (word.length > 1 && word.all { it.isUpperCase() || it.isDigit() }) word else word.lowercase()
      if (index == 0) lower.replaceFirstChar { it.uppercaseChar() } else lower
    }.joinToString(" ")
  }

  fun coverIcon(entity: Entity) = when (entity.deviceClass) {
    "garage" -> "garage"
    "gate" -> "fence"
    "door" -> "door"
    "window" -> "window"
    "blind", "shade", "shutter", "curtain", "awning" -> "blinds"
    else -> "arrowUpDown"
  }

  fun isOpen(entity: Entity) = entity.state == "unlocked" || entity.state == "open" || entity.state == "opening"

  /**
   * Covers are omitted because template covers guess their state, so cover buttons always name the
   * explicit open/close action instead of toggling.
   */
  fun lockCall(entity: Entity): HomeCall? =
    if (entity.kind == EntityKind.LOCK) HomeCall(entity.id, if (entity.state == "locked") "unlock" else "lock") else null

  fun lightsOnText(entities: List<Entity>): String {
    val count = entities.count { it.kind == EntityKind.LIGHT && isOn(it.state) }
    return when (count) {
      0 -> "All lights off"
      1 -> "1 light on"
      else -> "$count lights on"
    }
  }

  fun lastedSince(entity: Entity, state: String, now: Long, formats: Formats): String? {
    val at = entity.since ?: return null
    if (state == "unavailable" || state == "unknown") return null
    val word = stateText(entity, state)
    return if (now - at < HOUR_MS) "$word for ${Formats.lasted(now - at)}" else "$word since ${formats.since(at, now)}"
  }

  fun powerText(power: Power): String {
    if (power.unit == "W" && abs(power.value) >= 1000) return "${"%.1f".format(Locale.US, power.value / 1000)} kW"
    val rounded = (power.value * 10).roundToInt() / 10.0
    val number = if (rounded % 1.0 == 0.0) rounded.roundToInt().toString() else rounded.toString()
    return "$number ${power.unit}"
  }

  fun isArmed(entity: Entity) = entity.state.startsWith("armed_") || entity.state in setOf("arming", "pending", "triggered")

  fun codeFor(entity: Entity, arming: Boolean): String? = if (!arming || entity.codeToArm) entity.code else null

  private val SHEETS = setOf(EntityKind.SWITCH, EntityKind.BINARY_SENSOR, EntityKind.SCENE, EntityKind.ALARM, EntityKind.PERSON)

  fun hasSheet(entity: Entity) = if (entity.kind == EntityKind.COVER) entity.sensitive else entity.kind in SHEETS

  private const val HOUR_MS = 3_600_000L

  fun modeLabel(mode: String) = humanize(mode)

  fun climateStep(entity: Entity) = if (entity.unit == "°C") 0.5 else 1.0
}
