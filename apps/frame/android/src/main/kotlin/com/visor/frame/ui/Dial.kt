package com.visor.frame.ui

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.TextView
import com.visor.frame.data.Series
import com.visor.frame.logic.Dial
import com.visor.frame.logic.SensorText
import com.visor.frame.theme.Tokens
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.min
import kotlin.math.sin

/**
 * The thermostat's dial, as `CardSizes.dc.html` draws it: a three-quarter track, the stretch on the
 * side the thermostat works from in the mode's color, and a thumb at the target. A finger on the
 * ring drags the thumb to a new target, in the thermostat's steps; [onDrag] hears each new value and
 * [onRelease] the last. Drawn with Canvas only; nothing moves unless a finger does.
 */
@SuppressLint("ClickableViewAccessibility")
class DialView(context: Context, private val ui: Ui) : View(context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { strokeCap = Paint.Cap.ROUND }
  private val oval = RectF()
  private var range = 50.0 to 90.0
  private var value: Double? = null
  private var step = 1.0
  private var tone = 0
  private var fromEnd = false
  private var dragging = false

  var onDrag: (Double) -> Unit = {}
  var onRelease: () -> Unit = {}

  init {
    ui.bind(this) { invalidate() }
  }

  /**
   * Shows `value` on `range` in `tone`. A cooling thermostat's stretch runs from the target to the
   * top of the range, a heating one's from the bottom to the target.
   */
  fun set(value: Double?, range: Pair<Double, Double>, step: Double, tone: Int, fromEnd: Boolean) {
    if (value == this.value && range == this.range && tone == this.tone && fromEnd == this.fromEnd) return
    this.value = value
    this.range = range
    this.step = step
    this.tone = tone
    this.fromEnd = fromEnd
    contentDescription = value?.let { "Target ${it}" }
    invalidate()
  }

  // As the web's view box: the ring round the box's top centre, its width a share of the diameter.
  private val stroke get() = width * Dial.STROKE
  private val radius get() = width * Dial.RING

  override fun onDraw(canvas: Canvas) {
    val t = ui.tokens
    val cx = width / 2f
    val cy = width / 2f
    oval.set(cx - radius, cy - radius, cx + radius, cy + radius)
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = stroke
    paint.color = t["border-subtle"]
    canvas.drawArc(oval, Dial.START, Dial.SWEEP, false, paint)
    val current = value ?: return
    val at = Dial.fraction(current, range) * Dial.SWEEP
    paint.color = tone
    if (fromEnd) canvas.drawArc(oval, Dial.START + at, Dial.SWEEP - at, false, paint)
    else canvas.drawArc(oval, Dial.START, at, false, paint)
    val angle = Math.toRadians((Dial.START + at).toDouble())
    val x = cx + radius * cos(angle).toFloat()
    val y = cy + radius * sin(angle).toFloat()
    paint.style = Paint.Style.FILL
    paint.color = t["text"]
    // The knob: 8 of the box's 200, ringed 3 in the mode's color.
    canvas.drawCircle(x, y, width * 0.04f, paint)
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = width * 0.015f
    paint.color = tone
    canvas.drawCircle(x, y, width * 0.04f, paint)
  }

  override fun onTouchEvent(event: MotionEvent): Boolean {
    if (value == null) return false
    val cx = width / 2f
    val cy = width / 2f
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        // Only a finger on the ring, give or take a fingertip, takes the thumb.
        val off = hypot(event.x - cx, event.y - cy) - radius
        dragging = kotlin.math.abs(off) <= ui.pxf(36f)
        if (!dragging) return false
        parent?.requestDisallowInterceptTouchEvent(true)
        move(event, cx, cy)
      }
      MotionEvent.ACTION_MOVE -> if (dragging) move(event, cx, cy)
      MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> if (dragging) {
        // Where the finger lifts counts, even if the moves before it were batched away.
        if (event.actionMasked == MotionEvent.ACTION_UP) move(event, cx, cy)
        dragging = false
        onRelease()
      }
    }
    return dragging || event.actionMasked == MotionEvent.ACTION_UP
  }

  private fun move(event: MotionEvent, cx: Float, cy: Float) {
    val next = Dial.valueAt(event.x, event.y, cx, cy, range, step)
    if (next == value) return
    value = next
    invalidate()
    onDrag(next)
  }

  /** As wide as its diameter and [Dial.RATIO] of that tall, the web's box. */
  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    val diameter = MeasureSpec.getSize(widthMeasureSpec)
    setMeasuredDimension(diameter, Math.round(diameter * Dial.RATIO))
  }
}

/**
 * The dial, its words in the middle and its minus and plus, laid out as the web's `.dial-area`
 * lays out a [Dial.Plan]: the dial's box ([Dial.RATIO] as tall as it's wide) centred in the area;
 * the steps in the ring's open bottom, beside the box or in a row under it, 16 px from it. The
 * words sit centred on the ring's centre, sized and spaced as `cards.css` sets them.
 */
class DialArea(
  private val ui: Ui,
  private val dial: DialView,
  private val middle: View,
  private val status: TextView,
  private val number: View,
  private val target: TextView,
  private val unit: TextView,
  private val reading: TextView,
  private val lower: View,
  private val raise: View,
) : ViewGroup(ui.context) {
  /** The plan for the area's size: the diameter and where the steps go, as the web's. */
  private var plan = Dial.Plan(0f, Dial.Steps.GAP, true)

  /** Whether there's a reading to show. */
  var hasReading = true
  private val scale get() = ui.pxf(1f)
  private val step get() = Math.round(Dial.STEP * scale)
  private val gap get() = Math.round(Dial.STEP_GAP * scale)

  init {
    for (child in listOf(dial, middle, lower, raise)) addView(child)
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    val width = MeasureSpec.getSize(widthMeasureSpec)
    val height = MeasureSpec.getSize(heightMeasureSpec)
    // The web's plan for the space this area has, which on the owner's cards is the web's own.
    plan = Dial.planFor(width.toFloat(), height.toFloat(), scale)
    // As the web, whose dial's font size is the diameter, floored.
    val diameter = plan.diameter.toInt().coerceAtLeast(0)
    sizeWords(diameter)
    val free = MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED)
    // In an area too short for all three lines, what it's doing goes first, then the reading.
    status.shown(true)
    middle.measure(free, free)
    if (middle.measuredHeight > height) {
      status.shown(false)
      middle.measure(free, free)
    }
    if (middle.measuredHeight > height && hasReading) {
      reading.shown(false)
      middle.measure(free, free)
    }
    dial.measure(MeasureSpec.makeMeasureSpec(diameter, MeasureSpec.EXACTLY), free)
    val side = MeasureSpec.makeMeasureSpec(step, MeasureSpec.EXACTLY)
    lower.measure(side, side)
    raise.measure(side, side)
    setMeasuredDimension(width, height)
  }

  /**
   * The words at the web's sizes for a diameter, each in a line box as CSS draws it: the glyphs
   * centred in `line` times the size, which Android's text, without its font padding, gets by
   * margins. The target's line box is 1em, a little shorter than Android's; the difference sits
   * evenly above and below it, so the middle, centred whole, puts it where the web does.
   */
  private fun sizeWords(diameter: Int) {
    val text = Dial.text(diameter.toFloat(), scale)
    status.sizePx(text.action)
    target.sizePx(text.target)
    unit.sizePx(text.unit)
    reading.sizePx(text.now)
    lineBox(status, 1.2f, 0f)
    // The target's row 4 px under what it's doing; the reading 6 px under the target.
    (number.layoutParams as LinearLayout.LayoutParams).topMargin = Math.round(4 * scale)
    lineBox(reading, 1.2f, 6 * scale)
    // The unit at the target's top, 0.12 of its own size down, in its 1em line box: measured from
    // Android's taller box round the target.
    val above = (natural(target) - text.target) / 2
    (unit.layoutParams as LinearLayout.LayoutParams).topMargin = Math.round(above + 0.12f * text.unit + (text.unit - natural(unit)) / 2).coerceAtLeast(0)
    reading.shown(hasReading)
  }

  private fun natural(text: TextView) = text.paint.fontMetricsInt.let { it.descent - it.ascent }.toFloat()

  private fun lineBox(text: TextView, line: Float, above: Float) {
    val extra = ((line * text.textSize - natural(text)) / 2).coerceAtLeast(0f)
    (text.layoutParams as LinearLayout.LayoutParams).apply {
      topMargin = Math.round(above + extra)
      bottomMargin = Math.round(extra)
    }
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    val diameter = dial.measuredWidth
    val box = dial.measuredHeight
    val (left, top) = when (plan.steps) {
      Dial.Steps.GAP -> (width - diameter) / 2 to (height - box) / 2
      Dial.Steps.SIDES -> (width - diameter) / 2 to (height - box) / 2
      Dial.Steps.BELOW -> (width - diameter) / 2 to (height - box - gap - step) / 2
    }
    dial.layout(left, top, left + diameter, top + box)
    val cx = left + diameter / 2
    val cy = top + diameter / 2
    // Centred on the ring's centre, and inside the area, which only a very short card makes it move for.
    val middleTop = (cy - middle.measuredHeight / 2).coerceIn(0, maxOf(0, height - middle.measuredHeight))
    middle.layout(cx - middle.measuredWidth / 2, middleTop, cx - middle.measuredWidth / 2 + middle.measuredWidth, middleTop + middle.measuredHeight)
    val (lx, ly) = when (plan.steps) {
      Dial.Steps.GAP -> cx - gap / 2 - step to top + box - step
      Dial.Steps.SIDES -> left - gap - step to (height - step) / 2
      Dial.Steps.BELOW -> cx - gap / 2 - step to top + box + gap
    }
    val rx = if (plan.steps == Dial.Steps.SIDES) left + diameter + gap else cx + gap - gap / 2
    lower.layout(lx, ly, lx + step, ly + step)
    raise.layout(rx, ly, rx + step, ly + step)
  }
}

/**
 * A sensor's last day as a smooth curve ([SensorText.monotone]) with a flat fill under it at
 * 0.25, drawn once per history update across the view. Its left 15% fades in. It draws into its
 * own hardware layer, which the fade's mask needs, so the curve is drawn again only when it
 * changes rather than each time the screen draws.
 */
class GraphView(context: Context, private val ui: Ui) : View(context) {
  private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeJoin = Paint.Join.ROUND
    strokeCap = Paint.Cap.ROUND
  }
  private val area = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
  private val fade = Paint(Paint.ANTI_ALIAS_FLAG).apply { xfermode = android.graphics.PorterDuffXfermode(android.graphics.PorterDuff.Mode.DST_IN) }
  private val path = Path()
  private val fill = Path()
  private var series: Series? = null
  var color: String = "accent"

  init {
    setLayerType(View.LAYER_TYPE_HARDWARE, null)
    ui.bind(this) { invalidate() }
  }

  fun set(next: Series?) {
    if (next == series) return
    series = next
    invalidate()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    // A deliberate exception to DESIGN.md's no-gradients rule, for graphs only, as the owner asked:
    // an alpha mask that fades the graph's left edge in, never a gradient in color.
    fade.shader = android.graphics.LinearGradient(0f, 0f, w * 0.15f, 0f, 0x00000000, 0xff000000.toInt(), android.graphics.Shader.TileMode.CLAMP)
  }

  override fun onDraw(canvas: Canvas) {
    val points = series?.let { SensorText.plot(it, width.toFloat(), height.toFloat()) } ?: return
    if (points.size < 2) return
    path.reset()
    path.moveTo(points[0].first, points[0].second)
    SensorText.monotone(points).forEachIndexed { i, (a, b) -> path.cubicTo(a.first, a.second, b.first, b.second, points[i + 1].first, points[i + 1].second) }
    fill.set(path)
    fill.lineTo(points.last().first, height.toFloat())
    fill.lineTo(points.first().first, height.toFloat())
    fill.close()
    val tone = ui.tokens[color]
    area.color = Tokens.withAlpha(tone, 0.25)
    canvas.drawPath(fill, area)
    line.color = tone
    line.strokeWidth = ui.pxf(2f)
    canvas.drawPath(path, line)
    canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), fade)
  }
}
