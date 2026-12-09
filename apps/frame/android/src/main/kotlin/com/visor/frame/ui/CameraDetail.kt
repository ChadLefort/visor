package com.visor.frame.ui

import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import com.visor.frame.Actions
import com.visor.frame.data.CameraEvent
import com.visor.frame.data.Store
import com.visor.frame.generated.FrameCopy
import com.visor.frame.logic.Formats

class CameraDetail(
  private val ui: Ui,
  private val store: Store,
  private val formats: Formats,
  private val actions: Actions,
  onBack: () -> Unit,
) : TabView {
  override val view: LinearLayout = ui.column()
  private val header = DetailHeader(ui, onBack)
  private val slot = FrameLayout(ui.context)
  private val lastRing = Last("Last ring", "bell")
  private val lastMotion = Last("Last motion", "wind")
  private val todayList = ui.column()
  private val todayEmpty = ui.text(17f, "muted").apply { text = FrameCopy.NOTHING_YET_TODAY }
  private val fill = Setting("Fill the frame when the doorbell rings")
  private val quiet = Setting("Quiet rings for an hour")
  private var id: String? = null
  private var playing = false
  private var today: List<CameraEvent>? = null
  private var todayKey: Any? = null
  private var ringPending: Pair<Boolean, Boolean>? = null
  private var quietPending: Pair<Boolean, Boolean>? = null

  private inner class Last(label: String, icon: String) {
    val view: LinearLayout = ui.column(8f)
    val glyph = ui.icon(icon, 26f, if (icon == "bell") "warning" else "text")
    val time: TextView = ui.text(24f, if (icon == "bell") "warning" else "text")

    init {
      ui.surface(view, "panel", 16f, "border-subtle")
      view.pad(ui, 20f, 18f)
      view.contentDescription = label
      view.addView(ui.text(16f, "dim").apply { text = label })
      val line = ui.row(10f)
      line.addView(glyph)
      line.addView(time)
      view.addView(line)
    }
  }

  private inner class Setting(label: String) {
    val view: LinearLayout = ui.row(12f)
    val note: TextView = ui.text(16f, "dim")
    val switch = SwitchView(ui.context, ui).apply { contentDescription = label }

    init {
      val words = ui.column()
      words.addView(ui.text(17f, "text").apply { text = label })
      words.addView(note)
      view.addView(words, ui.linear(0, ui.wrap(), 1f))
      view.addView(switch)
    }
  }

  init {
    view.addView(header.view, ui.linear(ui.match(), ui.px(104)))
    val body = ui.row(48f, center = false)
    body.pad(ui, 32f, 0f, 32f, 32f)
    ui.bind(slot) { slot.background = ui.shape(it["panel-dark"], 12f) }
    slot.clipToOutline = true
    body.addView(slot, ui.linear(ui.px(520), ui.match()))
    val side = ui.column(16f)
    val lasts = ui.row(16f, center = false)
    lasts.addView(lastRing.view, ui.linear(0, ui.wrap(), 1f))
    lasts.addView(lastMotion.view, ui.linear(0, ui.wrap(), 1f))
    side.addView(lasts, ui.linear(ui.match(), ui.wrap()))
    val todayPanel = ui.column(8f)
    ui.surface(todayPanel, "panel", 16f, "border-subtle")
    todayPanel.pad(ui, 20f, 18f)
    todayPanel.contentDescription = "Today"
    todayPanel.addView(ui.text(16f, "dim").apply { text = "Today" })
    todayPanel.addView(todayEmpty)
    val scroll = ScrollView(ui.context).apply {
      isVerticalScrollBarEnabled = false
      addView(todayList, FrameLayout.LayoutParams(ui.match(), ui.wrap()))
    }
    todayPanel.addView(scroll, ui.linear(ui.match(), 0, 1f))
    side.addView(todayPanel, ui.linear(ui.match(), 0, 1f))
    val settings = ui.column(4f)
    ui.surface(settings, "panel", 16f, "border-subtle")
    settings.pad(ui, 20f, 12f)
    settings.addView(fill.view, ui.linear(ui.match(), ui.wrap()))
    settings.addView(quiet.view, ui.linear(ui.match(), ui.wrap()))
    side.addView(settings, ui.linear(ui.match(), ui.wrap()))
    body.addView(side, ui.linear(0, ui.match(), 1f))
    view.addView(body, ui.linear(ui.match(), 0, 1f))
    fill.switch.setOnClickListener { toggleRing() }
    quiet.switch.setOnClickListener { toggleQuiet() }
  }

  fun open(id: String) {
    if (this.id != id) {
      visible(false)
      today = null
      todayKey = null
      ringPending = null
      quietPending = null
    }
    this.id = id
  }

  fun visible(shown: Boolean) {
    val entity = id ?: return
    val host = CameraHosts.host ?: return
    if (shown == playing) return
    playing = shown
    if (shown) host.show(slot, entity) else host.hide(slot)
  }

  private fun ringsOnFrame(entity: String) = store.screens.any { tab ->
    tab.pages.any { page -> page.any { it.kind == "camera" && it.entity == entity && it.ring } }
  }

  private fun quietNow(entity: String, now: Long) = store.cameras[entity]?.quiet?.takeIf { it > now }

  private fun shownRing(entity: String): Boolean {
    val current = ringsOnFrame(entity)
    return ringPending?.takeIf { it.second == current }?.first ?: current
  }

  private fun shownQuiet(entity: String, now: Long): Boolean {
    val current = quietNow(entity, now) != null
    return quietPending?.takeIf { it.second == current }?.first ?: current
  }

  private fun toggleRing() {
    val entity = id ?: return
    val next = !shownRing(entity)
    val mark = next to ringsOnFrame(entity)
    ringPending = mark
    render(System.currentTimeMillis())
    actions.changeCamera(entity, "the doorbell", ring = next) {
      if (ringPending === mark) ringPending = null
      render(System.currentTimeMillis())
    }
  }

  private fun toggleQuiet() {
    val entity = id ?: return
    val now = System.currentTimeMillis()
    val next = !shownQuiet(entity, now)
    val mark = next to (quietNow(entity, now) != null)
    quietPending = mark
    render(now)
    actions.changeCamera(entity, "Quiet rings", quiet = next) {
      if (quietPending === mark) quietPending = null
      render(System.currentTimeMillis())
    }
  }

  private fun followToday(entity: String) {
    val info = store.cameras[entity]
    val key = Triple(entity, info?.ring, info?.motion)
    if (key == todayKey) return
    todayKey = key
    actions.cameraToday(entity) { events ->
      if (todayKey != key || events == null) return@cameraToday
      today = events
      render(System.currentTimeMillis())
    }
  }

  override fun render(now: Long) {
    val entity = id ?: return
    val info = store.cameras[entity]
    val card = store.screens.flatMap { tab -> tab.pages.flatten() }.firstOrNull { it.kind == "camera" && it.entity == entity }
    val area = store.home?.areas?.firstOrNull { it.id == info?.area }
    header.title.say(card?.title ?: info?.name ?: CameraCard.cameraName(entity))
    header.subtitle.say(area?.let { "${it.name}, live" } ?: "Live")
    slot.contentDescription = "${header.title.text} live"
    lastRing.time.say(info?.ring?.let { formats.moment(it, now) } ?: "Not yet")
    lastMotion.time.say(info?.motion?.let { formats.moment(it, now) } ?: "Not yet")
    followToday(entity)
    renderToday(now)
    fill.switch.set(shownRing(entity))
    val quieted = shownQuiet(entity, now)
    quiet.switch.set(quieted)
    val until = quietNow(entity, now)
    quiet.note.say(if (quieted && until != null) "Until ${formats.moment(until, now)}" else null)
    quiet.note.shown(quieted && until != null)
  }

  private var todayShown: Any? = null

  private fun renderToday(now: Long) {
    val events = today
    todayEmpty.shown(events?.isEmpty() == true)
    val key = events to formats.dateKey(now)
    if (key == todayShown) return
    todayShown = key
    todayList.removeAllViews()
    events?.forEachIndexed { index, event ->
      val row = ui.row(12f)
      row.minimumHeight = ui.touch(52f)
      row.addView(ui.icon(if (event.ring) "bell" else "wind", 20f, if (event.ring) "warning" else "muted"))
      row.addView(ui.text(17f, "text").apply { text = if (event.ring) "Someone rang" else "Motion" }, ui.linear(0, ui.wrap(), 1f))
      row.addView(ui.text(16f, "dim", mono = true).apply { text = formats.moment(event.at, now) })
      todayList.addView(row, ui.linear(ui.match(), ui.wrap()))
      if (index < events.size - 1) todayList.addView(hairline(), ui.linear(ui.match(), ui.px(1)))
    }
  }

  private fun hairline() = View(ui.context).also { line -> ui.bind(line) { line.setBackgroundColor(it["border-subtle"]) } }
}
