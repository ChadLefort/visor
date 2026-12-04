package com.visor.frame.calendar

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.text.TextPaint
import android.text.TextUtils
import android.view.MotionEvent
import android.view.SoundEffectConstants
import android.view.View
import android.view.ViewConfiguration
import com.visor.frame.logic.Formats
import com.visor.frame.theme.Tokens
import com.visor.frame.ui.IconView
import com.visor.frame.ui.Ui
import kotlin.math.abs
import kotlin.math.floor

class CalendarMonthView(
  context: Context,
  private val ui: Ui,
  private val formats: Formats,
  private val onSelect: (day: DayKey, alreadySelected: Boolean) -> Unit,
) : View(context) {
  private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
  private val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
  private val iconPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeCap = Paint.Cap.ROUND
    strokeJoin = Paint.Join.ROUND
  }
  private val headerPaint = TextPaint(Paint.ANTI_ALIAS_FLAG)
  private val numPaint = TextPaint(Paint.ANTI_ALIAS_FLAG)
  private val morePaint = TextPaint(Paint.ANTI_ALIAS_FLAG)
  private val chipTimePaint = TextPaint(Paint.ANTI_ALIAS_FLAG)
  private val chipTitlePaint = TextPaint(Paint.ANTI_ALIAS_FLAG)
  private val clipPath = Path()
  private val rect = RectF()
  private val slop = ViewConfiguration.get(context).scaledTouchSlop

  private var days: List<DayKey> = emptyList()
  private var monthAnchor: DayKey? = null
  private var selected: DayKey? = null
  private var today: DayKey? = null
  private var byDay: Map<String, List<CalendarItem>> = emptyMap()
  private var pressedIndex: Int = -1
  private var downX = 0f
  private var downY = 0f

  init {
    isClickable = true
    contentDescription = "Month calendar"
    ui.bind(this) { invalidate() }
  }

  fun set(
    anchor: DayKey,
    selected: DayKey,
    today: DayKey,
    byDay: Map<String, List<CalendarItem>>,
  ) {
    val nextDays = CalendarLogic.rangeFor(anchor, CalendarViewMode.MONTH).days()
    if (this.days == nextDays && this.monthAnchor == anchor && this.selected == selected && this.today == today && this.byDay == byDay) {
      return
    }
    this.days = nextDays
    this.monthAnchor = anchor
    this.selected = selected
    this.today = today
    this.byDay = byDay
    pressedIndex = -1
    invalidate()
  }

  private fun headerHeight(): Float = ui.pxf(30f)

  private fun cellAt(x: Float, y: Float): Int {
    if (days.size != 42 || width <= 0 || height <= 0) return -1
    val head = headerHeight()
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
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        val index = cellAt(event.x, event.y)
        if (index < 0) return false
        downX = event.x
        downY = event.y
        pressedIndex = index
        invalidate()
        return true
      }
      MotionEvent.ACTION_MOVE -> {
        if (pressedIndex < 0) return false
        if (abs(event.x - downX) > slop || abs(event.y - downY) > slop || cellAt(event.x, event.y) != pressedIndex) {
          pressedIndex = -1
          invalidate()
          return false
        }
        return true
      }
      MotionEvent.ACTION_UP -> {
        val index = pressedIndex
        if (index < 0) return false
        pressedIndex = -1
        invalidate()
        if (cellAt(event.x, event.y) == index) {
          val picked = days[index]
          playSoundEffect(SoundEffectConstants.CLICK)
          performClick()
          onSelect(picked, picked == selected)
        }
        return true
      }
      MotionEvent.ACTION_CANCEL -> {
        if (pressedIndex >= 0) {
          pressedIndex = -1
          invalidate()
        }
        return false
      }
    }
    return false
  }

  override fun onDraw(canvas: Canvas) {
    if (days.size != 42 || width <= 0 || height <= 0) return
    val t = ui.tokens
    val w = width.toFloat()
    val h = height.toFloat()
    val radius = ui.pxf(14f)
    val strokeW = ui.pxf(1f).coerceAtLeast(1f)
    val head = headerHeight()
    val colW = w / 7f
    val rowH = (h - head) / 6f

    rect.set(0f, 0f, w, h)
    clipPath.reset()
    clipPath.addRoundRect(rect, radius, radius, Path.Direction.CW)

    canvas.save()
    canvas.clipPath(clipPath)

    fillPaint.color = t["panel"]
    canvas.drawRect(rect, fillPaint)

    drawWeekdayHeaders(canvas, t, colW, head)

    for (index in 0 until 42) {
      val row = index / 7
      val col = index % 7
      val left = col * colW
      val top = head + row * rowH
      drawCell(canvas, t, index, days[index], left, top, colW, rowH)
    }

    strokePaint.color = t["border-subtle"]
    strokePaint.strokeWidth = strokeW
    for (row in 0 until 6) {
      val y = head + row * rowH
      canvas.drawLine(0f, y, w, y, strokePaint)
    }
    for (col in 1 until 7) {
      val x = col * colW
      canvas.drawLine(x, head, x, h, strokePaint)
    }

    val selIndex = selected?.let { days.indexOf(it) } ?: -1
    if (selIndex >= 0) {
      val row = selIndex / 7
      val col = selIndex % 7
      val ring = ui.pxf(2f).coerceAtLeast(2f)
      val half = ring / 2f
      rect.set(col * colW + half, head + row * rowH + half, (col + 1) * colW - half, head + (row + 1) * rowH - half)
      strokePaint.color = t["accent-border"]
      strokePaint.strokeWidth = ring
      val innerR = (radius - strokeW).coerceAtLeast(0f)
      val radii = floatArrayOf(
        0f, 0f,
        0f, 0f,
        if (row == 5 && col == 6) innerR else 0f, if (row == 5 && col == 6) innerR else 0f,
        if (row == 5 && col == 0) innerR else 0f, if (row == 5 && col == 0) innerR else 0f,
      )
      val selPath = Path().apply { addRoundRect(rect, radii, Path.Direction.CW) }
      canvas.drawPath(selPath, strokePaint)
    }

    canvas.restore()

    val inset = strokeW / 2f
    rect.set(inset, inset, w - inset, h - inset)
    strokePaint.color = t["border-subtle"]
    strokePaint.strokeWidth = strokeW
    canvas.drawRoundRect(rect, radius, radius, strokePaint)
  }

  private fun drawWeekdayHeaders(canvas: Canvas, t: Tokens, colW: Float, head: Float) {
    headerPaint.textSize = ui.pxf(12f)
    headerPaint.typeface = ui.font(600)
    headerPaint.color = t["dim"]
    headerPaint.letterSpacing = 0.05f
    val padX = ui.pxf(10f)
    val baseY = head / 2f - (headerPaint.ascent() + headerPaint.descent()) / 2f
    for (col in 0 until 7) {
      canvas.drawText(CalendarLogic.WEEKDAYS_SHORT[col], col * colW + padX, baseY, headerPaint)
    }
  }

  private fun drawCell(
    canvas: Canvas,
    t: Tokens,
    index: Int,
    day: DayKey,
    left: Float,
    top: Float,
    colW: Float,
    rowH: Float,
  ) {
    val isToday = day == today
    val outside = monthAnchor?.let { !day.isSameMonth(it) } == true
    val pressed = index == pressedIndex
    if (isToday) {
      fillPaint.color = t["accent-soft"]
      canvas.drawRect(left, top, left + colW, top + rowH, fillPaint)
    }
    if (pressed) {
      fillPaint.color = Tokens.withAlpha(t["surface-active"], 0.65)
      canvas.drawRect(left, top, left + colW, top + rowH, fillPaint)
    }

    val padX = ui.pxf(6f)
    val padTop = ui.pxf(4f)
    val padBottom = ui.pxf(4f)
    val badgeSize = ui.pxf(24f)
    val numText = day.day.toString()

    numPaint.textSize = ui.pxf(13f)
    numPaint.typeface = ui.font(if (isToday) 600 else 500)
    numPaint.color = when {
      isToday -> t["on-accent"]
      outside -> t["dim"]
      else -> t["text"]
    }
    numPaint.textAlign = Paint.Align.CENTER

    val badgeCx = left + padX + badgeSize / 2f
    val badgeCy = top + padTop + badgeSize / 2f
    if (isToday) {
      fillPaint.color = t["accent"]
      canvas.drawCircle(badgeCx, badgeCy, badgeSize / 2f, fillPaint)
    }
    canvas.drawText(numText, badgeCx, badgeCy - (numPaint.ascent() + numPaint.descent()) / 2f, numPaint)

    val entries = byDay[day.toString()] ?: return
    val chipsTop = top + padTop + badgeSize + ui.pxf(3f)
    val availH = (top + rowH - padBottom) - chipsTop
    val chipH = ui.pxf(19f)
    val chipGap = ui.pxf(2f)
    val fits = if (availH < chipH) 0 else floor(((availH + chipGap) / (chipH + chipGap)).toDouble()).toInt().coerceAtLeast(0)
    val shown = minOf(entries.size, fits)
    val overflow = entries.size - shown

    if (overflow > 0) {
      morePaint.textSize = ui.pxf(11f)
      morePaint.typeface = ui.font(500)
      morePaint.color = t["muted"]
      morePaint.textAlign = Paint.Align.RIGHT
      val moreRoom = (colW - padX * 2f - badgeSize - ui.pxf(4f)).coerceAtLeast(0f)
      val label = if (morePaint.measureText("+$overflow more") <= moreRoom) "+$overflow more" else "+$overflow"
      if (morePaint.measureText(label) <= moreRoom) {
        canvas.drawText(label, left + colW - padX, badgeCy - (morePaint.ascent() + morePaint.descent()) / 2f, morePaint)
      }
    }

    val chipW = colW - padX * 2f
    if (shown <= 0 || chipW <= ui.pxf(12f)) return

    val alphaFactor = if (outside) 0.55 else 1.0
    for (i in 0 until shown) {
      drawChip(canvas, t, entries[i], left + padX, chipsTop + i * (chipH + chipGap), chipW, chipH, alphaFactor)
    }
  }

  private fun drawChip(
    canvas: Canvas,
    t: Tokens,
    item: CalendarItem,
    left: Float,
    top: Float,
    w: Float,
    h: Float,
    alphaFactor: Double,
  ) {
    val done = item.todo?.done == true
    val factor = if (done) alphaFactor * 0.6 else alphaFactor
    rect.set(left, top, left + w, top + h)
    fillPaint.color = Tokens.withAlpha(item.color, 0.14 * factor)
    canvas.drawRoundRect(rect, ui.pxf(4f), ui.pxf(4f), fillPaint)

    val padLeft = ui.pxf(4f)
    val padRight = ui.pxf(4f)
    val gap = ui.pxf(3f)
    var cursor = left + padLeft
    val cy = top + h / 2f
    val tint = Tokens.withAlpha(item.color, factor)

    if (item.isExternal && item.icon != null) {
      val iconSize = ui.pxf(11f)
      val paths = IconView.paths("cal:${item.icon}", iconSize)
      iconPaint.color = tint
      iconPaint.strokeWidth = 2f * iconSize / 24f
      canvas.save()
      canvas.translate(cursor, cy - iconSize / 2f)
      for (path in paths) canvas.drawPath(path, iconPaint)
      canvas.restore()
      cursor += iconSize + gap
    } else {
      val dotR = ui.pxf(2.7f)
      fillPaint.color = tint
      canvas.drawCircle(cursor + dotR, cy, dotR, fillPaint)
      cursor += dotR * 2f + gap
    }

    val rightEdge = left + w - padRight
    val textColor = Tokens.withAlpha(t["text"], factor)
    var endX = rightEdge

    if (item.isEvent && item.reminder != null && w >= ui.pxf(110f)) {
      chipTimePaint.textSize = ui.pxf(10.5f)
      chipTimePaint.typeface = ui.font(400)
      chipTimePaint.color = Tokens.withAlpha(t["muted"], factor)
      val remW = chipTimePaint.measureText(item.reminder)
      val bellSize = ui.pxf(9.5f)
      val totalRem = bellSize + ui.pxf(2f) + remW + gap
      if (endX - totalRem - cursor >= ui.pxf(42f)) {
        val remStart = endX - remW
        canvas.drawText(item.reminder, remStart, cy - (chipTimePaint.ascent() + chipTimePaint.descent()) / 2f, chipTimePaint)
        val bellPaths = IconView.paths(if (item.reminderOff) "bellOff" else "bell", bellSize)
        iconPaint.color = Tokens.withAlpha(t["muted"], factor)
        iconPaint.strokeWidth = 2f * bellSize / 24f
        canvas.save()
        canvas.translate(remStart - ui.pxf(2f) - bellSize, cy - bellSize / 2f)
        for (path in bellPaths) canvas.drawPath(path, iconPaint)
        canvas.restore()
        endX -= totalRem
      }
    }

    val timeStr = CalendarLogic.chipTime(item, formats)
    if (timeStr != null) {
      chipTimePaint.textSize = ui.pxf(11f)
      chipTimePaint.typeface = ui.font(500)
      chipTimePaint.color = textColor
      val tw = chipTimePaint.measureText(timeStr)
      if (cursor + tw + gap < endX - ui.pxf(18f)) {
        canvas.drawText(timeStr, cursor, cy - (chipTimePaint.ascent() + chipTimePaint.descent()) / 2f, chipTimePaint)
        cursor += tw + gap
      }
    }

    val titleRoom = (endX - cursor).coerceAtLeast(0f)
    if (titleRoom <= 0f) return
    chipTitlePaint.textSize = ui.pxf(11.5f)
    chipTitlePaint.typeface = ui.font(400)
    chipTitlePaint.color = textColor
    chipTitlePaint.isStrikeThruText = done
    val ellipsized = TextUtils.ellipsize(item.title, chipTitlePaint, titleRoom, TextUtils.TruncateAt.END)
    canvas.drawText(ellipsized, 0, ellipsized.length, cursor, cy - (chipTitlePaint.ascent() + chipTitlePaint.descent()) / 2f, chipTitlePaint)
  }
}
