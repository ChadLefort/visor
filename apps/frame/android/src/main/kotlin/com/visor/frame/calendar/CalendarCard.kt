package com.visor.frame.calendar

import android.graphics.drawable.StateListDrawable
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import com.visor.frame.Prefs
import com.visor.frame.generated.CalendarViewMode
import com.visor.frame.theme.Tokens
import com.visor.frame.ui.CardDeps
import com.visor.frame.ui.CardView
import com.visor.frame.ui.IconView
import com.visor.frame.ui.Segments
import com.visor.frame.ui.Ui
import com.visor.frame.ui.button
import com.visor.frame.ui.iconButton
import com.visor.frame.ui.pad
import com.visor.frame.ui.say
import com.visor.frame.ui.shown
import kotlin.math.roundToInt

class CalendarCard(private val deps: CardDeps) : CardView {
  private val ui: Ui = deps.ui
  private val prefs = Prefs(ui.context)
  private val root = object : FrameLayout(ui.context) {
    override fun onDetachedFromWindow() {
      super.onDetachedFromWindow()
      detachModals()
    }
  }
  override val view: View get() = root

  private val column = ui.column(10f)
  private val header = ui.row(8f)
  private val titleButton = ui.row(6f)
  private val titleText = ui.text(22f, "text", 600)
  private val todayButton = ui.button("Today", height = 48f, size = 16f)
  private val filterButton = ui.row(8f)
  private val filterIcon = ui.icon("slidersHorizontal", 18f, "muted")
  private val filterLabel = ui.text(16f, "text", 500)
  private val viewSwitch = Segments(ui, CalendarViewMode.entries.map { it.wire to it.label }, false) { id ->
    setMode(CalendarViewMode.of(id))
  }
  private val panelToggle = ui.iconButton("panelRightClose", "Hide day panel", 48f)
  private val banner = ui.row(12f)
  private val bannerText = ui.text(15f, "warning", lines = 2)
  private val retryButton = ui.button("Retry", height = 48f, size = 15f)
  private val content = ui.row(12f, center = false)
  private val mainSlot = ui.layer()

  private val monthView = CalendarMonthView(ui.context, ui, deps.formats) { day, already ->
    selectDay(day, already)
  }
  private val weekView = CalendarWeekView(
    ui,
    deps.formats,
    onSelectDay = { day, already -> selectDay(day, already) },
    onOpenItem = ::openItem,
  )
  private val agendaView = CalendarAgendaView(
    ui,
    deps.formats,
    multiDay = true,
    onOpenItem = ::openItem,
    onToggleTodo = ::toggleTodo,
  )
  private val dayPanel = CalendarAgendaView(
    ui,
    deps.formats,
    multiDay = false,
    onOpenItem = ::openItem,
    onToggleTodo = ::toggleTodo,
  )
  private val jumpModal = CalendarJumpModal(ui, deps.formats) { day ->
    selected = day
    render(System.currentTimeMillis(), allowFetch = true)
  }
  private val filterModal = CalendarFilterModal(ui) { next ->
    filter = next
    prefs.calendarFilter = next.serialize()
    render(System.currentTimeMillis(), allowFetch = false)
  }

  private val cache = object : LinkedHashMap<String, CachedRange>(CACHE_MAX + 1, 0.75f, true) {
    override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, CachedRange>?): Boolean =
      size > CACHE_MAX
  }
  private val todoOverrides = HashMap<String, Boolean>()

  private var mode: CalendarViewMode = CalendarViewMode.of(prefs.calendarView)
  private var filter: CalendarFilter = CalendarFilter.deserialize(prefs.calendarFilter)
  private var dayHidden: Boolean = prefs.calendarDayHidden
  private var selected: DayKey = DayKey.of(System.currentTimeMillis(), deps.formats)
  private var lastTodaySeen: DayKey = selected
  private var lastShown: CachedRange? = null
  private var inFlightKey: String? = null
  private var failedKey: String? = null
  private var failedAt: Long = 0L
  private var cardWidth: Int = 0
  private var visible: Boolean = false
  private var lastTodosToken: Any? = null
  private var lastThemeId: String? = null
  private var modalsAttached = false

  init {
    ui.surface(root, "bg", 0f)
    buildHeader()
    buildBanner()
    column.addView(header, ui.linear(ui.match(), ui.wrap()))
    column.addView(banner, ui.linear(ui.match(), ui.wrap()))

    mainSlot.addView(monthView, ui.frame(ui.match(), ui.match()))
    mainSlot.addView(weekView.view, ui.frame(ui.match(), ui.match()))
    mainSlot.addView(agendaView.view, ui.frame(ui.match(), ui.match()))
    content.addView(mainSlot, ui.linear(0, ui.match(), 1f))
    content.addView(dayPanel.view, ui.linear(ui.px(292), ui.match()))
    column.addView(content, ui.linear(ui.match(), 0, 1f))
    root.addView(column, ui.frame(ui.match(), ui.match()))

    viewSwitch.choose(mode.wire)
    ui.bind(root) { t ->
      paintFilter(t)
      paintPanelToggle(t)
      render(System.currentTimeMillis(), allowFetch = false)
    }
  }

  private fun buildHeader() {
    titleButton.isClickable = true
    titleButton.minimumHeight = ui.touch(48f)
    titleButton.pad(ui, 10f, 0f)
    ui.surface(titleButton, null, 10f, pressed = "surface-active")
    titleButton.addView(titleText, ui.linear(ui.wrap(), ui.wrap()))
    titleButton.addView(ui.icon("chevronDown", 18f, "dim"), ui.linear(ui.px(18), ui.px(18)))
    titleButton.setOnClickListener {
      ensureModals()
      jumpModal.open(selected, currentToday(System.currentTimeMillis()))
    }
    header.addView(titleButton, ui.linear(ui.wrap(), ui.touch(48f)))

    val prev = ui.iconButton("back", "Previous period", 48f)
    val next = ui.iconButton("forward", "Next period", 48f)
    prev.setOnClickListener { step(-1) }
    next.setOnClickListener { step(1) }
    header.addView(prev)
    header.addView(next)

    todayButton.setOnClickListener {
      selected = currentToday(System.currentTimeMillis())
      render(System.currentTimeMillis(), allowFetch = true)
    }
    header.addView(todayButton)

    header.addView(View(ui.context), ui.linear(0, 0, 1f))

    filterButton.isClickable = true
    filterButton.gravity = Gravity.CENTER
    filterButton.minimumHeight = ui.touch(48f)
    filterButton.pad(ui, 14f, 0f)
    filterButton.addView(filterIcon, ui.linear(ui.px(18), ui.px(18)))
    filterButton.addView(filterLabel)
    filterButton.setOnClickListener {
      ensureModals()
      val payload = displayed()?.payload
      filterModal.open(
        filter,
        payload?.kindColors ?: emptyMap(),
        payload?.calendars ?: emptyList(),
        payload?.schedules ?: emptyList(),
      )
    }
    header.addView(filterButton, ui.linear(ui.wrap(), ui.touch(48f)))

    header.addView(viewSwitch.view, ui.linear(ui.wrap(), ui.wrap()))

    panelToggle.setOnClickListener {
      dayHidden = !dayHidden
      prefs.calendarDayHidden = dayHidden
      paintPanelToggle(ui.tokens)
      render(System.currentTimeMillis(), allowFetch = false)
    }
    header.addView(panelToggle)
  }

  private fun buildBanner() {
    banner.pad(ui, 14f, 8f)
    ui.surface(banner, "warning-soft", 10f, "warning-border")
    banner.addView(bannerText, ui.linear(0, ui.wrap(), 1f))
    retryButton.setOnClickListener {
      failedKey = null
      failedAt = 0L
      render(System.currentTimeMillis(), allowFetch = true, force = true)
    }
    banner.addView(retryButton)
    banner.shown(false)
  }

  private fun ensureModals() {
    if (modalsAttached) return
    val host = deps.overlayHost ?: root
    host.addView(jumpModal.view, ui.frame(ui.match(), ui.match()))
    host.addView(filterModal.view, ui.frame(ui.match(), ui.match()))
    modalsAttached = true
  }

  private fun detachModals() {
    if (!modalsAttached) return
    (jumpModal.view.parent as? ViewGroup)?.removeView(jumpModal.view)
    (filterModal.view.parent as? ViewGroup)?.removeView(filterModal.view)
    modalsAttached = false
  }

  override fun fit(width: Int, height: Int) {
    cardWidth = width
    val panelW = (width * 0.255f).roundToInt().coerceIn(ui.px(236), ui.px(310))
    val params = dayPanel.view.layoutParams as LinearLayout.LayoutParams
    if (params.width != panelW) {
      params.width = panelW
      dayPanel.view.layoutParams = params
    }
    render(System.currentTimeMillis(), allowFetch = false)
  }

  override fun shown(visible: Boolean) {
    this.visible = visible
    if (!visible) {
      jumpModal.close()
      filterModal.close()
      return
    }
    render(System.currentTimeMillis(), allowFetch = true)
  }

  override fun bind(now: Long) {
    val todayNow = DayKey.of(now, deps.formats)
    if (todayNow != lastTodaySeen) {
      if (selected == lastTodaySeen) selected = todayNow
      lastTodaySeen = todayNow
      cache.clear()
      lastShown = null
    }
    val todosToken = deps.store.today?.todos
    var force = false
    if (lastTodosToken != null && todosToken != lastTodosToken) {
      todoOverrides.clear()
      cache.clear()
      force = true
    }
    lastTodosToken = todosToken

    val themeId = themeId()
    if (lastThemeId != null && themeId != lastThemeId) {
      cache.clear()
      force = true
    }
    lastThemeId = themeId

    render(now, allowFetch = visible || root.isShown, force = force)
  }

  private fun currentToday(now: Long): DayKey =
    displayed()?.payload?.today?.let(DayKey::parse) ?: DayKey.of(now, deps.formats)

  private fun setMode(next: CalendarViewMode) {
    if (mode == next) return
    mode = next
    prefs.calendarView = next.wire
    viewSwitch.choose(next.wire)
    render(System.currentTimeMillis(), allowFetch = true)
  }

  private fun step(direction: Int) {
    selected = CalendarLogic.step(selected, mode, direction)
    render(System.currentTimeMillis(), allowFetch = true)
  }

  private fun selectDay(day: DayKey, alreadySelected: Boolean) {
    selected = day
    if (alreadySelected && dayHidden && mode != CalendarViewMode.AGENDA && canShowSidePanel()) {
      dayHidden = false
      prefs.calendarDayHidden = false
      paintPanelToggle(ui.tokens)
    }
    render(System.currentTimeMillis(), allowFetch = true)
  }

  private fun openItem(item: CalendarItem) {
    val applied = CalendarLogic.applyTodoOverrides(listOf(item), todoOverrides).first()
    deps.onCalendarItem(applied) { todoId, done ->
      todoOverrides[todoId] = done
      render(System.currentTimeMillis(), allowFetch = false)
    }
  }

  private fun toggleTodo(item: CalendarItem, done: Boolean) {
    val todo = item.todo ?: return
    val previous = todoOverrides[todo.id]
    todoOverrides[todo.id] = done
    render(System.currentTimeMillis(), allowFetch = false)
    deps.actions.setTodo(todo.id, item.title, done) {
      if (previous == null) todoOverrides.remove(todo.id) else todoOverrides[todo.id] = previous
      render(System.currentTimeMillis(), allowFetch = false)
    }
  }

  private fun themeId(): String = deps.store.theme?.id ?: "default"

  private fun requestKey(): String = "${mode.wire}/$selected/${themeId()}"

  private fun cached(): CachedRange? {
    val theme = themeId()
    return cache.values.lastOrNull { it.mode == mode && it.theme == theme && selected in it.payload.anchors }
  }

  private fun displayed(): CachedRange? =
    cached() ?: lastShown?.takeIf { it.mode == mode && it.theme == themeId() }

  private fun canShowSidePanel(): Boolean = cardWidth == 0 || cardWidth >= ui.px(740)

  private fun maybeFetch(key: String, cached: CachedRange?, now: Long, force: Boolean) {
    if (!shouldFetch(key, cached, inFlightKey, failedKey, failedAt, now, force)) return
    inFlightKey = key
    val asked = mode
    val theme = themeId()
    deps.actions.calendar(asked.wire, selected.toString()) { payload ->
      if (inFlightKey == key) inFlightKey = null
      val finishedAt = System.currentTimeMillis()
      if (payload != null) {
        failedKey = null
        failedAt = 0L
        cache["${asked.wire}/${payload.anchors.start}/$theme"] = CachedRange(payload, finishedAt, asked, theme)
      } else {
        failedKey = key
        failedAt = finishedAt
      }
      render(finishedAt, allowFetch = false)
    }
  }

  private fun paintFilter(t: Tokens) {
    val payload = displayed()?.payload
    val hidden = filter.hiddenCount(payload?.calendars ?: emptyList(), payload?.schedules ?: emptyList())
    val active = hidden > 0
    filterLabel.say(if (active) "Filter · $hidden" else "Filter")
    filterLabel.setTextColor(t[if (active) "accent" else "text"])
    filterIcon.color = t[if (active) "accent" else "muted"]
    filterButton.contentDescription = if (active) "Filter calendar, $hidden hidden" else "Filter calendar"
    val base = ui.shape(t[if (active) "accent-soft" else "panel"], 8f, t[if (active) "accent-border" else "border"])
    val pressed = ui.shape(t["surface-active"], 8f, t["border"])
    filterButton.background = StateListDrawable().apply {
      addState(intArrayOf(android.R.attr.state_pressed), pressed)
      addState(intArrayOf(), base)
    }
  }

  private fun paintPanelToggle(t: Tokens) {
    val iconName = if (dayHidden) "panelRightOpen" else "panelRightClose"
    panelToggle.contentDescription = if (dayHidden) "Show day panel" else "Hide day panel"
    (panelToggle.getChildAt(0) as? IconView)?.apply {
      name = iconName
      color = t[if (dayHidden) "muted" else "text"]
    }
  }

  private fun render(now: Long, allowFetch: Boolean, force: Boolean = false) {
    val key = requestKey()
    val current = cached()
    if (allowFetch) maybeFetch(key, current, now, force)
    if (current != null) lastShown = current

    val payload = displayed()?.payload
    val today = payload?.today?.let(DayKey::parse) ?: DayKey.of(now, deps.formats)
    val loading = current == null && inFlightKey == key
    val days = payload?.range?.days() ?: emptyList()

    titleText.say(payload?.label)
    titleButton.contentDescription = payload?.label?.let { "$it, jump to date" } ?: "Jump to date"
    todayButton.shown(payload?.showsToday != true)
    paintFilter(ui.tokens)

    val showToggle = canShowSidePanel()
    panelToggle.visibility = when {
      !showToggle -> View.GONE
      mode == CalendarViewMode.AGENDA -> View.INVISIBLE
      else -> View.VISIBLE
    }

    val errorMsg = when {
      failedKey == key -> "Couldn't load calendar events from Visor."
      payload != null && payload.errors.isNotEmpty() -> payload.errors.joinToString(" · ")
      else -> null
    }
    banner.shown(errorMsg != null)
    bannerText.say(errorMsg)
    retryButton.shown(failedKey == key)

    val items = CalendarLogic.applyTodoOverrides(payload?.items ?: emptyList(), todoOverrides)
    val byDay = CalendarLogic.groupByDay(items, filter)

    monthView.shown(mode == CalendarViewMode.MONTH)
    weekView.view.shown(mode == CalendarViewMode.WEEK)
    agendaView.view.shown(mode == CalendarViewMode.AGENDA)

    when (mode) {
      CalendarViewMode.MONTH -> monthView.set(days, payload?.anchors?.start, selected, today, byDay)
      CalendarViewMode.WEEK -> weekView.set(days, selected, today, byDay)
      CalendarViewMode.AGENDA -> agendaView.set(days, today, byDay, loading)
    }

    val showSide = mode != CalendarViewMode.AGENDA && !dayHidden && canShowSidePanel()
    dayPanel.view.shown(showSide)
    if (showSide) dayPanel.set(listOf(selected), today, byDay, loading)
  }

  internal data class CachedRange(
    val payload: CalendarPayload,
    val fetchedAt: Long,
    val mode: CalendarViewMode,
    val theme: String,
  )

  companion object {
    private const val CACHE_MAX = 8
    internal const val CACHE_TTL_MS = 120_000L
    internal const val FAILURE_BACKOFF_MS = 60_000L

    internal fun shouldFetch(
      key: String,
      cached: CachedRange?,
      inFlightKey: String?,
      failedKey: String?,
      failedAt: Long,
      now: Long,
      force: Boolean,
    ): Boolean {
      if (inFlightKey == key) return false
      if (force) return true
      if (failedKey == key && now - failedAt < FAILURE_BACKOFF_MS) return false
      return cached == null || cached.payload.reading || now - cached.fetchedAt >= CACHE_TTL_MS
    }
  }
}
