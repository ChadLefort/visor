package com.visor.frame.calendar

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.text.TextPaint
import android.view.Gravity
import android.view.MotionEvent
import android.view.SoundEffectConstants
import android.view.View
import android.widget.FrameLayout
import android.widget.ScrollView
import com.visor.frame.generated.CalendarKind
import com.visor.frame.logic.Formats
import com.visor.frame.theme.Tokens
import com.visor.frame.ui.IconView
import com.visor.frame.ui.ModalFrame
import com.visor.frame.ui.Ui
import com.visor.frame.ui.button
import com.visor.frame.ui.iconButton
import com.visor.frame.ui.pad
import com.visor.frame.ui.say
import com.visor.frame.ui.shown

class CalendarJumpModal(
  private val ui: Ui,
  private val formats: Formats,
  private val onPick: (DayKey) -> Unit,
) {
  private val modal = ModalFrame(ui, centered = true) { close() }
  val view: FrameLayout get() = modal.view
  private val monthTitle = ui.text(20f, "text", 600)
  private val picker = MiniMonthView(ui.context, ui, formats) { day ->
    close()
    onPick(day)
  }
  private var showing: DayKey = DayKey(2026, 1, 1)
  private var selected: DayKey = DayKey(2026, 1, 1)
  private var today: DayKey = DayKey(2026, 1, 1)

  init {
    modal.icon("calendar")
    modal.title.text = "Jump to date"
    modal.subtitle.text = "Pick a day to show on the calendar."

    val nav = ui.row(8f)
    val prevYear = ui.button("−1y", height = 48f, size = 15f)
    val prevMonth = ui.iconButton("back", "Previous month", 48f)
    val nextMonth = ui.iconButton("forward", "Next month", 48f)
    val nextYear = ui.button("+1y", height = 48f, size = 15f)
    monthTitle.gravity = Gravity.CENTER
    prevYear.setOnClickListener { shift(-12) }
    prevMonth.setOnClickListener { shift(-1) }
    nextMonth.setOnClickListener { shift(1) }
    nextYear.setOnClickListener { shift(12) }
    nav.addView(prevYear)
    nav.addView(prevMonth)
    nav.addView(monthTitle, ui.linear(0, ui.wrap(), 1f))
    nav.addView(nextMonth)
    nav.addView(nextYear)
    modal.card.addView(nav, ui.linear(ui.match(), ui.wrap()))

    modal.card.addView(picker, ui.linear(ui.match(), ui.px(320)))

    val footer = ui.row(12f)
    val goToday = ui.button("Today", primary = true, height = 56f, size = 18f)
    val dismiss = ui.button("Close", height = 56f, size = 18f)
    goToday.setOnClickListener {
      close()
      onPick(today)
    }
    dismiss.setOnClickListener { close() }
    footer.addView(goToday, ui.linear(0, ui.touch(56f), 1f))
    footer.addView(dismiss, ui.linear(ui.px(160), ui.touch(56f)))
    modal.card.addView(footer, ui.linear(ui.match(), ui.wrap()))
  }

  fun open(current: DayKey, today: DayKey) {
    this.selected = current
    this.today = today
    this.showing = current.startOfMonth()
    render()
    view.shown(true)
    modal.rise()
  }

  fun close() {
    view.shown(false)
  }

  private fun shift(months: Int) {
    showing = showing.plusMonths(months)
    render()
  }

  private fun render() {
    monthTitle.say(CalendarLogic.monthYearLabel(showing, formats))
    picker.set(showing, selected, today)
  }
}

private class MiniMonthView(
  context: Context,
  private val ui: Ui,
  private val formats: Formats,
  private val onPick: (DayKey) -> Unit,
) : View(context) {
  private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
  private val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
  private val textPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply { textAlign = Paint.Align.CENTER }
  private var days: List<DayKey> = emptyList()
  private var anchor: DayKey? = null
  private var selected: DayKey? = null
  private var today: DayKey? = null
  private var heads = CalendarLogic.weekdayHeads(formats)
  private var pressed = -1

  init {
    isClickable = true
    contentDescription = "Choose a day"
    ui.bind(this) { invalidate() }
  }

  fun set(anchor: DayKey, selected: DayKey, today: DayKey) {
    this.anchor = anchor
    this.selected = selected
    this.today = today
    val first = anchor.startOfMonth().startOfWeek()
    this.days = List(42) { first.plusDays(it) }
    heads = CalendarLogic.weekdayHeads(formats)
    pressed = -1
    invalidate()
  }

  private fun headH() = ui.pxf(28f)

  private fun cellAt(x: Float, y: Float): Int {
    if (days.size != 42 || width <= 0 || height <= 0) return -1
    val head = headH()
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
        pressed = cellAt(event.x, event.y)
        invalidate()
        return pressed >= 0
      }
      MotionEvent.ACTION_UP -> {
        val index = pressed
        pressed = -1
        invalidate()
        if (index >= 0 && cellAt(event.x, event.y) == index) {
          playSoundEffect(SoundEffectConstants.CLICK)
          performClick()
          onPick(days[index])
        }
        return index >= 0
      }
      MotionEvent.ACTION_CANCEL -> {
        pressed = -1
        invalidate()
      }
    }
    return false
  }

  override fun onDraw(canvas: Canvas) {
    if (days.size != 42) return
    val t = ui.tokens
    val head = headH()
    val colW = width / 7f
    val rowH = (height - head) / 6f

    textPaint.textSize = ui.pxf(12f)
    textPaint.typeface = ui.font(600)
    textPaint.color = t["dim"]
    val headY = head / 2f - (textPaint.ascent() + textPaint.descent()) / 2f
    for (col in 0 until 7) canvas.drawText(heads[col], (col + 0.5f) * colW, headY, textPaint)

    val radius = (minOf(colW, rowH) * 0.42f).coerceAtLeast(ui.pxf(18f))
    for (i in 0 until 42) {
      val day = days[i]
      val cx = (i % 7 + 0.5f) * colW
      val cy = head + (i / 7 + 0.5f) * rowH
      val isToday = day == today
      val isSelected = day == selected
      val outside = anchor?.let { !day.isSameMonth(it) } == true
      when {
        isToday -> {
          fillPaint.color = t["accent"]
          canvas.drawCircle(cx, cy, radius, fillPaint)
        }
        i == pressed -> {
          fillPaint.color = t["surface-active"]
          canvas.drawCircle(cx, cy, radius, fillPaint)
        }
        isSelected -> {
          fillPaint.color = t["panel-light"]
          canvas.drawCircle(cx, cy, radius, fillPaint)
        }
      }
      if (isSelected && !isToday) {
        strokePaint.color = t["accent-border"]
        strokePaint.strokeWidth = ui.pxf(2f)
        canvas.drawCircle(cx, cy, radius - ui.pxf(1f), strokePaint)
      }
      textPaint.textSize = ui.pxf(16f)
      textPaint.typeface = ui.font(if (isToday || isSelected) 600 else 400)
      textPaint.color = when {
        isToday -> t["on-accent"]
        outside -> t["dim"]
        else -> t["text"]
      }
      canvas.drawText(day.day.toString(), cx, cy - (textPaint.ascent() + textPaint.descent()) / 2f, textPaint)
    }
  }
}

class CalendarFilterModal(
  private val ui: Ui,
  private val onChange: (CalendarFilter) -> Unit,
) {
  private val modal = ModalFrame(ui, centered = true) { close() }
  val view: FrameLayout get() = modal.view
  private val list = ui.column(14f)
  private val reset = ui.button("Show all", height = 56f, size = 18f)

  private var filter: CalendarFilter = CalendarFilter.EMPTY
  private var kindColors: Map<CalendarKind, Int> = emptyMap()
  private var calendars: List<CalendarSourceInfo> = emptyList()
  private var schedules: List<CalendarSchedule> = emptyList()

  init {
    modal.icon("slidersHorizontal")
    modal.title.text = "Filter calendar"
    modal.subtitle.text = "Choose which kinds, calendars, and schedules show."

    val scroll = ScrollView(ui.context).apply { isVerticalScrollBarEnabled = false }
    scroll.addView(list)
    val capped = object : FrameLayout(ui.context) {
      override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) =
        super.onMeasure(widthMeasureSpec, MeasureSpec.makeMeasureSpec(ui.px(420), MeasureSpec.AT_MOST))
    }
    capped.addView(scroll)
    modal.card.addView(capped, ui.linear(ui.match(), ui.wrap()))

    val footer = ui.row(12f)
    val done = ui.button("Done", primary = true, height = 56f, size = 18f)
    reset.setOnClickListener { update(CalendarFilter.EMPTY) }
    done.setOnClickListener { close() }
    footer.addView(reset, ui.linear(0, ui.touch(56f), 1f))
    footer.addView(done, ui.linear(0, ui.touch(56f), 1f))
    modal.card.addView(footer, ui.linear(ui.match(), ui.wrap()))
  }

  fun open(
    filter: CalendarFilter,
    kindColors: Map<CalendarKind, Int>,
    calendars: List<CalendarSourceInfo>,
    schedules: List<CalendarSchedule>,
  ) {
    this.filter = filter
    this.kindColors = kindColors
    this.calendars = calendars
    this.schedules = schedules
    rebuild()
    view.shown(true)
    modal.rise()
  }

  fun close() {
    view.shown(false)
  }

  private fun update(next: CalendarFilter) {
    filter = next
    onChange(next)
    rebuild()
  }

  private fun rebuild() {
    list.removeAllViews()
    reset.shown(filter.hiddenCount(calendars, schedules) > 0)

    val kinds = ui.column(2f)
    kinds.addView(heading("Kinds"))
    for (kind in CalendarFilter.KINDS) {
      val shown = kind !in filter.hiddenKinds
      val icon = when (kind) {
        CalendarKind.EVENT -> "calendarDays"
        CalendarKind.TODO -> "checkSquare"
        CalendarKind.SNOOZED -> "alarmClock"
        CalendarKind.RUN -> "clock"
        else -> "calendarDays"
      }
      val color = kindColors[kind] ?: ui.tokens["accent"]
      kinds.addView(optionRow(kind.label, if (shown) CheckState.ON else CheckState.OFF, icon, color, true) {
        update(filter.withKind(kind, !shown))
      })
    }
    list.addView(kinds)

    for ((source, title) in listOf("home-assistant" to "Home Assistant", "google" to "Google")) {
      val groupCalendars = calendars.filter { it.source == source }
      if (groupCalendars.isEmpty()) continue
      val keys = groupCalendars.map { it.key }
      val shownKeys = filter.shownKeys(source, groupCalendars)
      val state = when {
        shownKeys.isEmpty() -> CheckState.OFF
        shownKeys.size == keys.size -> CheckState.ON
        else -> CheckState.MIXED
      }
      val group = ui.column(2f)
      group.addView(optionRow(title, state, null, 0, true, bold = true) {
        update(filter.withSource(source, keys, state != CheckState.ON))
      })
      for (calendar in groupCalendars) {
        val on = calendar.key in shownKeys
        group.addView(optionRow(calendar.name, if (on) CheckState.ON else CheckState.OFF, "cal:${calendar.icon}", calendar.color, true, indent = true) {
          update(filter.withCalendar(source, keys, calendar.key, !on))
        })
      }
      list.addView(group)
    }

    if (schedules.isNotEmpty()) {
      val runsEnabled = CalendarKind.RUN !in filter.hiddenKinds
      val group = ui.column(2f)
      group.addView(heading("Schedules"))
      for (schedule in schedules) {
        val on = schedule.id !in filter.hiddenCrons
        group.addView(optionRow(schedule.name, if (on) CheckState.ON else CheckState.OFF, null, 0, runsEnabled) {
          update(filter.withCron(schedule.id, !on))
        })
      }
      list.addView(group)
    }
  }

  private fun heading(text: String) = ui.text(14f, "muted", 600).apply {
    this.text = text
    pad(ui, 4f, 4f, 4f, 6f)
  }

  private fun optionRow(
    label: String,
    state: CheckState,
    icon: String?,
    iconColor: Int,
    enabled: Boolean,
    bold: Boolean = false,
    indent: Boolean = false,
    onTap: () -> Unit,
  ): View {
    val row = ui.row(12f)
    row.minimumHeight = ui.touch(48f)
    row.pad(ui, if (indent) 24f else 6f, 0f, 8f, 0f)
    row.alpha = if (enabled) 1f else 0.45f
    row.isClickable = enabled
    row.contentDescription = label
    ui.surface(row, null, 8f, pressed = if (enabled) "surface-active" else null)
    if (enabled) row.setOnClickListener { onTap() }
    val check = TriCheckView(ui.context, ui).apply { this.state = state }
    row.addView(check, ui.linear(ui.px(24), ui.px(24)))
    if (icon != null) {
      row.addView(IconView(ui.context, icon, ui.pxf(18f)).apply { color = iconColor }, ui.linear(ui.px(18), ui.px(18)))
    }
    row.addView(ui.text(17f, if (bold) "muted" else "text", if (bold) 600 else 400).apply { text = label }, ui.linear(0, ui.wrap(), 1f))
    return row
  }
}

private enum class CheckState { OFF, ON, MIXED }

private class TriCheckView(context: Context, private val ui: Ui) : View(context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val rect = RectF()
  private val tick = Path()

  var state: CheckState = CheckState.OFF
    set(value) {
      field = value
      invalidate()
    }

  override fun onDraw(canvas: Canvas) {
    val t = ui.tokens
    val active = state != CheckState.OFF
    val inset = ui.pxf(1f)
    rect.set(inset, inset, width - inset, height - inset)
    val radius = ui.pxf(6f)
    paint.style = Paint.Style.FILL
    paint.color = if (active) t["accent"] else t["panel-light"]
    canvas.drawRoundRect(rect, radius, radius, paint)
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = ui.pxf(2f)
    paint.color = if (active) t["accent"] else t["border-strong"]
    canvas.drawRoundRect(rect, radius, radius, paint)
    if (!active) return
    paint.color = t["on-accent"]
    paint.strokeCap = Paint.Cap.ROUND
    paint.strokeJoin = Paint.Join.ROUND
    if (state == CheckState.MIXED) {
      val y = height * 0.5f
      canvas.drawLine(width * 0.28f, y, width * 0.72f, y, paint)
    } else {
      tick.reset()
      tick.moveTo(width * 0.27f, height * 0.52f)
      tick.lineTo(width * 0.43f, height * 0.68f)
      tick.lineTo(width * 0.74f, height * 0.34f)
      canvas.drawPath(tick, paint)
    }
  }
}
