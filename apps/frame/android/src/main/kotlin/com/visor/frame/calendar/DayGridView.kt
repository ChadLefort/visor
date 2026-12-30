package com.visor.frame.calendar

import android.content.Context
import android.view.MotionEvent
import android.view.SoundEffectConstants
import android.view.View
import android.view.ViewConfiguration
import com.visor.frame.logic.Formats
import com.visor.frame.ui.Ui
import kotlin.math.abs

abstract class DayGridView(
  context: Context,
  protected val ui: Ui,
  protected val formats: Formats,
  private val headerHeight: Float,
) : View(context) {
  protected var days: List<DayKey> = emptyList()
    private set
  protected var selected: DayKey? = null
    private set
  protected var today: DayKey? = null
    private set
  protected var heads = CalendarLogic.weekdayHeads(formats)
    private set
  protected var pressedIndex = -1
    private set
  protected val head get() = ui.pxf(headerHeight)

  private val slop = ViewConfiguration.get(context).scaledTouchSlop
  private var downX = 0f
  private var downY = 0f

  init {
    isClickable = true
    ui.bind(this) { invalidate() }
  }

  protected abstract fun picked(day: DayKey)

  protected fun show(days: List<DayKey>, selected: DayKey, today: DayKey) {
    this.days = days
    this.selected = selected
    this.today = today
    heads = CalendarLogic.weekdayHeads(formats)
    press(-1)
  }

  private fun press(index: Int) {
    pressedIndex = index
    invalidate()
  }

  private fun cellAt(x: Float, y: Float): Int {
    if (days.size != 42 || width <= 0 || height <= 0) return -1
    if (y < head || x < 0f || x >= width || y >= height) return -1
    val col = ((x / width) * 7f).toInt().coerceIn(0, 6)
    val row = (((y - head) / (height - head)) * 6f).toInt().coerceIn(0, 5)
    return row * 7 + col
  }

  override fun performClick(): Boolean {
    super.performClick()
    return true
  }

  override fun onTouchEvent(event: MotionEvent): Boolean {
    val index = pressedIndex
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        downX = event.x
        downY = event.y
        press(cellAt(event.x, event.y))
        return pressedIndex >= 0
      }
      MotionEvent.ACTION_MOVE -> {
        if (index < 0) return false
        if (abs(event.x - downX) <= slop && abs(event.y - downY) <= slop && cellAt(event.x, event.y) == index) return true
        press(-1)
      }
      MotionEvent.ACTION_UP -> {
        if (index < 0) return false
        press(-1)
        if (cellAt(event.x, event.y) == index) {
          playSoundEffect(SoundEffectConstants.CLICK)
          performClick()
          picked(days[index])
        }
        return true
      }
      MotionEvent.ACTION_CANCEL -> press(-1)
    }
    return false
  }
}
