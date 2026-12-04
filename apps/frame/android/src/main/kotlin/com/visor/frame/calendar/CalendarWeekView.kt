package com.visor.frame.calendar

import android.graphics.Paint
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.ScrollView
import com.visor.frame.logic.Formats
import com.visor.frame.theme.Tokens
import com.visor.frame.ui.IconView
import com.visor.frame.ui.Ui
import com.visor.frame.ui.pad

class CalendarWeekView(
  private val ui: Ui,
  private val formats: Formats,
  private val onSelectDay: (day: DayKey, alreadySelected: Boolean) -> Unit,
  private val onOpenItem: (CalendarItem) -> Unit,
) {
  val view: LinearLayout = ui.column()
  private val headerRow = ui.row()
  private val columnsRow = ui.row(center = false)
  private var lastKey: Any? = null

  init {
    ui.surface(view, "panel", 14f, "border-subtle")
    view.clipToOutline = true
    view.addView(headerRow, ui.linear(ui.match(), ui.px(66)))
    val rule = View(ui.context).also { line -> ui.bind(line) { line.setBackgroundColor(it["border-subtle"]) } }
    view.addView(rule, ui.linear(ui.match(), ui.px(1)))
    view.addView(columnsRow, ui.linear(ui.match(), 0, 1f))
    ui.bind(view) { lastKey = null }
  }

  fun set(
    selected: DayKey,
    today: DayKey,
    byDay: Map<String, List<CalendarItem>>,
  ) {
    val days = CalendarLogic.rangeFor(selected, CalendarViewMode.WEEK).days()
    val key = listOf(days, selected, today, byDay, ui.tokens)
    if (key == lastKey) return
    lastKey = key

    headerRow.removeAllViews()
    columnsRow.removeAllViews()
    val t = ui.tokens

    days.forEachIndexed { index, day ->
      if (index > 0) {
        headerRow.addView(divider(t), ui.linear(ui.px(1), ui.match()))
        columnsRow.addView(divider(t), ui.linear(ui.px(1), ui.match()))
      }
      headerRow.addView(buildDayHeader(day, day == today, day == selected, t), ui.linear(0, ui.match(), 1f))
      columnsRow.addView(buildColumn(day, byDay[day.toString()] ?: emptyList(), t), ui.linear(0, ui.match(), 1f))
    }
  }

  private fun divider(t: Tokens): View = View(ui.context).apply { setBackgroundColor(t["border-subtle"]) }

  private fun buildDayHeader(day: DayKey, isToday: Boolean, isSelected: Boolean, t: Tokens): View {
    val cell = ui.column(4f)
    cell.gravity = Gravity.CENTER_VERTICAL
    cell.pad(ui, 8f, 6f)
    cell.isClickable = true
    cell.contentDescription = CalendarLogic.longDayLabel(day)
    val baseFill = if (isToday) t["accent-soft"] else 0
    val stroke = if (isSelected) t["accent-border"] else null
    val base = GradientDrawable().apply {
      setColor(baseFill)
      if (stroke != null) setStroke(ui.px(2), stroke)
    }
    val pressed = GradientDrawable().apply {
      setColor(t["surface-active"])
      if (stroke != null) setStroke(ui.px(2), stroke)
    }
    cell.background = StateListDrawable().apply {
      addState(intArrayOf(android.R.attr.state_pressed), pressed)
      addState(intArrayOf(), base)
    }
    cell.setOnClickListener { onSelectDay(day, isSelected) }

    val weekday = ui.text(12f, "dim", 600).apply {
      text = CalendarLogic.WEEKDAYS_SHORT[day.weekdayIndex()]
      letterSpacing = 0.05f
    }
    val num = ui.text(14f, if (isToday) "on-accent" else "text", if (isToday) 600 else 500).apply {
      text = day.day.toString()
      gravity = Gravity.CENTER
      if (isToday) background = ui.shape(t["accent"], 999f)
    }
    cell.addView(weekday, ui.linear(ui.wrap(), ui.wrap()))
    cell.addView(num, ui.linear(ui.px(26), ui.px(26)))
    return cell
  }

  private fun buildColumn(day: DayKey, items: List<CalendarItem>, t: Tokens): View {
    val scroll = ScrollView(ui.context).apply {
      isVerticalScrollBarEnabled = false
      isFillViewport = true
    }
    val list = ui.column(5f)
    list.pad(ui, 5f, 6f)
    for (item in items) list.addView(buildCard(day, item, t), ui.linear(ui.match(), ui.wrap()))
    scroll.addView(list)
    return scroll
  }

  private fun buildCard(day: DayKey, item: CalendarItem, t: Tokens): View {
    val done = item.todo?.done == true
    val card = ui.column(2f)
    card.minimumHeight = ui.touch(48f)
    card.gravity = Gravity.CENTER_VERTICAL
    card.pad(ui, 7f, 6f)
    card.isClickable = true
    card.alpha = if (done) 0.6f else 1f
    card.contentDescription = "${CalendarLogic.itemTime(item, formats)}, ${item.title}"
    val base = ui.shape(Tokens.withAlpha(item.color, 0.14), 6f)
    val pressed = ui.shape(Tokens.withAlpha(item.color, 0.28), 6f, item.color, 1f)
    card.background = StateListDrawable().apply {
      addState(intArrayOf(android.R.attr.state_pressed), pressed)
      addState(intArrayOf(), base)
    }
    card.setOnClickListener {
      onSelectDay(day, false)
      onOpenItem(item)
    }

    val top = ui.row(5f)
    if (item.isExternal && item.icon != null) {
      top.addView(
        IconView(ui.context, "cal:${item.icon}", ui.pxf(13f)).apply { color = item.color },
        ui.linear(ui.px(13), ui.px(13)),
      )
    } else {
      top.addView(
        View(ui.context).apply { background = ui.shape(item.color, 999f) },
        ui.linear(ui.px(7), ui.px(7)),
      )
    }
    val timeText = ui.text(12f, "text", 500).apply {
      text = CalendarLogic.chipTime(item, formats) ?: CalendarLogic.itemTime(item, formats)
    }
    top.addView(timeText, ui.linear(0, ui.wrap(), 1f))
    card.addView(top, ui.linear(ui.match(), ui.wrap()))

    val title = ui.text(13f, "text", 500, lines = 2).apply {
      text = item.title
      if (done) paintFlags = paintFlags or Paint.STRIKE_THRU_TEXT_FLAG
      setLineSpacing(0f, 1.15f)
    }
    card.addView(title, ui.linear(ui.match(), ui.wrap()))
    return card
  }
}
