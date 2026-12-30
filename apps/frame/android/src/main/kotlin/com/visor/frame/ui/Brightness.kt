package com.visor.frame.ui

import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.widget.LinearLayout
import android.widget.TextView
import com.visor.frame.logic.LightSteps
import kotlin.math.abs

class StepTouch(private val view: View, private val ui: Ui, private val level: () -> Int, private val onMove: (Int) -> Unit, private val onRelease: () -> Unit) {
  var steps: List<Int> = LightSteps.DEFAULT
  private val slop = ViewConfiguration.get(view.context).scaledTouchSlop
  private var start = 0f
  private var dragging = false

  fun touch(event: MotionEvent, at: Float, length: Float): Boolean {
    val raw = LightSteps.level(at, length)
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        view.parent?.requestDisallowInterceptTouchEvent(true)
        view.isPressed = true
        start = at
        dragging = false
        set(LightSteps.tap(at, length, steps, ui.pxf(LightSteps.REACH)))
      }
      MotionEvent.ACTION_MOVE -> {
        if (!dragging && abs(at - start) > slop) dragging = true
        if (dragging) set(LightSteps.snap(raw, steps))
      }
      MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
        // Where a drag lifts counts, even if the moves before it were batched away; a tap keeps its step.
        if (event.actionMasked == MotionEvent.ACTION_UP && dragging) set(LightSteps.snap(raw, steps))
        view.isPressed = false
        view.parent?.requestDisallowInterceptTouchEvent(false)
        onRelease()
      }
    }
    return true
  }

  private fun set(next: Int) {
    if (next == level()) return
    if (dragging && next in steps) view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
    onMove(next)
  }
}

abstract class StepBar(protected val ui: Ui, drag: LightDrag) : View(ui.context) {
  protected val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  protected val rect = RectF()
  protected var level = 0
    private set
  protected var color = 0
    private set
  protected val touch = StepTouch(this, ui, { level }, drag::move, drag::release)

  var steps: List<Int>
    get() = touch.steps
    set(value) {
      touch.steps = value
      invalidate()
    }

  init {
    isClickable = true
    ui.bind(this) { invalidate() }
  }

  fun set(level: Int, color: Int) {
    if (level == this.level && color == this.color) return
    this.level = level
    this.color = color
    invalidate()
  }
}

fun drawStepMarks(
  canvas: Canvas,
  paint: Paint,
  steps: List<Int>,
  level: Int,
  horizontal: Boolean,
  left: Float,
  top: Float,
  right: Float,
  bottom: Float,
  color: Int,
  onFill: Int,
  ui: Ui,
  skip: ClosedFloatingPointRange<Float>? = null,
) {
  paint.style = Paint.Style.STROKE
  paint.strokeWidth = ui.pxf(2f)
  paint.strokeCap = Paint.Cap.ROUND
  for (step in steps) {
    if (step >= 100) continue
    paint.color = if (step <= level) onFill else color
    if (horizontal) {
      val x = left + (right - left) * step / 100f
      val inset = (bottom - top) * 0.28f
      canvas.drawLine(x, top + inset, x, bottom - inset, paint)
    } else {
      val y = bottom - (bottom - top) * step / 100f
      if (skip != null && y in skip) continue
      val inset = (right - left) * 0.3f
      canvas.drawLine(left + inset, y, right - inset, y, paint)
    }
  }
  paint.style = Paint.Style.FILL
}

class StepButtons(private val ui: Ui, private val onPick: (Int) -> Unit) {
  val view: LinearLayout = ui.row(8f)
  private var steps: List<Int> = emptyList()
  private var lit: Int? = null

  val least: Int get() = ui.touch(48f) * 5 + ui.px(8) * 4

  fun set(steps: List<Int>, level: Int?) {
    if (steps != this.steps) {
      this.steps = steps
      view.removeAllViews()
      for (step in steps) {
        val button = ui.text(16f, "text", 500, lines = 0).apply {
          text = "$step"
          gravity = Gravity.CENTER
          isClickable = true
          contentDescription = "Brightness $step"
          setOnClickListener { onPick(step) }
        }
        view.addView(button, ui.linear(0, ui.touch(48f), 1f))
      }
      lit = -1
    }
    val next = level?.let { LightSteps.lit(it, steps) }
    if (next == lit) return
    lit = next
    val t = ui.tokens
    for (i in 0 until view.childCount) {
      val button = view.getChildAt(i) as TextView
      val on = steps.getOrNull(i) == next
      button.isSelected = on
      button.background = pressable(if (on) ui.shape(t["accent-soft"], 10f, t["accent"]) else ui.shape(t["panel-light"], 10f, t["border"]), ui.shape(t["surface-active"], 10f, t["border"]))
      button.setTextColor(t[if (on) "accent" else "text"])
    }
  }
}
