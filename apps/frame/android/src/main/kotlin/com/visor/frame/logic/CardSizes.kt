package com.visor.frame.logic

import com.visor.frame.data.Instants
import com.visor.frame.data.Series
import com.visor.frame.generated.FrameCardRules
import com.visor.frame.generated.FrameLayoutContract
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

/** Port of `@visor/shared/frame-cards`, tested against generated `FrameCardRules.SIZE_CASES`. */
object CardSizes {
  enum class Climate { NUMBER, ROW, DIAL }
  enum class WeatherNow { SMALL, MEDIUM, LARGE }

  fun climate(w: Int, h: Int) = when {
    w >= 5 && h >= 4 -> Climate.DIAL
    w >= 6 -> Climate.ROW
    else -> Climate.NUMBER
  }

  fun sensorGraph(w: Int) = w >= 5

  fun lightBar(h: Int) = h >= 4

  fun stepButtons(w: Int, h: Int) = w >= 4 && h >= 3

  fun lightBarBeside(w: Int) = w >= 5

  fun nextUp(w: Int, h: Int) = w >= 8 && h >= 4

  fun titled(h: Int) = h >= 2

  fun needsList(w: Int, h: Int) = w >= 4 && h >= 3

  fun weatherNow(w: Int, h: Int) = when {
    w >= 4 && h >= 6 -> WeatherNow.LARGE
    w >= 4 && h >= 3 -> WeatherNow.MEDIUM
    else -> WeatherNow.SMALL
  }

  fun cameraLive(w: Int, h: Int) = w >= 4 && h >= 3

  /**
   * How many of the next 12 hours fit across the next-hours card, a column at least 56 px wide: its
   * cells, 80 px or the 79 under area chips, less the card's 16 px of margin and 40 of padding.
   */
  fun hours(w: Int, cell: Int = FrameLayoutContract.CELL) = ((w * cell - 56) / 56).coerceIn(3, 12)

  data class ServerLook(val row: Boolean, val os: Boolean, val details: Boolean, val foot: Boolean)

  fun server(w: Int, h: Int) = ServerLook(row = h < 3, os = h >= 5, details = h >= 4, foot = h >= 4 && w >= 5)
}

/**
 * Thermostat dial arc in Android angles (0° right, clockwise): 135° (lower left) through 270°
 * sweep to 45° (lower right).
 */
object Dial {
  const val START = 135f
  const val SWEEP = 270f

  /** The ring's width, a share of the dial's diameter. */
  const val STROKE = 0.06f

  enum class Steps { GAP, SIDES, BELOW }

  /** The dial's box is this tall for its width (the web's 200 by 181 view box). */
  const val RATIO = 181f / 200f

  /** The ring's radius, a share of the diameter, round the box's top centre at half the width. */
  const val RING = 0.4f

  /** A dial card's parts in px at scale 1, as the web's `DIAL_PARTS`. */
  const val PAD_TOP = 14f
  const val PAD_SIDE = 18f
  const val PAD_BOTTOM = 12f
  const val TITLE = 48f
  const val MODES = 12f + 56f
  const val FOOTER = 12f + 22f
  const val STEP = 56f
  const val STEP_GAP = 16f
  private const val CLEAR = 8f

  // The open gap at the bottom between the arc's round ends, a share of the diameter.
  private val GAP_WIDTH = (2 * 80 * Math.sqrt(0.5).toFloat() - 12) / 200f

  data class Plan(val diameter: Float, val steps: Steps, val footer: Boolean)

  data class Text(val action: Float, val target: Float, val now: Float, val unit: Float)

  fun text(diameter: Float, scale: Float) = Text(
    action = (0.075f * diameter).coerceIn(14 * scale, 22 * scale),
    target = 0.28f * diameter,
    now = (0.06f * diameter).coerceIn(13 * scale, 18 * scale),
    unit = (0.25f * 0.28f * diameter).coerceIn(14 * scale, 22 * scale),
  )

  private fun middleHeight(diameter: Float, scale: Float): Float {
    val text = text(diameter, scale)
    return 1.2f * text.action + 4 * scale + text.target + 6 * scale + 1.2f * text.now
  }

  private fun gapFits(diameter: Float, scale: Float): Boolean {
    val step = STEP * scale
    val wide = 2 * step + STEP_GAP * scale <= GAP_WIDTH * diameter
    val middleBottom = diameter / 2 + middleHeight(diameter, scale) / 2
    return wide && middleBottom + CLEAR * scale <= RATIO * diameter - step
  }

  fun planFor(width: Float, height: Float, scale: Float): Plan {
    val step = STEP * scale
    val gap = STEP_GAP * scale
    val tall = height / RATIO
    val whole = min(width, tall)
    if (gapFits(whole, scale)) return Plan(whole, Steps.GAP, true)
    val sides = min(width - 2 * (step + gap), tall)
    val below = min(width, (height - step - gap) / RATIO)
    return if (sides >= below) Plan(sides, Steps.SIDES, true) else Plan(below, Steps.BELOW, true)
  }

  /** Mirrors web `dialPlan`: drops the footer before the dial shrinks under 200 px. */
  fun plan(width: Float, height: Float, scale: Float, footer: Boolean): Plan {
    val inner = width - 2 * PAD_SIDE * scale
    val room = height - (PAD_TOP + PAD_BOTTOM + TITLE + MODES) * scale
    if (!footer) return planFor(inner, room, scale).copy(footer = false)
    val withFooter = planFor(inner, room - FOOTER * scale, scale)
    if (withFooter.diameter >= 200 * scale) return withFooter
    val without = planFor(inner, room, scale)
    return if (without.diameter > withFooter.diameter) without.copy(footer = false) else withFooter
  }

  fun range(unit: String?): Pair<Double, Double> =
    if (unit == "°C") FrameCardRules.DIAL_CELSIUS else FrameCardRules.DIAL_FAHRENHEIT

  fun fraction(value: Double, range: Pair<Double, Double>) =
    ((value - range.first) / (range.second - range.first)).coerceIn(0.0, 1.0).toFloat()

  fun valueAt(x: Float, y: Float, cx: Float, cy: Float, range: Pair<Double, Double>, step: Double): Double {
    val angle = (Math.toDegrees(atan2((y - cy).toDouble(), (x - cx).toDouble())) + 360) % 360
    var along = (angle - START + 360) % 360
    // Points in the open bottom gap clamp to the nearer end of the arc.
    if (along > SWEEP) along = if (along > SWEEP + (360 - SWEEP) / 2) 0.0 else SWEEP.toDouble()
    val raw = range.first + along / SWEEP * (range.second - range.first)
    return ((raw / step).roundToInt() * step).coerceIn(range.first, range.second)
  }
}

object SensorText {
  fun number(state: String): Double? = state.toDoubleOrNull()?.takeIf { it.isFinite() }

  fun value(value: Double, unit: String?): String {
    val rounded = (value * 10).roundToInt() / 10.0
    val text = if (rounded % 1.0 == 0.0) rounded.toInt().toString() else rounded.toString()
    return when {
      unit == null || unit.isEmpty() -> text
      unit.startsWith("°") -> "$text°"
      unit == "%" -> "$text%"
      else -> "$text $unit"
    }
  }

  private fun today(series: Series, now: Long, formats: Formats) =
    series.points.filter { it.first >= formats.dayStart(now) }.takeIf { it.size >= 2 } ?: series.points

  fun range(series: Series, now: Long, formats: Formats): String? {
    val points = today(series, now, formats)
    if (points.isEmpty()) return null
    val low = points.minOf { it.second }
    val high = points.maxOf { it.second }
    val period = if (points.first().first >= formats.dayStart(now)) "today" else "in 24 hours"
    return "${value(low, series.unit)} to ${value(high, series.unit)} $period"
  }

  fun trend(series: Series, current: Double, now: Long, formats: Formats): String? {
    val points = series.points
    if (points.isEmpty()) return null
    val then = points.lastOrNull { it.first <= now - 6 * Instants.HOUR } ?: points.first()
    val change = current - then.second
    val span = max(points.maxOf { it.second } - points.minOf { it.second }, 0.001)
    if (abs(change) < max(span / 20, 0.05)) return "Steady"
    val unitless = value(abs(change), series.unit)
    return "${if (change > 0) "Up" else "Down"} $unitless since ${formats.hour(then.first)}"
  }

  /**
   * Monotone cubic (Fritsch and Carlson) control points for each segment i -> i + 1; requires
   * increasing x.
   */
  fun monotone(points: List<Pair<Float, Float>>): List<Pair<Pair<Float, Float>, Pair<Float, Float>>> {
    val n = points.size
    if (n < 2) return emptyList()
    val dx = (0 until n - 1).map { points[it + 1].first - points[it].first }
    val slope = (0 until n - 1).map { if (dx[it] == 0f) 0f else (points[it + 1].second - points[it].second) / dx[it] }
    val tangent = FloatArray(n)
    tangent[0] = slope[0]
    tangent[n - 1] = slope[n - 2]
    for (i in 1 until n - 1) tangent[i] = if (slope[i - 1] * slope[i] <= 0f) 0f else (slope[i - 1] + slope[i]) / 2
    // Tangents held where they'd make a segment overshoot.
    for (i in 0 until n - 1) {
      if (slope[i] == 0f) {
        tangent[i] = 0f
        tangent[i + 1] = 0f
        continue
      }
      val a = tangent[i] / slope[i]
      val b = tangent[i + 1] / slope[i]
      val h = a * a + b * b
      if (h > 9f) {
        val t = 3f / kotlin.math.sqrt(h)
        tangent[i] = t * a * slope[i]
        tangent[i + 1] = t * b * slope[i]
      }
    }
    return (0 until n - 1).map { i ->
      val (x0, y0) = points[i]
      val (x1, y1) = points[i + 1]
      val third = dx[i] / 3
      (x0 + third to y0 + tangent[i] * third) to (x1 - third to y1 - tangent[i + 1] * third)
    }
  }

  fun plot(series: Series, width: Float, height: Float): List<Pair<Float, Float>> {
    val points = series.points
    if (points.size < 2) return emptyList()
    val first = points.first().first
    val last = points.last().first
    val low = points.minOf { it.second }
    val high = points.maxOf { it.second }
    val span = if (high - low > 0) high - low else 1.0
    val top = height * 0.075f
    val usable = height * 0.775f
    return points.map { (at, value) ->
      val x = if (last > first) (at - first).toFloat() / (last - first) * width else 0f
      x to (top + usable - ((value - low) / span).toFloat() * usable)
    }
  }

  fun color(unit: String?) = when {
    unit != null && unit.startsWith("°") -> "blue"
    unit == "%" -> "purple"
    else -> "accent"
  }
}
