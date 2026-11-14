package com.visor.frame.logic

import com.visor.frame.data.Entity
import com.visor.frame.data.EntityKind
import com.visor.frame.data.HomeCall
import com.visor.frame.data.Power
import com.visor.frame.generated.FrameCardRules
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt

/** A white a light can make, in kelvin, with the bulb color the frame draws for it. */
data class White(val kelvin: Int, val label: String, val color: Int)

/** How the frame reads and drives Home Assistant entities, as the web page's `home/entity.ts`. */
object Entities {
  /** Entities a tap turns on and off. */
  val TOGGLES = setOf(EntityKind.LIGHT, EntityKind.SWITCH, EntityKind.FAN)

  /** The whites a light's screen offers: `FRAME_WHITES`. */
  val WHITES = FrameCardRules.WHITES

  fun isOn(state: String) = state == "on"

  /** What a thermostat's doing, in a word, as the web's dial says it: Off, Heating, Cooling or Idle. */
  fun climateAction(entity: Entity) = when {
    entity.state == "off" || entity.hvacAction == "off" -> "Off"
    entity.hvacAction == "heating" -> "Heating"
    entity.hvacAction == "cooling" -> "Cooling"
    else -> "Idle"
  }

  /**
   * Whether a light dims: Visor's `dimmable`, from Home Assistant's color modes. From a Visor
   * that doesn't send it, a guess: Home Assistant sends brightness only while a dimmable light is
   * on, so an off one counts when it has a white range or a color.
   */
  fun dimmable(entity: Entity) = entity.kind == EntityKind.LIGHT && (
    entity.dimmable ?: (entity.brightness != null || entity.minColorTemp != null || entity.colorTemp != null || entity.rgb != null)
    )

  fun unavailable(entity: Entity) = entity.state == "unavailable" || entity.state == "unknown"

  /** The whites a light can make, from its color temperature range. */
  fun whitesFor(entity: Entity): List<White> {
    val min = entity.minColorTemp ?: return emptyList()
    val max = entity.maxColorTemp ?: return emptyList()
    return WHITES.filter { it.kelvin >= min && it.kelvin <= max }
  }

  /** What color a light is giving off: its RGB, else its nearest white, else a soft white. */
  fun bulbColor(entity: Entity): Int {
    entity.rgb?.let { (r, g, b) ->
      return (0xff shl 24) or (channel(r) shl 16) or (channel(g) shl 8) or channel(b)
    }
    val kelvin = entity.colorTemp ?: return WHITES[1].color
    return WHITES.minBy { abs(it.kelvin - kelvin) }.color
  }

  private fun channel(value: Double) = value.roundToInt().coerceIn(0, 255)

  private fun capital(text: String) = text.replaceFirstChar { it.uppercaseChar() }.replace('_', ' ')

  /** A tile's second line: "On, 80%", "Locked", "Heating to 70°, 68° now". */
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

  /** A thermostat's icon, its color token and its status line, as the tile and the screen show them. */
  data class ClimateStatus(val icon: String, val color: String, val text: String)

  /**
   * The status follows what the thermostat is doing, then its mode: "Heating to 71°" with an orange
   * flame, "Cooling to 71°" with a blue snowflake, "Idle, cool at 71°" with the mode's icon in muted,
   * or "Off" with the power icon.
   */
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

  /** The status without its temperature, for a small card under the big number: "Idle, cool", "Heating", "Off". */
  fun climateShort(entity: Entity): String = climateStatus(entity).text.substringBefore(" at ").substringBefore(" to ")

  /** The color token a thermostat's mode works in: cooling blue, heating orange, the rest the accent. */
  fun modeColor(entity: Entity) = when {
    entity.hvacAction == "cooling" || entity.state == "cool" -> "blue"
    entity.hvacAction == "heating" || entity.state == "heat" -> "orange"
    entity.state == "off" -> "dim"
    else -> "accent"
  }

  /** A climate mode's icon. */
  /**
   * A thermostat's tone by its mode, whatever it's doing, as the web's dial: cool blue, heat orange,
   * heat-and-cool or auto the theme's accent, and none (neutral) when off.
   */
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

  /** What a thermostat reads: "68° now, 41% humidity", or null when Home Assistant gives neither. */
  fun climateReading(entity: Entity): String? = listOfNotNull(
    entity.current?.let { "${Formats.halfDegrees(it)} now" },
    entity.humidity?.let { "${it.roundToInt()}% humidity" },
  ).joinToString(", ").ifEmpty { null }

  /** A tile's second line for a thermostat: its status, then what it reads. */
  fun climateText(entity: Entity): String = listOfNotNull(climateStatus(entity).text, climateReading(entity)).joinToString(", ")

  /**
   * Home Assistant's names said as words in sentence case: `heat_cool` is "Heat and cool",
   * `fan_only` "Fan only", `NoHold` "No hold", `PermanentHold` "Permanent hold".
   */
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

  /** A cover's icon by its device class: a desk lift or anything unknown gets up and down arrows. */
  fun coverIcon(entity: Entity) = when (entity.deviceClass) {
    "garage" -> "garage"
    "gate" -> "fence"
    "door" -> "door"
    "window" -> "window"
    "blind", "shade", "shutter", "curtain", "awning" -> "blinds"
    else -> "arrowUpDown"
  }

  /** Whether a lock or cover reads as open, which the frame marks in the warning color. */
  fun isOpen(entity: Entity) = entity.state == "unlocked" || entity.state == "open" || entity.state == "opening"

  /**
   * The call a lock's button makes, which Visor answers with a question first. A cover has none:
   * its state may be only a guess (a template cover), so its buttons always say what they do.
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

  /**
   * How long an entity has been as it is, after its state's word: "On for 12 m" under an hour,
   * then "Home since 5:12 PM". None when Visor didn't say when it changed.
   */
  fun lastedSince(entity: Entity, state: String, now: Long, formats: Formats): String? {
    val at = entity.since ?: return null
    if (state == "unavailable" || state == "unknown") return null
    val word = stateText(entity, state)
    return if (now - at < HOUR_MS) "$word for ${Formats.lasted(now - at)}" else "$word since ${formats.since(at, now)}"
  }

  /** A switch's draw: "1.2 kW" from a thousand watts up, else as its sensor reads. */
  fun powerText(power: Power): String {
    if (power.unit == "W" && abs(power.value) >= 1000) return "${"%.1f".format(Locale.US, power.value / 1000)} kW"
    val rounded = (power.value * 10).roundToInt() / 10.0
    val number = if (rounded % 1.0 == 0.0) rounded.roundToInt().toString() else rounded.toString()
    return "$number ${power.unit}"
  }

  /** Whether an alarm is armed or on its way to it, when Disarm is what it offers. */
  fun isArmed(entity: Entity) = entity.state.startsWith("armed_") || entity.state in setOf("arming", "pending", "triggered")

  /** The code an alarm wants with this call, to disarm or to arm when it asks for that too, if any. */
  fun codeFor(entity: Entity, arming: Boolean): String? = if (!arming || entity.codeToArm) entity.code else null

  private val SHEETS = setOf(EntityKind.SWITCH, EntityKind.BINARY_SENSOR, EntityKind.SCENE, EntityKind.ALARM, EntityKind.PERSON)

  /** Whether an entity's card opens a sheet over the tab: the smaller kinds, and the covers that ask first. */
  fun hasSheet(entity: Entity) = if (entity.kind == EntityKind.COVER) entity.sensitive else entity.kind in SHEETS

  private const val HOUR_MS = 3_600_000L

  /** A climate mode, fan mode or preset as the choices say it. */
  fun modeLabel(mode: String) = humanize(mode)

  /** One thermostat step: half a degree in Celsius, a degree in Fahrenheit. */
  fun climateStep(entity: Entity) = if (entity.unit == "°C") 0.5 else 1.0
}
