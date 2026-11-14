package com.visor.frame.logic

import com.visor.frame.data.Entity
import kotlin.math.abs
import kotlin.math.roundToInt

/** A fan speed: the percent it sets and its label. */
data class FanSpeed(val percent: Int, val label: String)

/** How the frame reads covers and fans for their screens, as the web page's `home/devices.ts`. */
object Devices {
  // More speeds than this show as quarter steps rather than a button each.
  private const val MOST_SPEEDS = 6
  private val QUARTERS = listOf(25, 50, 75, 100)

  /** A fan's speeds: 1 to 4, or 25% to 100% for many. */
  fun fanSpeeds(entity: Entity): List<FanSpeed> {
    val count = entity.speeds ?: return emptyList()
    if (count < 2) return emptyList()
    if (count > MOST_SPEEDS) return QUARTERS.map { FanSpeed(it, "$it%") }
    return (1..count).map { FanSpeed((it * 100.0 / count).roundToInt(), "$it") }
  }

  /** The speed a fan at `percent` is nearest, as an index into [fanSpeeds], or null when off. */
  fun fanSpeedAt(entity: Entity, percent: Double?): Int? {
    val speeds = fanSpeeds(entity)
    if (speeds.isEmpty() || percent == null || percent <= 0) return null
    return speeds.indices.minBy { abs(speeds[it].percent - percent) }
  }

  /** A fan's line under its name: "Speed 2 of 4", "On, 40%", "On" or "Off". */
  fun fanStatus(entity: Entity, on: Boolean, percent: Double? = entity.percentage): String {
    if (!on) return "Off"
    val at = fanSpeedAt(entity, percent) ?: return "On"
    return if ((entity.speeds ?: 0) > MOST_SPEEDS) "On, ${(percent ?: 0.0).roundToInt()}%" else "Speed ${at + 1} of ${entity.speeds}"
  }

  /** Whether a fan does more than turn on and off, so its card opens a screen of its own. */
  fun fanHasView(entity: Entity) =
    fanSpeeds(entity).isNotEmpty() || entity.oscillating != null || entity.direction != null || (entity.presets?.size ?: 0) > 1

  /** Whether a cover reports where it is or its tilt, so its card opens a screen of its own. */
  fun coverHasView(entity: Entity) = entity.position != null || entity.tilt != null

  /** A door, a window or blinds open and close; a cover with no device class, like a desk lift, goes up and down. */
  fun coverWords(entity: Entity) = if (entity.deviceClass != null) "Open" to "Close" else "Up" to "Down"

  /** The position's steps on a cover's screen. */
  val POSITION_STEPS = listOf(0, 25, 50, 75, 100)

  /** The tilts a cover's screen offers. */
  val TILTS = listOf(0 to "Closed", 50 to "Half", 100 to "Open")

  /** The tilt choice nearest `tilt`. */
  fun tiltAt(tilt: Double) = TILTS.minBy { abs(it.first - tilt) }.first

  /** A cover's position in words: "Closed", "Open" or "40% open". */
  fun positionText(position: Int) = when {
    position <= 0 -> "Closed"
    position >= 100 -> "Open"
    else -> "$position% open"
  }

  /** How open a finger `share` of the way down the window sets it, in steps of 5. */
  fun openAt(share: Float) = ((100 - share.coerceIn(0f, 1f) * 100) / 5).roundToInt() * 5

  /** Whether a fan card's row `width` px wide has room for its speeds by the switch, 48 px each at `scale`. */
  fun speedsFit(entity: Entity, width: Float, scale: Float): Boolean {
    val count = fanSpeeds(entity).size
    return count > 0 && width - 72 * scale >= (count * 48 + (count - 1) * 2) * scale
  }
}
