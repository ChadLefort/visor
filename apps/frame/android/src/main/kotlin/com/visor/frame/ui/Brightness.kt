package com.visor.frame.ui

import android.graphics.Canvas
import android.graphics.Paint
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.widget.LinearLayout
import android.widget.TextView
import com.visor.frame.logic.LightSteps
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * How a brightness slider follows a finger: a tap within 24 px of a step's mark sets exactly that
 * step, elsewhere where it lands; a drag follows the finger and snaps to a step within 3%, with a
 * haptic tick where the frame has one. While a finger holds the slider the tabs don't swipe.
 * [onMove] hears each new level and [onRelease] the end; `level` is what the slider shows now.
 */
class StepTouch(private val view: View, private val ui: Ui, private val level: () -> Int, private val onMove: (Int) -> Unit, private val onRelease: () -> Unit) {
  var steps: List<Int> = LightSteps.DEFAULT
  private val slop = ViewConfiguration.get(view.context).scaledTouchSlop
  private var start = 0f
  private var dragging = false

  /** A touch `at` px along the track from its 0 end, the track `length` px long. */
  fun touch(event: MotionEvent, at: Float, length: Float): Boolean {
    val raw = (at / length.coerceAtLeast(1f) * 100).roundToInt().coerceIn(0, 100)
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        view.parent?.requestDisallowInterceptTouchEvent(true)
        view.isPressed = true
        start = at
        dragging = false
        set(LightSteps.hit(at, length, steps, ui.pxf(24f)) ?: raw)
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

/**
 * The steps' marks on a slider's track: short lines across it at each step, `horizontal` along x,
 * else up from the bottom. Over the fill they're drawn in `onFill`, elsewhere in `color`; none
 * where `skip` (a label's band along the track) is.
 */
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
    // The last step sits at the track's end, where a mark would only touch its edge.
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

/**
 * A light's five steps as buttons in a row, labeled with their numbers: a tap sets that
 * brightness, and the one within 2% of the light's lights up.
 */
class StepButtons(private val ui: Ui, private val onPick: (Int) -> Unit) {
  val view: LinearLayout = ui.row(8f)
  private var steps: List<Int> = emptyList()
  private var lit: Int? = null

  /** The width five buttons need: 48 px each and the gaps. */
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
      button.background = android.graphics.drawable.StateListDrawable().apply {
        addState(intArrayOf(android.R.attr.state_pressed), ui.shape(t["surface-active"], 10f, t["border"]))
        addState(intArrayOf(), if (on) ui.shape(t["accent-soft"], 10f, t["accent"]) else ui.shape(t["panel-light"], 10f, t["border"]))
      }
      button.setTextColor(t[if (on) "accent" else "text"])
    }
  }
}
