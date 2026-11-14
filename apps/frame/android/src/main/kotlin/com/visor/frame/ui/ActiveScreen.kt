package com.visor.frame.ui

import android.view.Choreographer
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.view.ViewGroup
import com.visor.frame.Actions
import com.visor.frame.data.Area
import com.visor.frame.data.Card as LayoutCard
import com.visor.frame.data.Grid
import com.visor.frame.data.Store
import com.visor.frame.logic.Centering
import com.visor.frame.logic.Packing
import com.visor.frame.generated.FrameCardRules
import com.visor.frame.generated.FrameIcons
import com.visor.frame.generated.FrameLayoutContract
import com.visor.frame.data.TabLayout
import com.visor.frame.logic.CardSizes
import com.visor.frame.logic.Formats
import com.visor.frame.logic.ShowTimer
import com.visor.frame.logic.ShowTimes
import com.visor.frame.logic.WeatherText

/** What the active frame shows: a tab by its id (null keeps the one on screen), or a detail screen for one entity. */
data class Screen(val tab: String? = null, val detail: Detail? = null)

/** The detail screens there are: Home's, then Today's, Weather's and a server's. */
enum class DetailKind {
  LIGHT,
  CLIMATE,
  VACUUM,
  /** A vacuum's upkeep and history, from its screen; its id is the vacuum's. */
  UPKEEP,
  CAMERA,
  COVER,
  LOCK,
  FAN,
  SENSOR,
  MEDIA,
  CHAT,
  EVENT,
  TODO,
  WEATHER,
  SERVER,
  /** A smaller kind's sheet over the tab, like a switch's or an alarm's. */
  SHEET,
}

data class Detail(val kind: DetailKind, val id: String, val steps: List<Int>? = null)

/** A screen's view, drawn from the store when it shows and when its sections change while it shows. */
interface TabView {
  val view: View
  fun render(now: Long)
}

/**
 * The card for one layout card, by its kind; over the idle photos, the idle look. `cell` is how
 * wide its grid's cells are at scale 1, narrower under a tab's area chips.
 */
fun makeCard(deps: CardDeps, card: LayoutCard, idle: Boolean, cell: Int = FrameLayoutContract.CELL): CardView = kindOf(deps, card, idle, cell).also {
  // An entity card takes the owner's title and icon itself, as it makes its look.
  if (card.kind != "entity") it.retitle(card.title, card.icon)
}

private fun kindOf(deps: CardDeps, card: LayoutCard, idle: Boolean, cell: Int): CardView = when (card.kind) {
  "needs" -> if (!idle) NeedsCard(deps) else if (CardSizes.needsList(card.w, card.h)) NeedsCard(deps, idle) else NeedsPill(deps)
  "events" -> if (CardSizes.nextUp(card.w, card.h)) NextUpCard(deps, idle) else EventsCard(deps, idle, !idle || CardSizes.titled(card.h))
  "working" -> WorkingCard(deps)
  "todos" -> TodosCard(deps, idle, !idle || CardSizes.titled(card.h))
  "clock" -> ClockCard(deps, card, idle)
  "weather-now" -> WeatherNowCard(deps, card, idle)
  "weather-hourly" -> HourlyCard(deps, card, cell)
  "weather-daily" -> DailyCard(deps)
  "camera" -> CameraCard(deps, card)
  "server" -> ServerCard(deps, card)
  "containers" -> BusyContainersCard(deps)
  else -> EntityCard(deps, card)
}

/** The "All" chip's icon, drawn once the shared list has it. */
private const val ALL_ICON = "layout-grid"

/**
 * One tab: its pages of cards, each a grid under the header, side by side in a strip that slides a
 * page at a time (translation only, laid out once), with dots under the header for the pages when
 * there's more than one. With area chips on, picking a room gathers that room's entity cards from
 * every page, packed from the top left ([Packing]), as many pages as they need; "All" shows the
 * designed pages.
 */
class TabScreen(private val deps: CardDeps, layout: TabLayout) : TabView {
  private val ui = deps.ui
  override val view = InertLayer(ui.context)
  private val column = ui.column()
  private val chips = ui.row(10f)
  private val strip = PageStrip(ui.context)
  private val dots = ui.row(8f).apply { gravity = Gravity.CENTER }
  private val cards = mutableListOf<CardView>()
  private var area: String? = null
  private var pages: List<List<LayoutCard>> = emptyList()
  // Whether the cards were made under the area chips, on their narrower cells.
  private var underChips = false
  /** Whether its cards were made since the store last drew them. */
  var unbound = true
    private set
  // What the chips and the dots were last made from, to make them again only when it changes.
  private var chipsFrom: Any? = null
  private var dotsFrom: Any? = null
  var layout: TabLayout = layout
    private set

  /** The page on screen. */
  var page = 0
    private set

  val pageCount get() = pages.size

  init {
    chips.pad(ui, 16f, 0f, 16f, 8f)
    column.addView(HorizontalScrollView(ui.context).apply {
      isHorizontalScrollBarEnabled = false
      addView(chips)
    })
    column.addView(strip, ui.linear(ui.match(), 0, 1f))
    view.addView(column, ui.frame(ui.match(), ui.match()))
    // Under the header, centred, in the grid's top gap or the gap under the chips: they take no room
    // from the cards.
    view.addView(dots, ui.frame(ui.match(), ui.px(6), Gravity.TOP))
    build()
  }

  /** Takes the tab's new layout; its cards are made again only when they changed. */
  fun update(next: TabLayout) {
    if (next == layout) return
    val rebuild = next.pages != layout.pages || next.center != layout.center
    layout = next
    if (rebuild) build()
  }

  /** The pages this tab shows now: the designed ones, or the picked room's cards packed. */
  private fun pagesNow(): List<List<LayoutCard>> {
    val room = area ?: return layout.pages
    // The room's entity and camera cards from every page, in reading order, packed as Visor packs
    // them; weather, lists and the clock wait for "All".
    val inRoom = Packing.readingOrder(layout.pages).filter { card -> areaOf(card) == room }
    return Packing.pack(inRoom)
  }

  /** A card's room: its entity's, or its camera's from the `cameras` section; none for the rest. */
  private fun areaOf(card: LayoutCard): String? = when (card.kind) {
    "entity" -> deps.store.home?.entities?.firstOrNull { it.id == card.entity }?.area
    "camera" -> card.entity?.let { deps.store.cameras[it]?.area }
    else -> null
  }

  /** The rooms of the tab's cards Home Assistant knows, which show as chips when the tab has them. */
  private fun chipAreas(): List<Area> {
    if (!layout.areaChips) return emptyList()
    val rooms = layout.cards.mapNotNull(::areaOf).toSet()
    return deps.store.home?.areas?.filter { it.id in rooms } ?: emptyList()
  }

  private fun build() {
    unbound = true
    pages = pagesNow()
    underChips = chipAreas().isNotEmpty()
    val cell = if (underChips) FrameCardRules.CHIPS_CELL_WIDTH else FrameLayoutContract.CELL
    strip.removeAllViews()
    cards.clear()
    for (pageCards in pages) {
      val shift = if (layout.center) Centering.offset(pageCards) else Centering.NONE
      val grid = CardGrid(ui.context, ui, firstRow = 1, rows = Grid.ROWS - 1, shift = shift)
      for (card in pageCards) {
        val view = makeCard(deps, card, idle = false, cell = cell)
        cards += view
        grid.add(view, card)
      }
      strip.addView(grid)
    }
    go(0, animate = false)
    renderDots()
  }

  /**
   * Moves to `next` page, sliding there unless `animate` is off; answers false when there's no
   * such page, for the screen to go to the next or the previous tab.
   */
  fun go(next: Int, animate: Boolean = true): Boolean {
    if (next !in pages.indices) return false
    page = next
    strip.show(next, animate)
    renderDots()
    return true
  }

  private fun renderDots() {
    val from = pages.size to page
    if (from == dotsFrom) return
    dotsFrom = from
    dots.removeAllViews()
    dots.shown(pages.size > 1)
    if (pages.size < 2) return
    for (index in pages.indices) {
      val dot = View(ui.context)
      ui.bind(dot) { dot.background = ui.shape(it[if (index == page) "accent" else "border-strong"], 3f) }
      dot.contentDescription = "Page ${index + 1} of ${pages.size}"
      dot.isSelected = index == page
      dots.addView(dot, ui.linear(ui.px(6), ui.px(6)))
    }
  }

  override fun render(now: Long) {
    renderChips()
    for (card in cards) card.bind(now)
    unbound = false
  }

  /** Draws the tab only when its cards are new: under a card opening over it, it's drawn already. */
  fun renderIfNew(now: Long) {
    if (unbound) render(now)
  }

  /** Whether the tab is on screen, which a camera card streams only while. */
  fun shown(visible: Boolean) = cards.forEach { it.shown(visible) }

  private fun renderChips() {
    val areas = chipAreas()
    val on = areas.isNotEmpty()
    // The cards are made again on the cells they now sit on, keeping the page.
    if (on != underChips) {
      val keep = page
      build()
      go(keep.coerceAtMost(pages.lastIndex), animate = false)
    }
    chips.shown(on)
    // Centred in the 16 px between the chips and the cards, the chips' 8 px below them and the cards' own.
    (dots.layoutParams as FrameLayout.LayoutParams).topMargin = (if (on) ui.touch(48f) else 0) + (ui.px(16) - ui.px(6)) / 2
    if (!on) {
      if (area != null) filter(null)
      return
    }
    if (area != null && areas.none { it.id == area }) filter(null)
    // The chips' icons take the theme's colors as they're made.
    val from = listOf(areas, area, ui.tokens)
    if (from == chipsFrom) return
    chipsFrom = from
    chips.removeAllViews()
    for ((id, name, icon) in listOf(Triple(null, "All", ALL_ICON)) + areas.map { Triple(it.id, it.name, it.icon) }) {
      val chosen = id == area
      val chip = ui.text(16f, if (chosen) "accent" else "muted", 500).apply {
        text = name
        // The area's icon before its name, at the text's size and in its color: accent when picked.
        icon?.takeIf { it in FrameIcons.SHAPES }?.let { name ->
          setCompoundDrawablesWithIntrinsicBounds(IconView.drawable(name, textSize, ui.tokens[if (chosen) "accent" else "muted"]), null, null, null)
          compoundDrawablePadding = ui.px(8)
        }
        gravity = Gravity.CENTER
        minHeight = ui.touch(48f)
        pad(ui, 20f, 0f)
        isClickable = true
        isSelected = chosen
        contentDescription = name
        setOnClickListener {
          filter(id)
          renderChips()
          render(System.currentTimeMillis())
        }
      }
      ui.surface(chip, if (chosen) "panel-light" else null, 999f, if (chosen) "accent-border" else "border")
      chips.addView(chip, ui.linear(ui.wrap(), ui.touch(48f)))
    }
  }

  private fun filter(next: String?) {
    if (next == area) return
    area = next
    build()
  }
}

/**
 * The dashboard's body: a sideways swipe across it, more across than down, turns the page. A child
 * that asks for the finger first (a slider, the dial) keeps it.
 */
class SwipeFrame(private val ui: Ui, private val onSwipe: (Int) -> Unit) : FrameLayout(ui.context) {
  private val slop = android.view.ViewConfiguration.get(ui.context).scaledTouchSlop
  private var startX = 0f
  private var startY = 0f
  private var dragging = false

  override fun onInterceptTouchEvent(event: android.view.MotionEvent): Boolean {
    when (event.actionMasked) {
      android.view.MotionEvent.ACTION_DOWN -> {
        startX = event.x
        startY = event.y
        dragging = false
      }
      android.view.MotionEvent.ACTION_MOVE -> {
        val dx = event.x - startX
        val dy = event.y - startY
        if (kotlin.math.abs(dx) > slop * 2 && kotlin.math.abs(dx) > kotlin.math.abs(dy) * 1.5f) dragging = true
      }
    }
    return dragging
  }

  @android.annotation.SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(event: android.view.MotionEvent): Boolean {
    // On empty space the frame has the finger from the start: it watches the drag itself.
    if (event.actionMasked == android.view.MotionEvent.ACTION_MOVE && !dragging) onInterceptTouchEvent(event)
    if (event.actionMasked == android.view.MotionEvent.ACTION_UP && dragging) {
      val dx = event.x - startX
      if (kotlin.math.abs(dx) >= ui.pxf(SWIPE)) onSwipe(if (dx < 0) 1 else -1)
      dragging = false
    }
    if (event.actionMasked == android.view.MotionEvent.ACTION_CANCEL) dragging = false
    return dragging || event.actionMasked == android.view.MotionEvent.ACTION_DOWN
  }

  private companion object {
    /** How far across a finger goes for a swipe. */
    const val SWIPE = 64f
  }
}

/**
 * A tab's pages side by side, each the strip's width, laid out once; showing a page slides the
 * whole strip there by its translation, so nothing lays out again during the slide.
 */
class PageStrip(context: android.content.Context) : ViewGroup(context) {
  private var shown = 0

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    val width = MeasureSpec.getSize(widthMeasureSpec)
    val height = MeasureSpec.getSize(heightMeasureSpec)
    val exact = { size: Int -> MeasureSpec.makeMeasureSpec(size, MeasureSpec.EXACTLY) }
    for (i in 0 until childCount) getChildAt(i).measure(exact(width), exact(height))
    setMeasuredDimension(width, height)
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    for (i in 0 until childCount) getChildAt(i).layout(i * width, 0, (i + 1) * width, height)
    for (i in 0 until childCount) getChildAt(i).translationX = -shown * width.toFloat()
  }

  fun show(page: Int, animate: Boolean) {
    shown = page
    for (i in 0 until childCount) {
      val child = getChildAt(i)
      val to = -page * width.toFloat()
      child.animate().cancel()
      if (animate && width > 0) child.animate().translationX(to).setDuration(SLIDE_MS).start() else child.translationX = to
    }
  }

  private companion object {
    const val SLIDE_MS = 220L
  }
}

/**
 * The frame once touched: the header in the grid's first row, with the time, the owner's tabs, the
 * quick controls and the way back to the photos, then the tab on screen, or a detail screen in
 * place of both. The quick controls' sheet lies over the tab; the notice and the confirm dialog sit
 * over all of it.
 */
class ActiveScreen(
  private val ui: Ui,
  private val store: Store,
  private val formats: Formats,
  private val actions: Actions,
  quickHost: QuickHost,
  private val timer: ShowTimer,
  private val onIdle: () -> Unit,
) {
  val view: FrameLayout = ui.layer()
  private val column = ui.column()
  private val header = ui.row(20f)
  private val time = ui.text(40f, "text")
  private val date = ui.text(16f, "text", 500)
  private val weather = ui.text(16f, "muted")
  private val weatherIcon = ui.weatherIcon("cloudy", 18f, "bg")
  private val stale = ui.text(16f, "muted")
  private var tabsShown: Any? = null
  private var segments = Segments(ui, emptyList(), false) {}
  // A sideways swipe over the cards turns the page, then the tab; a slider or the dial holding the
  // finger keeps it.
  private val body = SwipeFrame(ui) { swipe(it) }
  private val notice = ui.text(18f, "text", lines = 2)
  private val confirm = ConfirmDialog(ui, actions)
  private val deps = CardDeps(ui, store, formats, actions) { show(it) }
  private val screens = LinkedHashMap<String, TabScreen>()
  private val light = LightDetail(ui, store, actions) { show(Screen(screen.tab)) }
  private val climate = ClimateDetail(ui, store, actions) { show(Screen(screen.tab)) }
  private val vacuum = VacuumDetail(ui, store, actions, { show(Screen(screen.tab)) }) { id ->
    show(Screen(screen.tab, Detail(DetailKind.UPKEEP, id)))
  }
  private val upkeep = VacuumUpkeepView(ui, store, formats, actions) {
    show(Screen(screen.tab, screen.detail?.let { Detail(DetailKind.VACUUM, it.id) }))
  }
  private val camera = CameraDetail(ui, store, formats, actions) { show(Screen(screen.tab)) }
  private val cover = CoverDetail(ui, store, actions) { show(Screen(screen.tab)) }
  private val lock = LockDetail(ui, store, actions) { show(Screen(screen.tab)) }
  private val fan = FanDetail(ui, store, actions) { show(Screen(screen.tab)) }
  private val sensor = SensorDetail(ui, store, actions, formats, { show(Screen(screen.tab)) }) { show(Screen(screen.tab, it)) }
  private val media = MediaDetail(ui, store, actions) { show(Screen(screen.tab)) }
  private val today = TodayScreens(ui, store, formats, actions, { chat -> show(Screen(screen.tab, Detail(DetailKind.CHAT, chat))) }) { show(Screen(screen.tab)) }
  private val sheet = EntitySheet(ui, store, formats, actions) { show(Screen(screen.tab)) }
  val quick = QuickSheet(ui, store, formats, actions, quickHost)
  private val quickButton = ui.iconButton("settings", "Quick controls")
  // The screens shown so far, by name, for the log to tell a first show from another.
  private val seen = HashSet<String>()
  // Whether the screen's cameras may stream, as last asked, and whether placing them waits.
  private var camerasOn = false
  private var camerasDue = false
  private val camerasTurn = Runnable { placeCameras() }
  // Each detail screen's layer, and the layer on screen when the last show ended, to fade from.
  private val detailLayers = mutableListOf<InertLayer>()
  private var layerOnScreen: InertLayer? = null

  var screen = Screen()
    private set

  /** Hears each screen the dashboard shows, so Visor can be told; set before the first is shown. */
  var onShown: () -> Unit = {}

  init {
    ui.bind(view) { view.setBackgroundColor(it["bg"]) }
    view.isClickable = true
    buildHeader()
    // Row 0 of the grid: 80 px, as every tab's first row.
    column.addView(header, ui.linear(ui.match(), ui.px(800 / Grid.ROWS)))
    column.addView(body, ui.linear(ui.match(), 0, 1f))
    for (detail in listOf(light, climate, vacuum, upkeep, camera, cover, lock, fan, sensor, media) + today.screens) addDetail(detail.view)
    view.addView(column, ui.frame(ui.match(), ui.match()))
    // Over the header and the tab, under the notice and the confirm dialog.
    view.addView(today.modal.view, ui.frame(ui.match(), ui.match()))
    view.addView(sheet.view, ui.frame(ui.match(), ui.match()))
    view.addView(quick.view, ui.frame(ui.match(), ui.match()))
    ui.bind(notice) { notice.background = ui.shape(it["panel"], 12f, it["danger-border"]) }
    notice.pad(ui, 20f, 12f)
    notice.maxWidth = ui.px(880)
    notice.shown(false)
    view.addView(notice, ui.frame(ui.wrap(), ui.wrap(), Gravity.CENTER_HORIZONTAL or Gravity.BOTTOM).apply {
      bottomMargin = ui.px(32)
    })
    view.addView(confirm.view, ui.frame(ui.match(), ui.match()))
    relayout(System.currentTimeMillis())
  }

  private fun buildHeader() {
    header.pad(ui, 24f, 0f)
    val mark = SentinelView(ui.context, ui.px(64))
    ui.bind(mark) { mark.theme(it) }
    header.addView(mark, ui.linear(ui.px(64), ui.px(64)))
    header.addView(time)
    val dateColumn = ui.column(2f)
    dateColumn.addView(date)
    val weatherLine = ui.row(6f)
    weatherLine.addView(weatherIcon)
    weatherLine.addView(weather)
    dateColumn.addView(weatherLine)
    header.addView(dateColumn)
    header.addView(segments.view, segmentsPlace())
    stale.gravity = Gravity.END
    header.addView(stale, ui.linear(0, ui.wrap(), 1f))
    // Lit while its sheet is open, as a chosen tab is.
    ui.bind(quickButton) { paintQuick(it) }
    quick.onClose = { paintQuick(ui.tokens) }
    quickButton.setOnClickListener {
      if (quick.shown) quick.close() else quick.open()
      paintQuick(ui.tokens)
    }
    header.addView(quickButton)
    val back = ui.iconButton("photos", "Back to photos")
    back.setOnClickListener { onIdle() }
    header.addView(back)
  }

  private fun paintQuick(t: com.visor.frame.theme.Tokens) {
    val open = quick.shown
    quickButton.isSelected = open
    (quickButton.getChildAt(0) as? IconView)?.color = t[if (open) "accent" else "muted"]
    quickButton.background = android.graphics.drawable.StateListDrawable().apply {
      addState(intArrayOf(android.R.attr.state_pressed), ui.shape(t["surface-active"], 8f, t["border"]))
      addState(intArrayOf(), if (open) ui.shape(t["accent-soft"], 8f, t["accent-border"]) else ui.shape(t["panel"], 8f, t["border"]))
    }
  }

  private fun segmentsPlace() = ui.linear(ui.wrap(), ui.wrap()).apply { leftMargin = ui.px(24) }

  /** The owner's tabs, in order: their ids. */
  fun tabs(): List<String> = store.screens.map { it.id }

  /**
   * Follows a new layout: the tabs in the header, each tab's cards (made again only where they
   * changed), and the tab on screen, which goes to the first if it's gone.
   */
  fun relayout(now: Long) {
    val layouts = store.screens
    val next = layouts.map { it.id to it.title }
    val icons = layouts.mapNotNull { tab -> tab.icon?.let { tab.id to it } }.toMap()
    if (next to icons != tabsShown) {
      tabsShown = next to icons
      val index = header.indexOfChild(segments.view)
      header.removeView(segments.view)
      // A tab closes the quick controls over it.
      segments = Segments(ui, next, false, icons) {
        quick.close()
        showTab(it)
      }
      header.addView(segments.view, index, segmentsPlace())
    }
    for (gone in screens.keys - layouts.map { it.id }.toSet()) screens.remove(gone)?.let {
      it.shown(false)
      body.removeView(it.view)
    }
    for (layout in layouts) screens[layout.id]?.update(layout)
    val tab = screen.tab?.takeIf { it in screens.keys || layouts.any { layout -> layout.id == it } } ?: layouts.first().id
    show(screen.copy(tab = tab), now)
  }

  /**
   * A tab's screen, made the first time it shows or ahead of it. Hidden, it stays laid out
   * (invisible, not gone), so showing it costs no new layout.
   */
  private fun screenFor(id: String): TabScreen? = screens[id] ?: store.screens.firstOrNull { it.id == id }?.let { layout ->
    TabScreen(deps, layout).also {
      screens[id] = it
      it.view.visibility = View.INVISIBLE
      body.addView(it.view, 0, ui.frame(ui.match(), ui.match()))
    }
  }

  /**
   * Makes and draws the first tab not ready yet (never made, or made again by a new layout), for
   * the photos' idle time; answers whether another is left. One a turn keeps each step short.
   */
  fun buildAhead(now: Long): Boolean {
    val next = store.screens.firstOrNull { screens[it.id]?.unbound != false } ?: return false
    screenFor(next.id)?.render(now)
    return store.screens.any { screens[it.id]?.unbound != false }
  }

  /** A tab at its first page, or another, as a tap on the tab or the way back from the photos opens it. */
  fun showTab(id: String, page: Int = 0, times: ShowTimes? = timer.begin()) {
    show(Screen(id), times = times)
    screens[id]?.let { tab -> tab.go(if (page < 0) tab.pageCount - 1 else page, animate = false) }
    onShown()
  }

  /**
   * A swipe: the next page (1) or the previous (-1); past the tab's last page, the next tab's
   * first, and before its first, the previous tab's last.
   */
  fun swipe(direction: Int) {
    if (screen.detail != null) return
    val id = screen.tab ?: return
    val tab = screens[id] ?: return
    if (tab.go(tab.page + direction)) {
      onShown()
      return
    }
    val ids = tabs()
    val next = ids.getOrNull(ids.indexOf(id) + direction) ?: return
    showTab(next, if (direction > 0) 0 else -1)
  }

  /** Shows a tab or a detail; `times` follows a tapped show to the log. */
  fun show(next: Screen, now: Long = System.currentTimeMillis(), times: ShowTimes? = timer.begin()) {
    val tab = next.tab ?: screen.tab ?: store.screens.first().id
    screen = next.copy(tab = tab)
    times?.let {
      it.name = next.detail?.kind?.name?.lowercase() ?: tab
      it.first = seen.add(it.name)
    }
    // An event's, a to-do's or a smaller kind's card lies over the tab, which stays in view; the
    // rest replace it.
    val full = next.detail != null && !overTab(next.detail.kind)
    header.shown(!full)
    segments.choose(tab)
    val shownTab = if (!full) screenFor(tab) else null
    val before = layerOnScreen
    for (layer in detailLayers) settle(layer)
    for ((id, tabScreen) in screens) {
      settle(tabScreen.view)
      tabScreen.view.visibility = if (id == tab && !full) View.VISIBLE else View.INVISIBLE
    }
    camerasOn = view.isShown
    camerasSoon()
    light.view.shown(next.detail?.kind == DetailKind.LIGHT)
    climate.view.shown(next.detail?.kind == DetailKind.CLIMATE)
    vacuum.view.shown(next.detail?.kind == DetailKind.VACUUM)
    upkeep.view.shown(next.detail?.kind == DetailKind.UPKEEP)
    camera.view.shown(next.detail?.kind == DetailKind.CAMERA)
    cover.view.shown(next.detail?.kind == DetailKind.COVER)
    lock.view.shown(next.detail?.kind == DetailKind.LOCK)
    fan.view.shown(next.detail?.kind == DetailKind.FAN)
    sensor.view.shown(next.detail?.kind == DetailKind.SENSOR)
    media.view.shown(next.detail?.kind == DetailKind.MEDIA)
    sheet.view.shown(next.detail?.kind == DetailKind.SHEET)
    today.show(next.detail, store.screens.firstOrNull { it.id == tab }?.title ?: "Today")
    next.detail?.let {
      when (it.kind) {
        DetailKind.LIGHT -> light.open(it.id, it.steps)
        DetailKind.CLIMATE -> climate.open(it.id)
        DetailKind.VACUUM -> vacuum.open(it.id)
        DetailKind.UPKEEP -> upkeep.open(it.id)
        DetailKind.CAMERA -> camera.open(it.id)
        DetailKind.COVER -> cover.open(it.id)
        DetailKind.LOCK -> lock.open(it.id)
        DetailKind.FAN -> fan.open(it.id)
        DetailKind.SENSOR -> sensor.open(it.id)
        DetailKind.MEDIA -> media.open(it.id)
        DetailKind.SHEET -> sheet.open(it.id)
        DetailKind.CHAT, DetailKind.EVENT, DetailKind.TODO, DetailKind.WEATHER, DetailKind.SERVER -> Unit
      }
    }
    val after = if (full) detailLayers.firstOrNull { it.getChildAt(0).visibility == View.VISIBLE } else shownTab?.view
    if (before != null && after != null && before !== after && before.parent != null && view.isShown && Fades.on(ui.context)) fade(before, after)
    layerOnScreen = after
    times?.built()
    // A card opening over the tab draws alone; the tab drew as it showed and with each update.
    val card = cardOver(next.detail?.kind)
    if (card != null) {
      shownTab?.renderIfNew(now)
      card.render(now)
    } else {
      current()?.render(now)
    }
    times?.bound()
    times?.let { logWhenDrawn(view, it) }
    onShown()
  }

  /** Ends a fade on a screen's layer at once: fully drawn, in place, taking touches. */
  private fun settle(layer: InertLayer) {
    layer.animate().cancel()
    layer.alpha = 1f
    layer.translationY = 0f
    layer.inert = false
  }

  /** A detail screen in a layer of its own, over the tabs, for it to fade in and out. */
  private fun addDetail(detail: View) {
    val layer = InertLayer(ui.context)
    layer.addView(detail, ui.frame(ui.match(), ui.match()))
    detailLayers += layer
    body.addView(layer, ui.frame(ui.match(), ui.match()))
  }

  /**
   * The screen on screen fades out as the next fades in, each on a layer: a tab to a tab, or a
   * detail rising as it comes and sinking as it goes. What leaves stays drawn, but a tap reaches
   * the next at once. A duration of 0 in [Fades] leaves that kind out.
   */
  private fun fade(from: InertLayer, to: InertLayer) {
    val detail = from in detailLayers || to in detailLayers
    val ms = if (detail) Fades.DETAIL_MS else Fades.TAB_MS
    if (ms == 0L) return
    val rise = ui.pxf(Fades.RISE)
    // A detail going keeps its screen in its layer until the fade ends; a tab is hidden whole.
    val leaving = if (from in detailLayers) from.getChildAt(0) else null
    if (leaving != null) leaving.visibility = View.VISIBLE else from.visibility = View.VISIBLE
    from.inert = true
    from.animate().alpha(0f).translationY(if (leaving != null) rise else 0f).setDuration(ms).withLayer().withEndAction {
      if (leaving != null) leaving.visibility = View.GONE else from.visibility = View.INVISIBLE
      from.alpha = 1f
      from.translationY = 0f
      from.inert = false
    }.start()
    to.alpha = 0f
    to.translationY = if (to in detailLayers) rise else 0f
    to.animate().alpha(1f).translationY(0f).setDuration(ms).withLayer().start()
  }

  /** Whether the dashboard itself is on screen; a camera on its tab streams only then. */
  fun visible(shown: Boolean) {
    camerasOn = shown
    camerasSoon()
  }

  /**
   * Starts and stops the cameras once the screen they follow is drawn, and the log has looked at
   * it: making or dropping the camera's WebView takes the main thread for up to a second on the
   * frame, which would otherwise hold the tab off the screen. Two frames on, then the next turn.
   */
  private fun camerasSoon() {
    if (camerasDue) return
    camerasDue = true
    Choreographer.getInstance().postFrameCallback { Choreographer.getInstance().postFrameCallback { view.post(camerasTurn) } }
  }

  private fun placeCameras() {
    camerasDue = false
    val tab = screen.tab
    for ((id, tabScreen) in screens) tabScreen.shown(camerasOn && id == tab && !fullDetail())
    camera.visible(camerasOn && screen.detail?.kind == DetailKind.CAMERA)
  }

  /** The tab or detail on screen now. */
  fun current(): TabView? = when {
    screen.detail?.kind == DetailKind.LIGHT -> light
    screen.detail?.kind == DetailKind.CLIMATE -> climate
    screen.detail?.kind == DetailKind.VACUUM -> vacuum
    screen.detail?.kind == DetailKind.UPKEEP -> upkeep
    screen.detail?.kind == DetailKind.CAMERA -> camera
    screen.detail?.kind == DetailKind.COVER -> cover
    screen.detail?.kind == DetailKind.LOCK -> lock
    screen.detail?.kind == DetailKind.FAN -> fan
    screen.detail?.kind == DetailKind.SENSOR -> sensor
    screen.detail?.kind == DetailKind.MEDIA -> media
    overTab(screen.detail?.kind) -> cardOver(screen.detail?.kind)?.let { card -> withCard(screen.tab?.let { screens[it] }, card) }
    screen.detail != null -> today.of(screen.detail?.kind)
    else -> screen.tab?.let { screens[it] }
  }

  /** The card a detail of this kind opens over the tab, or null for one that replaces it. */
  private fun cardOver(kind: DetailKind?): TabView? = when {
    kind == DetailKind.SHEET -> sheet
    TodayScreens.isModal(kind) -> today.modal
    else -> null
  }

  /** The tab on screen, whatever it shows. */
  fun currentTab(): TabScreen? = screen.tab?.let { screens[it] }?.takeIf { !fullDetail() }

  private fun fullDetail() = screen.detail != null && !overTab(screen.detail?.kind)

  /** Whether a detail is a card over the tab: an event's, a to-do's or a smaller kind's. */
  private fun overTab(kind: DetailKind?) = kind == DetailKind.SHEET || TodayScreens.isModal(kind)

  /** The tab with a card over it: drawn together, the card last. */
  private fun withCard(tab: TabView?, card: TabView): TabView = object : TabView {
    override val view: View get() = card.view

    override fun render(now: Long) {
      tab?.render(now)
      card.render(now)
    }
  }

  fun renderHeader(now: Long) {
    time.say(formats.clock(now))
    date.say(formats.date(now))
    val current = store.today?.weather
    weather.say(current?.let { "${Formats.degrees(it.temperature)}, ${WeatherText.summary(it)}" })
    weather.shown(current != null)
    weatherIcon.shown(current != null)
    current?.let { ui.weather(weatherIcon, it.condition, "bg") }
    stale.say(staleText(store.connection, now))
  }

  fun renderNotice(now: Long) {
    val current = store.notice?.takeIf { now - it.at < Store.NOTICE_MS }
    notice.say(current?.text)
    notice.shown(current != null)
  }

  fun renderConfirm(visible: Boolean) = confirm.render(store.confirm, visible)

  fun details(): List<TabView> = listOf(light, climate)
}

/**
 * Asks before a lock, a garage door or an alarm changes: a dialog on a darker tint, no blur, with
 * Cancel first. It only ever opens over the dashboard; one raised while the photos show is dropped.
 */
class ConfirmDialog(private val ui: Ui, private val actions: Actions) {
  val view: FrameLayout = ui.layer()
  private val title = ui.text(22f, "text", 600, lines = 0)
  private val body = ui.text(18f, "muted", lines = 0)
  private val accept = ui.button("", primary = true, height = 56f, size = 18f)
  private val dialog = ui.column()

  init {
    ui.bind(view) { view.setBackgroundColor(it["scrim"]) }
    view.isClickable = true
    view.setOnClickListener { actions.confirm(false) }
    dialog.isClickable = true
    ui.surface(dialog, "panel", 24f, "border")
    dialog.pad(ui, 32f)
    dialog.addView(title)
    body.setLineSpacing(0f, 1.35f)
    dialog.addView(body, LinearLayout.LayoutParams(ui.match(), ui.wrap()).apply {
      topMargin = ui.px(8)
      bottomMargin = ui.px(28)
    })
    val actionsRow = ui.row(12f).apply { gravity = Gravity.END }
    val cancel = ui.button("Cancel", height = 56f, size = 18f)
    cancel.setOnClickListener { actions.confirm(false) }
    accept.setOnClickListener { actions.confirm(true) }
    actionsRow.addView(cancel)
    actionsRow.addView(accept)
    dialog.addView(actionsRow, ui.linear(ui.match(), ui.wrap()))
    view.addView(dialog, ui.frame(ui.px(540), ui.wrap(), Gravity.CENTER))
    view.shown(false)
  }

  fun render(question: com.visor.frame.data.PendingConfirm?, visible: Boolean) {
    if (question != null && !visible) {
      actions.confirm(false)
      return
    }
    val opening = question != null && !view.isShown
    view.shown(question != null)
    if (question == null) return
    if (opening) {
      // The dialog rises 12 px as it fades in, in 0.18 s; at once with reduced motion.
      dialog.alpha = 0f
      dialog.translationY = ui.pxf(Fades.RISE)
      dialog.animate().alpha(1f).translationY(0f).setDuration(Fades.DETAIL_MS).withLayer().start()
    }
    title.say(question.title)
    body.say(question.body)
    accept.say(question.label)
    accept.contentDescription = question.label
  }
}
