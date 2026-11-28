package com.visor.frame.ui

import android.annotation.SuppressLint
import android.graphics.RectF
import android.graphics.drawable.ColorDrawable
import android.view.Gravity
import android.view.MotionEvent
import android.view.ViewConfiguration
import kotlin.math.abs
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import com.visor.frame.data.Card as LayoutCard
import com.visor.frame.data.Connection
import com.visor.frame.data.Store
import com.visor.frame.logic.Agenda
import com.visor.frame.logic.Formats
import com.visor.frame.logic.Panel
import com.visor.frame.logic.Schedule
import com.visor.frame.logic.WeatherText

/** "Offline, updated 12 m ago" while the stream is down and what shows is the last good data. */
fun staleText(connection: Connection, now: Long): String? = when (connection) {
  is Connection.Offline -> connection.since?.let { "Offline, updated ${Formats.ago(now - it)}" } ?: "Can't reach Visor"
  else -> null
}

/**
 * The frame at rest: the album with the owner's widgets over it, or between the night hours a dim
 * clock on black. A tap anywhere wakes it; a sideways swipe over the photos goes to the next or
 * the previous one. Its text changes only when a section does or the minute turns.
 */
@SuppressLint("ClickableViewAccessibility")
class IdleScreen(
  private val ui: Ui,
  private val store: Store,
  private val formats: Formats,
  onWake: () -> Unit,
  private val onSwipe: (Int) -> Unit,
) {
  val view: FrameLayout = ui.layer()
  val photos = PhotosView(ui.context)
  val widgets: FrameLayout = ui.layer()
  private val night = NightClock(ui, store, formats)
  private val grid = CardGrid(ui.context, ui, firstRow = 0, rows = com.visor.frame.data.Grid.ROWS)
  private val cards = mutableListOf<CardView>()
  private var placed: Triple<Float, List<LayoutCard>, Panel>? = null
  private var cardsUi = ui

  var dark = false
    private set

  init {
    // No ground behind the photos, which cover the screen; the photo view paints one until the first.
    ui.bind(view) {
      view.background = if (dark) ColorDrawable(it["night"]) else null
      photos.emptyColor = it["bg"]
    }
    view.addView(photos, ui.frame(ui.match(), ui.match()))
    view.addView(widgets, ui.frame(ui.match(), ui.match()))
    view.addView(night.view, ui.frame(ui.match(), ui.match()))
    widgets.addView(grid, ui.frame(ui.match(), ui.match()))
    view.contentDescription = "Show today"
    view.isClickable = true
    view.setOnClickListener { onWake() }
    view.setOnTouchListener(Gestures())
    // A card that steps aside or moves takes its blur with it.
    grid.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> placePanels() }
  }

  /**
   * The owner's cards over the photos, at the layout's scale (`deps.ui`) on its panels
   * (`deps.panel`), made again only when they, the scale or the panels changed. Nothing in them
   * ticks faster than the minute.
   */
  fun place(deps: CardDeps, layout: List<LayoutCard>, now: Long) {
    val next = Triple(deps.ui.scale, layout, deps.panel)
    if (next == placed) return
    placed = next
    cardsUi = deps.ui
    grid.removeAllViews()
    cards.clear()
    for (card in layout) {
      val view = makeCard(deps, card, idle = true)
      cards += view
      grid.add(view, card)
    }
    render(now)
  }

  /**
   * A tap wakes the frame, as a click, and a swipe across goes to the next or the previous photo.
   * Two fingers are the owner menu's, so they do neither.
   */
  private inner class Gestures : View.OnTouchListener {
    private var x = 0f
    private var y = 0f
    private var several = false

    override fun onTouch(v: View, e: MotionEvent): Boolean {
      when (e.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          x = e.x
          y = e.y
          several = false
        }
        MotionEvent.ACTION_POINTER_DOWN -> several = true
        MotionEvent.ACTION_UP -> {
          val dx = e.x - x
          val dy = e.y - y
          if (several) return true
          if (!dark && abs(dx) > ui.pxf(SWIPE_DP) / ui.scale && abs(dx) > abs(dy) * 1.5f) {
            onSwipe(if (dx < 0) 1 else -1)
            return true
          }
          val slop = ViewConfiguration.get(v.context).scaledTouchSlop * 2
          if (abs(dx) < slop && abs(dy) < slop) v.performClick()
        }
      }
      return true
    }
  }

  /** Night or day, by the owner's night hours; answers whether it changed. */
  fun setDark(value: Boolean): Boolean {
    if (dark == value) return false
    dark = value
    night.view.shown(dark)
    photos.shown(!dark)
    widgets.shown(!dark)
    view.background = if (dark) ColorDrawable(ui.tokens["night"]) else null
    return true
  }

  /** The idle cards and, at night, the night clock, drawn from the store. */
  fun render(now: Long) {
    for (card in cards) card.bind(now)
    if (dark) night.render(now)
  }

  private var aside = false
  private var docked: View? = null
  private val dockedMoved = View.OnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> placePanels() }

  /**
   * Hides the widgets while the docked voice panel sits where they do, fading over 0.2 s; the
   * photo blurs under that panel instead, as under theirs.
   */
  fun widgetsAside(value: Boolean, over: View? = null) {
    if (docked !== over) {
      docked?.removeOnLayoutChangeListener(dockedMoved)
      over?.addOnLayoutChangeListener(dockedMoved)
      docked = over
    } else if (aside == value) return
    if (aside != value) widgets.animate().alpha(if (value) 0f else 1f).setDuration(200).onLayer(widgets).start()
    aside = value
    placePanels()
  }

  /** Tells the photos where each shown card's panel is, for the blur under it; the voice's while aside. */
  private fun placePanels() {
    val docked = docked
    photos.panels = if (aside) listOfNotNull(docked?.let { place(it, ui) }) else cards.mapNotNull { card ->
      val panel = card.ground
      if (card.view.visibility != View.VISIBLE || panel.visibility != View.VISIBLE) return@mapNotNull null
      place(panel, cardsUi)
    }
  }

  /** Where a panel is over the photos, and its corners, by the photos' corner. */
  private fun place(panel: View, look: Ui): PanelPlace? {
    if (panel.width == 0) return null
    val from = IntArray(2).also(view::getLocationInWindow)
    val at = IntArray(2).also(panel::getLocationInWindow)
    // Its slide in isn't over yet: where it comes to rest.
    val x = (at[0] - from[0]).toFloat()
    val y = (at[1] - from[1]).toFloat() - panel.translationY
    val w = panel.width.toFloat()
    val h = panel.height.toFloat()
    return PanelPlace(RectF(x, y, x + w, y + h), minOf(look.pxf(OVER_PHOTO_RADIUS), w / 2, h / 2))
  }

  companion object {
    /** How far a finger goes across for a swipe, rather than a tap. */
    private const val SWIPE_DP = 64f
  }
}

/** The night clock: black, the time and the day in the theme's dim, the mascot dimmed, a step aside each day. */
class NightClock(private val ui: Ui, private val store: Store, private val formats: Formats) {
  val view: FrameLayout = ui.layer()
  private val column = ui.column(8f).apply { gravity = Gravity.CENTER_HORIZONTAL }
  private val time: TextView = ui.text(168f, "night-text", 300)
  private val line: TextView = ui.text(22f, "night-text")
  private val next = ui.row(12f, center = false)
  private val nextTime = ui.text(20f, "night-accent", mono = true)
  private val nextTitle = ui.text(20f, "night-text")
  private val stale = ui.text(16f, "night-text")

  init {
    ui.bind(view) { view.setBackgroundColor(it["night"]) }
    val mark = MascotView(ui.context, ui.px(128))
    ui.bind(mark) { mark.theme(it) }
    mark.alpha = 0.55f
    column.addView(mark, LinearLayout.LayoutParams(ui.px(128), ui.px(128)).apply { bottomMargin = ui.px(20) })
    time.letterSpacing = -4f / 168f
    time.contentDescription = "Night clock"
    // Wrapped, not stretched: beside the mascot's fixed size a stretched child wouldn't size the column.
    column.addView(time, ui.linear(ui.wrap(), ui.wrap()))
    column.addView(line, ui.linear(ui.wrap(), ui.wrap()))
    next.addView(ui.text(20f, "night-text").apply { text = "Tomorrow" })
    next.addView(nextTime)
    next.addView(nextTitle)
    column.addView(next, LinearLayout.LayoutParams(ui.wrap(), ui.wrap()).apply { topMargin = ui.px(20) })
    column.addView(stale, ui.linear(ui.wrap(), ui.wrap()))
    view.addView(column, ui.frame(ui.wrap(), ui.wrap(), Gravity.CENTER))
    view.shown(false)
  }

  fun render(now: Long) {
    val (year, month, day) = formats.ymd(now)
    val (x, y) = Schedule.nightOffset(year, month, day)
    column.translationX = ui.pxf(x.toFloat())
    column.translationY = ui.pxf(y.toFloat())
    time.say(formats.clock(now))
    val weather = store.today?.weather
    line.say(
      if (weather == null) formats.weekday(now)
      else "${formats.weekday(now)}, ${Formats.degrees(weather.temperature)} and ${WeatherText.label(weather.condition).lowercase()}",
    )
    val tomorrow = store.today?.tomorrow
    next.shown(tomorrow != null)
    if (tomorrow != null) {
      nextTime.say(formats.time(tomorrow.start, now))
      nextTitle.say(tomorrow.title)
    }
    val text = staleText(store.connection, now)
    stale.say(text)
    stale.shown(text != null)
  }
}
