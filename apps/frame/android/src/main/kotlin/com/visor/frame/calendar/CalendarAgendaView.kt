package com.visor.frame.calendar

import android.graphics.Paint
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.ScrollView
import com.visor.frame.generated.CalendarKind
import com.visor.frame.logic.Formats
import com.visor.frame.theme.Tokens
import com.visor.frame.ui.CheckView
import com.visor.frame.ui.FlowRow
import com.visor.frame.ui.IconView
import com.visor.frame.ui.Ui
import com.visor.frame.ui.pad

class CalendarAgendaView(
  private val ui: Ui,
  private val formats: Formats,
  private val multiDay: Boolean,
  private val onOpenItem: (CalendarItem) -> Unit,
  private val onToggleTodo: (item: CalendarItem, done: Boolean) -> Unit,
) {
  private val scroll = ScrollView(ui.context).apply {
    isVerticalScrollBarEnabled = false
    isFillViewport = true
  }
  val view: View get() = scroll
  private val content = ui.column(if (multiDay) 0f else 8f)
  private val expandedRuns = HashSet<String>()
  private var lastKey: Any? = null

  private var currentDays: List<DayKey> = emptyList()
  private var currentByDay: Map<String, List<CalendarItem>> = emptyMap()
  private var currentToday: DayKey? = null
  private var currentLoading: Boolean = false

  init {
    if (multiDay) {
      ui.surface(scroll, "panel", 14f, "border-subtle")
      content.pad(ui, 20f, 8f)
    } else {
      ui.surface(scroll, "panel", 14f, "border-subtle")
      content.pad(ui, 16f, 14f)
    }
    scroll.addView(content)
    ui.bind(scroll) { lastKey = null }
  }

  fun set(
    days: List<DayKey>,
    today: DayKey,
    byDay: Map<String, List<CalendarItem>>,
    loading: Boolean,
  ) {
    val key = listOf(days, today, byDay, loading, HashSet(expandedRuns), ui.tokens)
    if (key == lastKey) return
    lastKey = key
    currentDays = days
    currentToday = today
    currentByDay = byDay
    currentLoading = loading
    rebuild()
  }

  private fun rebuild() {
    content.removeAllViews()
    val today = currentToday ?: return
    val t = ui.tokens

    if (multiDay && !currentLoading && currentDays.all { (currentByDay[it.toString()] ?: emptyList()).isEmpty() }) {
      val empty = ui.text(17f, "muted", lines = 0).apply {
        text = "Nothing planned for these ${currentDays.size} days."
        gravity = Gravity.CENTER
        pad(ui, 20f, 28f)
        background = GradientDrawable().apply {
          cornerRadius = ui.pxf(12f)
          setStroke(ui.px(1), t["border-subtle"], ui.pxf(8f), ui.pxf(6f))
        }
      }
      content.addView(empty, ui.linear(ui.match(), ui.wrap()).apply {
        topMargin = ui.px(12)
        bottomMargin = ui.px(12)
      })
    }

    currentDays.forEachIndexed { index, day ->
      val entries = currentByDay[day.toString()] ?: emptyList()
      if (multiDay) {
        if (index > 0) content.addView(rule(t), ui.linear(ui.match(), ui.px(1)))
        content.addView(buildMultiDaySection(day, day == today, entries, t), ui.linear(ui.match(), ui.wrap()))
      } else {
        content.addView(buildSingleDaySection(day, day == today, entries, t), ui.linear(ui.match(), ui.wrap()))
      }
    }
  }

  private fun rule(t: Tokens): View = View(ui.context).apply { setBackgroundColor(t["border-subtle"]) }

  private fun buildDayHeading(day: DayKey, isToday: Boolean, empty: Boolean): View {
    val box = ui.column(2f)
    if (isToday) {
      box.addView(ui.text(14f, "teal", 500).apply { text = "Today" })
    }
    box.addView(ui.text(if (empty && multiDay) 16f else 18f, if (empty && multiDay) "muted" else "text", 600, lines = 2).apply {
      text = CalendarLogic.longDayLabel(day, formats)
      setLineSpacing(0f, 1.15f)
    })
    return box
  }

  private fun buildSingleDaySection(day: DayKey, isToday: Boolean, entries: List<CalendarItem>, t: Tokens): View {
    val box = ui.column(8f)
    box.addView(buildDayHeading(day, isToday, entries.isEmpty()), ui.linear(ui.match(), ui.wrap()))
    box.addView(buildItemsList(entries, t), ui.linear(ui.match(), ui.wrap()))
    return box
  }

  private fun buildMultiDaySection(day: DayKey, isToday: Boolean, entries: List<CalendarItem>, t: Tokens): View {
    val row = ui.row(20f, center = false)
    row.pad(ui, 0f, 12f)
    val head = buildDayHeading(day, isToday, entries.isEmpty())
    head.pad(ui, 0f, 8f, 0f, 0f)
    row.addView(head, ui.linear(ui.px(210), ui.wrap()))
    row.addView(buildItemsList(entries, t), ui.linear(0, ui.wrap(), 1f))
    return row
  }

  private fun buildItemsList(entries: List<CalendarItem>, t: Tokens): View {
    if (currentLoading && entries.isEmpty()) {
      return ui.text(16f, "dim").apply {
        text = "Loading events…"
        pad(ui, 0f, 10f)
      }
    }
    if (entries.isEmpty()) {
      return ui.text(16f, "dim").apply {
        text = "Nothing scheduled."
        pad(ui, 0f, 10f)
      }
    }
    val list = ui.column()
    entries.forEachIndexed { index, item ->
      if (index > 0) list.addView(rule(t), ui.linear(ui.match(), ui.px(1)))
      list.addView(buildItemRow(item, t), ui.linear(ui.match(), ui.wrap()))
    }
    return list
  }

  private fun buildItemRow(item: CalendarItem, t: Tokens): View {
    val wrap = ui.column(2f)
    wrap.pad(ui, 0f, 4f)
    val todo = item.todo
    val done = todo?.done == true

    val row = ui.row(6f)
    row.minimumHeight = ui.touch(54f)

    if (todo != null) {
      val checkWrap = ui.layer()
      checkWrap.isClickable = true
      checkWrap.isSelected = done
      checkWrap.contentDescription = "Done: ${item.title}"
      val box = CheckView(ui.context, ui).apply { checked = done }
      checkWrap.addView(box, ui.frame(ui.px(24), ui.px(24), Gravity.CENTER))
      checkWrap.setOnClickListener { onToggleTodo(item, !done) }
      row.addView(checkWrap, ui.linear(ui.touch(48f), ui.touch(48f)))
    }

    val open = ui.row(12f)
    open.minimumHeight = ui.touch(54f)
    open.pad(ui, if (todo != null) 4f else 8f, 8f, 8f, 8f)
    open.isClickable = true
    open.contentDescription = item.title
    ui.surface(open, null, 10f, pressed = "surface-active")
    open.setOnClickListener { onOpenItem(item) }

    if (todo == null) {
      val icon = IconView(ui.context, CalendarLogic.iconName(item), ui.pxf(18f)).apply {
        color = item.color
      }
      open.addView(icon, ui.linear(ui.px(18), ui.px(18)))
    }

    val copy = ui.column(3f)
    val title = ui.text(16f, if (done) "dim" else "text", 500, lines = 2).apply {
      text = item.title
      if (done) paintFlags = paintFlags or Paint.STRIKE_THRU_TEXT_FLAG
      setLineSpacing(0f, 1.15f)
    }
    copy.addView(title, ui.linear(ui.match(), ui.wrap()))

    val meta = FlowRow(ui.context, ui, 6f)
    val parts = buildList {
      add(CalendarLogic.itemTime(item, formats))
      add(CalendarLogic.sourceLabel(item))
      if (item.isEvent && !item.location.isNullOrBlank()) add(item.location)
      if (item.kind == CalendarKind.RUN) item.cron?.runsLabel?.takeIf { it.isNotBlank() }?.let(::add)
    }
    meta.addView(ui.text(14f, "muted", lines = 2).apply { text = parts.joinToString(" · ") })
    if (item.isEvent && item.reminderLabel != null) {
      val rem = ui.row(4f)
      rem.addView(
        IconView(ui.context, if (item.reminderOff) "bellOff" else "bell", ui.pxf(13f)).apply { color = t["muted"] },
        ui.linear(ui.px(13), ui.px(13)),
      )
      val label = if (item.reminderOff) "Off" else item.reminderLabel.removeSuffix(" before")
      rem.addView(ui.text(13f, "muted").apply { text = label })
      meta.addView(rem)
    }
    copy.addView(meta, ui.linear(ui.match(), ui.wrap()))
    open.addView(copy, ui.linear(0, ui.wrap(), 1f))
    row.addView(open, ui.linear(0, ui.wrap(), 1f))
    wrap.addView(row, ui.linear(ui.match(), ui.wrap()))

    val runTimes = item.cron?.runTimes.orEmpty()
    if (item.kind == CalendarKind.RUN && runTimes.size > 1) {
      wrap.addView(buildRunTimes(item.id, runTimes, t), ui.linear(ui.match(), ui.wrap()))
    }
    return wrap
  }

  private fun buildRunTimes(id: String, times: List<Long>, t: Tokens): View {
    val expanded = id in expandedRuns
    val box = ui.column(4f)
    box.pad(ui, 30f, 0f, 8f, 6f)
    val toggle = ui.row(6f)
    toggle.minimumHeight = ui.touch(48f)
    toggle.pad(ui, 8f, 0f)
    toggle.isClickable = true
    toggle.contentDescription = if (expanded) "Hide ${times.size} run times" else "Show ${times.size} run times"
    ui.surface(toggle, null, 8f, pressed = "surface-active")
    toggle.addView(
      IconView(ui.context, if (expanded) "chevronDown" else "forward", ui.pxf(16f)).apply { color = t["muted"] },
      ui.linear(ui.px(16), ui.px(16)),
    )
    toggle.addView(ui.text(14f, "muted", 500).apply {
      text = if (expanded) "Hide ${times.size} times" else "Show ${times.size} times"
    })
    toggle.setOnClickListener {
      if (expanded) expandedRuns -= id else expandedRuns += id
      lastKey = null
      rebuild()
    }
    box.addView(toggle, ui.linear(ui.wrap(), ui.wrap()))

    if (expanded) {
      val grid = FlowRow(ui.context, ui, 12f)
      grid.pad(ui, 8f, 2f, 8f, 6f)
      for (at in times) {
        grid.addView(ui.text(14f, "muted", mono = true).apply { text = formats.clockWithPeriod(at) })
      }
      box.addView(grid, ui.linear(ui.match(), ui.wrap()))
    }
    return box
  }
}
