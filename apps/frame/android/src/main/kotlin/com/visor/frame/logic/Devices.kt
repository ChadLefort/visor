package com.visor.frame.logic

import com.visor.frame.data.Entity
import kotlin.math.abs
import kotlin.math.roundToInt

data class FanSpeed(val percent: Int, val label: String)

object Devices {
  private const val MOST_SPEEDS = 6
  private val QUARTERS = listOf(25, 50, 75, 100)

  // oxlint-disable-next-line visor/comments -- mirrors the shared TypeScript rule
  /** As `@visor/shared/frame/frame-fans` gives them, checked against its cases in SharedCasesTest. */
  fun fanSpeeds(entity: Entity): List<FanSpeed> {
    val count = entity.speeds ?: return emptyList()
    if (count < 2) return emptyList()
    if (count > MOST_SPEEDS) return QUARTERS.map { FanSpeed(it, "$it%") }
    return (1..count).map { FanSpeed((it * 100.0 / count).roundToInt(), "$it") }
  }

  fun fanSpeedAt(entity: Entity, percent: Double?): Int? {
    val speeds = fanSpeeds(entity)
    if (speeds.isEmpty() || percent == null || percent <= 0) return null
    return speeds.indices.minBy { abs(speeds[it].percent - percent) }
  }

  fun fanStatus(entity: Entity, on: Boolean, percent: Double? = entity.percentage): String {
    if (!on) return "Off"
    val at = fanSpeedAt(entity, percent) ?: return "On"
    return if ((entity.speeds ?: 0) > MOST_SPEEDS) "On, ${(percent ?: 0.0).roundToInt()}%" else "Speed ${at + 1} of ${entity.speeds}"
  }

  fun fanHasView(entity: Entity) =
    fanSpeeds(entity).isNotEmpty() || entity.oscillating != null || entity.direction != null || (entity.presets?.size ?: 0) > 1

  fun coverHasView(entity: Entity) = entity.position != null || entity.tilt != null

  fun coverWords(entity: Entity) = if (entity.deviceClass != null) "Open" to "Close" else "Up" to "Down"

  val POSITION_STEPS = listOf(0, 25, 50, 75, 100)

  val TILTS = listOf(0 to "Closed", 50 to "Half", 100 to "Open")

  fun tiltAt(tilt: Double) = TILTS.minBy { abs(it.first - tilt) }.first

  fun positionText(position: Int) = when {
    position <= 0 -> "Closed"
    position >= 100 -> "Open"
    else -> "$position% open"
  }

  fun openAt(share: Float) = ((100 - share.coerceIn(0f, 1f) * 100) / 5).roundToInt() * 5

  fun speedsFit(entity: Entity, width: Float, scale: Float): Boolean {
    val count = fanSpeeds(entity).size
    return count > 0 && width - 72 * scale >= (count * 48 + (count - 1) * 2) * scale
  }
}
