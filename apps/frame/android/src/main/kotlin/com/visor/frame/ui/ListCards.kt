package com.visor.frame.ui

import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import com.visor.frame.Actions
import com.visor.frame.calendar.CalendarItem
import com.visor.frame.data.Card as LayoutCard
import com.visor.frame.data.Instants
import com.visor.frame.data.Need
import com.visor.frame.data.Store
import com.visor.frame.data.Todo
import com.visor.frame.generated.FrameCopy
import com.visor.frame.logic.Agenda
import com.visor.frame.logic.CardSizes
import com.visor.frame.logic.Formats
import com.visor.frame.logic.Panel
import com.visor.frame.logic.WeatherText
import com.visor.frame.theme.Tokens

class CardDeps(
  val ui: Ui,
  val store: Store,
  val formats: Formats,
  val actions: Actions,
  val panel: Panel = Panel(),
  val overlayHost: android.widget.FrameLayout? = null,
  val onCalendarItem: (CalendarItem, (String, Boolean) -> Unit) -> Unit = { _, _ -> },
  val onScreen: (Screen) -> Unit,
)

fun CardDeps.overPhoto(view: View, strong: Boolean = false, radius: Float = OVER_PHOTO_RADIUS) =
  ui.bind(view) { view.background = ui.shape(Tokens.withAlpha(it["bg-solid"], if (strong) panel.strong else panel.alpha), radius) }

const val OVER_PHOTO_RADIUS = 24f

abstract class ListCard(
  protected val deps: CardDeps,
  title: String,
  icon: String?,
  protected val idle: Boolean,
  titled: Boolean = true,
) : CardView {
  protected val ui = deps.ui
  private val frame = Card(ui, if (idle && !titled) null else title, icon)
  protected val body = FitColumn(ui.context, ui, 4f)
  override val view: View get() = frame.view
  private var rowsFrom: Any? = null

  init {
    if (idle) deps.overPhoto(frame.view)
    frame.view.addView(body, ui.linear(ui.match(), 0, 1f))
  }

  override fun retitle(title: String?, icon: String?) = frame.retitle(title, icon)

  protected val heading get() = frame.heading

  protected fun changed(inputs: Any): Boolean {
    val next = listOf(inputs, ui.tokens)
    if (next == rowsFrom) return false
    rowsFrom = next
    return true
  }

  protected fun empty(text: String) = ui.text(17f, "muted", lines = 0).apply { this.text = text }

  protected fun showEmpty(view: View?) {
    body.gravity = if (view != null) Gravity.CENTER else Gravity.TOP
    view?.let(body::addView)
  }

  protected fun ruled(content: View, first: Boolean): View {
    if (first) return content
    val wrap = ui.column()
    wrap.addView(View(ui.context).also { line -> ui.bind(line) { line.setBackgroundColor(it["border-subtle"]) } }, ui.linear(ui.match(), ui.px(1)))
    wrap.addView(content, ui.linear(ui.match(), ui.wrap()))
    return wrap
  }

  protected fun opens(row: View, label: String, detail: () -> Detail) {
    row.isClickable = true
    row.contentDescription = label
    ui.surface(row, null, 8f, pressed = "surface-active")
    row.setOnClickListener { deps.onScreen(Screen(detail = detail())) }
  }

  protected fun hideWhenEmpty(empty: Boolean) {
    if (idle) view.shown(!empty)
  }
}

class NeedsCard(deps: CardDeps, idle: Boolean = false, titled: Boolean = true) : ListCard(deps, "Needs you", null, idle, titled) {
  private val count = ui.text(14f, "warning", 500, mono = true)
  private val busy = HashSet<String>()

  init {
    heading?.addView(count)
    ui.bind(count) { count.background = ui.shape(it["warning-soft"], 999f, it["warning-border"]) }
    count.gravity = Gravity.CENTER
    count.minWidth = ui.px(28)
    count.pad(ui, 8f, 4f)
    body.showDividers = LinearLayout.SHOW_DIVIDER_NONE
  }

  override fun bind(now: Long) {
    val today = deps.store.today
    val total = today?.needsCount ?: 0
    count.shown(total > 0)
    count.say(total.toString())
    val list = today?.needs ?: emptyList()
    hideWhenEmpty(total < 1)
    if (!changed(listOf(list, HashSet(busy)))) return
    body.removeAllViews()
    showEmpty(if (list.isEmpty() && !idle) ui.emptyState("shieldCheck", FrameCopy.ALL_CLEAR, FrameCopy.NOTHING_NEEDS_YOU) else null)
    list.forEachIndexed { index, need -> body.addView(ruled(needRow(need), index == 0)) }
  }

  private fun needRow(need: Need): View {
    val side = need.actions.size == 1
    val row = if (side) ui.row(16f) else ui.column(12f)
    row.pad(ui, 0f, 16f)
    val words = ui.column(4f)
    words.addView(ui.text(20f, "text", 500, lines = 3).name().apply {
      text = need.title
      setLineSpacing(0f, 1.2f)
    })
    if (need.ref != null || need.detail != null) {
      val meta = FlowRow(ui.context, ui, 10f)
      need.instance?.let { meta.addView(ui.instanceBadge(it, small = true)) }
      need.ref?.let { meta.addView(ui.text(15f, "muted", mono = true).name().apply { text = it }) }
      need.detail?.let { meta.addView(ui.text(15f, "muted", lines = 0).apply { text = it }) }
      words.addView(meta)
    }
    if (!idle) {
      need.chat?.let { chat ->
        opens(words, need.title) { Detail(DetailKind.CHAT, chat) }
        words.minimumHeight = ui.touch(48f)
        words.gravity = Gravity.CENTER_VERTICAL
      }
    }
    row.addView(words, if (side) ui.linear(0, ui.wrap(), 1f) else ui.linear(ui.match(), ui.wrap()))
    if (need.actions.isNotEmpty() && !idle) {
      val buttons = if (side) ui.row() else FlowRow(ui.context, ui, 10f)
      for (action in need.actions) {
        val button = ui.button(action.label, action.primary)
        button.usable(need.id !in busy)
        button.setOnClickListener {
          busy += need.id
          bind(System.currentTimeMillis())
          deps.actions.doNeed(need.id, need.title, action.id) {
            busy -= need.id
            bind(System.currentTimeMillis())
          }
        }
        buttons.addView(button)
      }
      row.addView(buttons)
    }
    return row
  }
}

class NeedsPill(deps: CardDeps) : CardView {
  private val ui = deps.ui
  private val store = deps.store
  private val pill = ui.row(12f)
  private val text = ui.text(18f, "text", 500)
  override val view: View = ui.layer()
  override val ground: View get() = pill

  init {
    deps.overPhoto(pill, strong = true, radius = 999f)
    pill.pad(ui, 8f, 8f, 20f, 8f)
    val mark = MascotView(ui.context, ui.px(32))
    ui.bind(mark) { mark.theme(it) }
    pill.addView(mark, ui.linear(ui.px(32), ui.px(32)))
    pill.addView(ui.dot("warning"))
    pill.addView(text)
    (view as android.widget.FrameLayout).addView(pill, ui.frame(ui.wrap(), ui.wrap(), Gravity.END or Gravity.TOP))
  }

  override fun bind(now: Long) {
    val count = store.today?.needsCount ?: 0
    pill.shown(count > 0)
    text.say(if (count == 1) "1 needs you" else "$count need you")
  }
}

class EventsCard(deps: CardDeps, idle: Boolean, titled: Boolean = true) : ListCard(deps, "Today", "calendar", idle, titled) {
  override fun bind(now: Long) {
    val upcoming = Agenda.todaysEvents(deps.store.today?.events ?: emptyList(), now)
    hideWhenEmpty(upcoming.isEmpty())
    if (!changed(upcoming.map { event -> listOf(event, starts(event, now), soon(event, now)) })) return
    body.removeAllViews()
    showEmpty(if (upcoming.isEmpty() && !idle) ui.emptyState("calendarCheck", FrameCopy.FREE_TODAY, FrameCopy.NOTHING_ELSE_TODAY) else null)
    for (event in upcoming) body.addView(row(event, now))
  }

  private fun row(event: com.visor.frame.data.Event, now: Long): View {
    val row = FitRow(ui.context, ui, 14f)
    row.minimumHeight = ui.touch(52f)
    if (!idle) opens(row, event.title) { Detail(DetailKind.EVENT, event.id) }
    row.addView(ui.text(15f, "muted", mono = true).apply {
      text = starts(event, now)
      minWidth = ui.px(84)
    })
    row.addView(ui.text(18f).name().apply { text = event.title }, ui.linear(0, ui.wrap(), 1f))
    soon(event, now)?.let { row.addView(ui.text(15f, "muted").optional().apply { text = it }) }
    return row
  }

  private fun starts(event: com.visor.frame.data.Event, now: Long) = if (event.allDay) "All day" else deps.formats.time(event.start, now)

  private fun soon(event: com.visor.frame.data.Event, now: Long) = if (Agenda.startsSoon(event, now)) Formats.until(event.start - now) else null
}

class WorkingCard(deps: CardDeps) : ListCard(deps, "Working", null, false) {
  override fun bind(now: Long) {
    val list = deps.store.today?.working ?: emptyList()
    if (!changed(list.map { work -> dayOf(work, now).let { day -> listOf(work, day, end(work, now, day == TODAY)) } })) return
    body.removeAllViews()
    if (list.isEmpty()) body.addView(empty("Nothing running."))
    val days = list.groupBy { work -> dayOf(work, now) }
      .entries.sortedBy { if (it.key == TODAY) 0 else 1 }
    days.forEachIndexed { index, (day, works) ->
      if (day != TODAY) body.addView(ruled(ui.text(15f, "muted", 500).apply {
        text = day
        setPadding(0, if (index > 0) ui.px(8) else 0, 0, 0)
      }, index == 0))
      for (work in works) body.addView(row(work, now, day == TODAY))
    }
  }

  private fun row(work: com.visor.frame.data.Work, now: Long, today: Boolean): View {
    val row = FitRow(ui.context, ui, 12f)
    row.minimumHeight = ui.touch(48f)
    work.chat?.let { chat -> opens(row, work.title) { Detail(DetailKind.CHAT, chat) } }
    val soon = isSoon(work, now)
    row.addView(if (work.running) ui.dot("accent") else ui.icon("clock", 20f, if (soon) "accent" else "dim"))
    work.ref?.let { row.addView(ui.text(15f, "muted", mono = true).optional(2).apply { text = it }) }
    row.addView(ui.text(18f).name().apply { text = work.stage ?: work.title }, ui.linear(0, ui.wrap(), 1f))
    end(work, now, today)?.let { end ->
      if (work.running) work.instance?.let { row.addView(ui.instanceBadge(it, small = true).optional(1)) }
      row.addView(ui.text(15f, if (soon) "accent" else "muted").optional(1).apply { text = end })
    }
    return row
  }

  private fun dayOf(work: com.visor.frame.data.Work, now: Long) =
    work.next?.takeUnless { work.running }?.let { deps.formats.dayName(it, now) } ?: TODAY

  private fun isSoon(work: com.visor.frame.data.Work, now: Long) =
    !work.running && work.next != null && work.next > now && work.next - now < Instants.HOUR

  private fun end(work: com.visor.frame.data.Work, now: Long, today: Boolean): String? {
    val next = work.next
    return when {
      work.running -> work.detail
      next == null -> null
      isSoon(work, now) -> "In ${Formats.until(next - now).removePrefix("in ")}"
      today -> deps.formats.time(next, now)
      else -> deps.formats.clockWithPeriod(next)
    }
  }

  private companion object {
    const val TODAY = "Today"
  }
}

class TodosCard(deps: CardDeps, idle: Boolean, titled: Boolean = true) : ListCard(deps, FrameCopy.TODOS, "check", idle, titled) {
  private val ticks = HashMap<String, Pair<Boolean, Boolean>>()

  override fun bind(now: Long) {
    val all = deps.store.today?.todos ?: emptyList()
    val list = if (idle) all.filter { !it.done } else all
    hideWhenEmpty(list.isEmpty())
    val inputs = list.map { todo -> listOf(todo, tickOf(todo), deps.formats.dueLine(todo.due, todo.overdue, now)) }
    if (!changed(inputs)) return
    body.removeAllViews()
    showEmpty(if (list.isEmpty() && !idle) ui.emptyState("listChecks", FrameCopy.NOTHING_TO_DO, FrameCopy.ASK_TO_ADD_TODO) else null)
    for (todo in list) body.addView(if (idle) dueRow(todo, now) else todoRow(todo, now))
  }

  private fun dueRow(todo: Todo, now: Long): View {
    val row = ui.row(14f)
    row.minimumHeight = ui.px(60)
    val box = View(ui.context)
    ui.bind(box) { box.background = ui.shape(0, 4f, it[if (todo.overdue) "warning" else "muted"], 2f) }
    row.addView(box, ui.linear(ui.px(18), ui.px(18)))
    val words = ui.column(2f)
    words.addView(ui.text(18f).name().apply { text = todo.title })
    deps.formats.dueLine(todo.due, todo.overdue, now)?.let { due ->
      words.addView(ui.text(15f, if (todo.overdue) "warning" else "muted", lines = 0).apply { text = due })
    }
    row.addView(words, ui.linear(0, ui.wrap(), 1f))
    return row
  }

  private fun tickOf(todo: Todo) = ticks[todo.id]?.takeIf { it.second == todo.done }

  private fun todoRow(todo: Todo, now: Long): View {
    val tick = tickOf(todo)
    if (tick == null) ticks.remove(todo.id)
    val done = tick?.first ?: todo.done
    val row = ui.row(4f)
    row.minimumHeight = ui.touch(48f)
    val boxTarget = ui.layer()
    boxTarget.isClickable = true
    boxTarget.contentDescription = "Done: ${todo.title}"
    boxTarget.isSelected = done
    val box = CheckView(ui.context, ui)
    box.checked = done
    boxTarget.addView(box, ui.frame(ui.px(28), ui.px(28), Gravity.CENTER))
    row.addView(boxTarget, ui.linear(ui.touch(48f), ui.touch(48f)))
    val open = FitRow(ui.context, ui, 14f)
    open.minimumHeight = ui.touch(48f)
    open.pad(ui, 8f, 0f)
    opens(open, todo.title) { Detail(DetailKind.TODO, todo.id) }
    val words = ui.column(2f)
    words.addView(ui.text(18f, if (done) "dim" else "text").name().apply {
      text = todo.title
      if (done) paintFlags = paintFlags or android.graphics.Paint.STRIKE_THRU_TEXT_FLAG
    })
    deps.formats.dueLine(todo.due, todo.overdue, now)?.takeIf { !done }?.let { due ->
      words.addView(ui.text(15f, if (todo.overdue) "warning" else "muted", lines = 0).apply { text = due })
    }
    open.addView(words, ui.linear(0, ui.wrap(), 1f))
    row.addView(open, ui.linear(0, ui.wrap(), 1f))
    boxTarget.setOnClickListener {
      ticks[todo.id] = !done to todo.done
      bind(System.currentTimeMillis())
      deps.actions.setTodo(todo.id, todo.title, !done) {
        ticks.remove(todo.id)
        bind(System.currentTimeMillis())
      }
    }
    return row
  }
}

class ClockCard(private val deps: CardDeps, private val card: LayoutCard, private val idle: Boolean) : CardView {
  private val ui = deps.ui
  private val column = ui.column(4f)
  private val time = ui.text(112f, "text", 300)
  private val date = ui.text(22f, "text", 500)
  private val weatherRow = ui.row(10f)
  private val weatherIcon = ui.weatherIcon("cloudy", 24f, if (idle) "bg-solid" else "panel")
  private val weatherTemp = ui.text(20f, "text", 500)
  private val weatherText = ui.text(20f, "muted")
  private val stale = ui.text(16f, "muted")
  override val view: View = ui.layer()
  private var width = 0
  private var height = 0

  init {
    if (idle) deps.overPhoto(column) else ui.surface(column, "panel", 16f, "border-subtle")
    column.pad(ui, 28f, 20f, 28f, 22f)
    if (idle) column.gravity = Gravity.START or Gravity.BOTTOM
    time.letterSpacing = -2f / 112f
    time.contentDescription = "Time"
    // Every line hugs its words. A TextView that fills its column doesn't ask for a new layout when
    // its text changes, so where the column hugged its lines "10:00" kept the width "9:59" had and
    // lost its minutes.
    column.addView(time, ui.linear(ui.wrap(), ui.wrap()))
    column.addView(date, ui.linear(ui.wrap(), ui.wrap()))
    weatherRow.addView(weatherIcon)
    val words = ui.row(6f, center = false)
    words.addView(weatherTemp)
    words.addView(weatherText)
    weatherRow.addView(words)
    column.addView(weatherRow, ui.linear(ui.wrap(), ui.wrap()))
    column.addView(stale, ui.linear(ui.wrap(), ui.wrap()))
    (view as android.widget.FrameLayout).addView(column, ui.frame(ui.match(), ui.match()))
  }

  override fun fit(width: Int, height: Int) {
    this.width = width
    this.height = height
    bind(System.currentTimeMillis())
  }

  override fun bind(now: Long) {
    time.say(deps.formats.clock(now))
    val weather = deps.store.today?.weather?.takeIf { card.h >= 3 || idle }
    val text = staleText(deps.store.connection, now)
    stale.say(text)
    stale.shown(text != null)
    if (width == 0) {
      date.say(deps.formats.date(now))
      return
    }
    val inner = width - column.paddingLeft - column.paddingRight
    val dateText = date.firstFitting(deps.formats.dates(now), inner)
    date.say(dateText)
    date.shown(dateText != null)
    weatherRow.shown(weather != null)
    if (weather != null) {
      ui.weather(weatherIcon, weather.condition, if (idle) "bg-solid" else "panel")
      val temperature = Formats.degrees(weather.temperature)
      weatherTemp.say(temperature)
      val room = inner - ui.px(24) - ui.px(10) - weatherTemp.widthOf(temperature).toInt() - ui.px(6)
      val words = weatherText.firstFitting(listOf(WeatherText.summary(weather), WeatherText.label(weather.condition)), room)
      weatherText.say(words)
      weatherText.shown(words != null)
      weatherRow.shown(room >= 0)
    }
    sizeTime(inner)
  }

  private fun sizeTime(inner: Int) {
    val room = height - column.paddingTop - column.paddingBottom
    val perText = time.widthOf(time.text) / time.textSize / FILL
    fun below() = listOf(date, weatherRow, stale).filter { it.visibility == View.VISIBLE }.sumOf {
      ui.px(4) + if (it === weatherRow) maxOf(ui.px(24), weatherTemp.lineHeight()) else (it as TextView).lineHeight()
    }
    val least = ui.textPx(28f)
    for (optional in listOf(weatherRow, date)) {
      if ((room - below()) / LINE >= least) break
      optional.shown(false)
    }
    val size = minOf((room - below()) / LINE, inner / perText).coerceIn(least, ui.textPx(112f))
    time.sizePx(size)
  }
}

class CheckView(context: android.content.Context, private val ui: Ui) : View(context) {
  private val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG)
  private val rect = android.graphics.RectF()
  private val tick = android.graphics.Path()

  var checked = false
    set(value) {
      field = value
      invalidate()
    }

  var mixed = false
    set(value) {
      field = value
      invalidate()
    }

  override fun onDraw(canvas: android.graphics.Canvas) {
    val t = ui.tokens
    val inset = ui.pxf(1f)
    rect.set(inset, inset, width - inset, height - inset)
    val radius = ui.pxf(6f)
    paint.style = android.graphics.Paint.Style.FILL
    paint.color = if (checked) t["accent"] else t["panel-light"]
    canvas.drawRoundRect(rect, radius, radius, paint)
    paint.style = android.graphics.Paint.Style.STROKE
    paint.strokeWidth = ui.pxf(2f)
    paint.color = if (checked) t["accent"] else t["border-strong"]
    canvas.drawRoundRect(rect, radius, radius, paint)
    if (!checked) return
    paint.color = t["on-accent"]
    paint.strokeCap = android.graphics.Paint.Cap.ROUND
    paint.strokeJoin = android.graphics.Paint.Join.ROUND
    if (mixed) {
      canvas.drawLine(width * 0.28f, height * 0.5f, width * 0.72f, height * 0.5f, paint)
      return
    }
    tick.reset()
    tick.moveTo(width * 0.27f, height * 0.52f)
    tick.lineTo(width * 0.43f, height * 0.68f)
    tick.lineTo(width * 0.74f, height * 0.34f)
    canvas.drawPath(tick, paint)
  }
}
