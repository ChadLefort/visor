package com.visor.frame.ui

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.TextView
import com.visor.frame.Actions
import com.visor.frame.data.HomeCall
import com.visor.frame.data.Part
import com.visor.frame.data.Store
import com.visor.frame.data.VacuumUpkeep
import com.visor.frame.logic.Formats
import com.visor.frame.logic.UpkeepText
import kotlin.math.roundToInt

/** How much of a part's life is left, as a thin rounded bar: accent, or warning once it's due. */
class PartBar(context: Context, private val ui: Ui) : View(context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val rect = RectF()
  var percent = 0.0
  var due = false

  init {
    // The words beside it say what's left.
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    ui.bind(this) { invalidate() }
  }

  override fun onDraw(canvas: Canvas) {
    val t = ui.tokens
    val bar = ui.pxf(10f)
    val top = (height - bar) / 2
    val radius = bar / 2
    rect.set(0f, top, width.toFloat(), top + bar)
    paint.color = t["panel-dark"]
    canvas.drawRoundRect(rect, radius, radius, paint)
    rect.right = (width * percent / 100).toFloat().coerceAtLeast(bar)
    paint.color = t[if (due) "warning" else "accent"]
    canvas.drawRoundRect(rect, radius, radius, paint)
  }
}

/**
 * A vacuum's upkeep and history, from its screen's Upkeep, as the web frame's: its parts from its
 * consumable sensors, what's at the dock, its errors, Do Not Disturb and its voice, and its totals
 * and last cleans. Each shows only when the vacuum reports it.
 */
class VacuumUpkeepView(
  private val ui: Ui,
  private val store: Store,
  private val formats: Formats,
  private val actions: Actions,
  onBack: () -> Unit,
) : TabView {
  override val view: LinearLayout = ui.column()
  private val header = DetailHeader(ui, onBack)
  private val missing = ui.text(18f, "muted", lines = 2)
  private val again = ui.button("Try again")
  private val columns = ui.row(32f, center = false)
  private val parts = panel("Parts")
  private val partRows = ui.column()
  private val dockTitle = ui.text(16f, "dim").apply { text = "At the dock" }
  private val dock = ui.row(12f, center = false)
  private val errors = panel("Errors")
  private val errorRows = ui.column(8f)
  private val settings = ui.column(12f)
  private val dnd = ui.row(12f)
  private val dndHours = ui.text(16f, "dim", mono = true)
  private val dndSwitch = SwitchView(ui.context, ui).apply { contentDescription = "Do Not Disturb" }
  private val voice = ui.row(12f)
  private val volume = SeekBar(ui.context).apply { contentDescription = "Voice" }
  private val volumeValue = ui.text(16f, "dim", mono = true)
  private val history = panel("History")
  private val totals = ui.row(24f, center = false)
  private val cleans = ui.column()
  private var id: String? = null
  private var upkeep: VacuumUpkeep? = null
  private var failed = false
  // The vacuum's state it was last read in: a clean ending adds to its history.
  private var readFor: String? = null
  private var shown: Any? = null
  // What the owner just set, shown until Visor's upkeep says something else.
  private var dndPending: Pair<Boolean, Boolean>? = null
  private var dragging = false

  private fun panel(title: String): LinearLayout = ui.column(8f).apply {
    ui.surface(this, "panel", 16f, "border-subtle")
    pad(ui, 22f, 16f)
    contentDescription = title
    addView(ui.text(16f, "dim").apply { text = title })
  }

  init {
    view.addView(header.view, ui.linear(ui.match(), ui.px(104)))
    val body = ui.layer()
    body.setPadding(ui.px(32), 0, ui.px(32), ui.px(32))
    val note = ui.column(12f)
    note.addView(missing)
    note.addView(again, ui.linear(ui.wrap(), ui.wrap()))
    again.pad(ui, 20f, 0f)
    again.setOnClickListener { read(force = true) }
    body.addView(note, ui.frame(ui.match(), ui.wrap()))
    val left = ui.column(16f)
    parts.addView(partRows, ui.linear(ui.match(), ui.wrap()))
    left.addView(parts, ui.linear(ui.match(), ui.wrap()))
    left.addView(dockTitle)
    left.addView(dock, ui.linear(ui.match(), ui.wrap()))
    errors.addView(errorRows, ui.linear(ui.match(), ui.wrap()))
    left.addView(errors, ui.linear(ui.match(), ui.wrap()))
    columns.addView(left, ui.linear(0, ui.match(), 1f))
    val right = ui.column(16f)
    ui.surface(settings, "panel", 16f, "border-subtle")
    settings.pad(ui, 22f, 12f)
    dnd.addView(ui.icon("moon", 22f, "muted"))
    val dndWords = ui.column()
    dndWords.addView(ui.text(17f, "text").apply { text = "Do Not Disturb" })
    dndWords.addView(dndHours)
    dnd.addView(dndWords, ui.linear(0, ui.wrap(), 1f))
    dnd.addView(dndSwitch)
    settings.addView(dnd, ui.linear(ui.match(), ui.wrap()))
    voice.minimumHeight = ui.touch(48f)
    voice.addView(ui.icon("speaker", 22f, "muted"))
    voice.addView(ui.text(17f, "text").apply { text = "Voice" }, ui.linear(ui.px(120), ui.wrap()))
    voice.addView(volume, ui.linear(0, ui.touch(48f), 1f))
    voice.addView(volumeValue, ui.linear(ui.px(36), ui.wrap()))
    volumeValue.gravity = android.view.Gravity.END
    settings.addView(voice, ui.linear(ui.match(), ui.wrap()))
    right.addView(settings, ui.linear(ui.match(), ui.wrap()))
    history.addView(totals, ui.linear(ui.match(), ui.wrap()))
    val scroll = ScrollView(ui.context).apply {
      isVerticalScrollBarEnabled = false
      addView(cleans, FrameLayout.LayoutParams(ui.match(), ui.wrap()))
    }
    history.addView(scroll, ui.linear(ui.match(), 0, 1f))
    right.addView(history, ui.linear(ui.match(), 0, 1f))
    columns.addView(right, ui.linear(0, ui.match(), 1f))
    body.addView(columns, ui.frame(ui.match(), ui.match()))
    view.addView(body, ui.linear(ui.match(), 0, 1f))
    ui.bind(volume) { t ->
      volume.progressTintList = ColorStateList.valueOf(t["muted"])
      volume.progressBackgroundTintList = ColorStateList.valueOf(t["panel-dark"])
      volume.thumbTintList = ColorStateList.valueOf(t["muted"])
    }
    dndSwitch.setOnClickListener { toggleDnd() }
    volume.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
      override fun onProgressChanged(bar: SeekBar, progress: Int, fromUser: Boolean) {
        if (fromUser) volumeValue.say(volumeAt(progress)?.let { format(it) })
      }

      override fun onStartTrackingTouch(bar: SeekBar) {
        dragging = true
      }

      override fun onStopTrackingTouch(bar: SeekBar) {
        dragging = false
        setVolume(bar.progress)
      }
    })
  }

  fun open(id: String) {
    if (this.id != id) {
      upkeep = null
      failed = false
      shown = null
      dndPending = null
    }
    this.id = id
    readFor = null
  }

  private fun entity() = store.home?.entities?.firstOrNull { it.id == id }

  private fun read(force: Boolean = false) {
    val vacuum = entity() ?: return
    if (!force && readFor == vacuum.state) return
    readFor = vacuum.state
    actions.vacuumUpkeep(vacuum.id) { next ->
      if (id != vacuum.id) return@vacuumUpkeep
      if (next != null) upkeep = next
      failed = next == null
      render(System.currentTimeMillis())
    }
  }

  private fun format(value: Double) = if (value % 1.0 == 0.0) value.toLong().toString() else value.toString()

  private fun volumeAt(progress: Int): Double? = upkeep?.volume?.let { it.min + progress * it.step }

  private fun setVolume(progress: Int) {
    val vacuum = entity() ?: return
    val number = upkeep?.volume ?: return
    val value = volumeAt(progress) ?: return
    actions.home(HomeCall(vacuum.id, "set_value", part = number.id, value = value), vacuum.name) { read(force = true) }
  }

  private fun toggleDnd() {
    val vacuum = entity() ?: return
    val quiet = upkeep?.quiet ?: return
    val on = dndPending?.takeIf { it.second == quiet.on }?.first ?: quiet.on
    val mark = !on to quiet.on
    dndPending = mark
    dndSwitch.set(!on)
    actions.home(HomeCall(vacuum.id, if (on) "turn_off" else "turn_on", part = quiet.id), vacuum.name) { ok ->
      if (!ok && dndPending === mark) dndPending = null
      read(force = true)
    }
  }

  override fun render(now: Long) {
    val vacuum = entity()
    header.title.say(vacuum?.name ?: "Vacuum")
    header.subtitle.say(if (vacuum == null) "No longer pinned" else "Upkeep and history")
    header.back.contentDescription = "Back to ${vacuum?.name ?: "the vacuum"}"
    read()
    val data = upkeep
    val empty = data?.empty == true
    missing.say(
      when {
        vacuum == null -> null
        data == null && failed -> "Couldn't read its upkeep."
        empty -> "${vacuum.name} doesn't report its parts or history."
        else -> null
      },
    )
    missing.shown(missing.text.isNotEmpty())
    again.shown(data == null && failed)
    columns.shown(vacuum != null && data != null && !empty)
    if (data == null || empty) return
    val key = data to formats.dateKey(now)
    if (key != shown) {
      shown = key
      renderParts(data)
      renderDock(data)
      renderErrors(data)
      renderHistory(data, now)
    }
    renderSettings(data)
  }

  private fun renderParts(data: VacuumUpkeep) {
    parts.shown(data.parts.isNotEmpty())
    partRows.removeAllViews()
    data.parts.forEachIndexed { index, part ->
      partRows.addView(partRow(part), ui.linear(ui.match(), ui.wrap()))
      if (index < data.parts.size - 1) partRows.addView(hairline(), ui.linear(ui.match(), ui.px(1)))
    }
  }

  private fun partRow(part: Part): LinearLayout {
    val due = UpkeepText.due(part)
    val row = ui.row(12f)
    row.minimumHeight = ui.touch(52f)
    row.contentDescription = "${part.name}, ${UpkeepText.part(part)}"
    row.addView(ui.icon(PART_ICONS[part.kind] ?: "gauge", 20f, if (due) "warning" else "muted"))
    row.addView(ui.text(17f, "text").apply { text = part.name }, ui.linear(ui.px(140), ui.wrap()))
    val bar = PartBar(ui.context, ui).apply {
      percent = part.percent ?: 0.0
      this.due = due
      shown(part.percent != null)
    }
    row.addView(bar, ui.linear(0, ui.px(20), 1f))
    if (part.percent == null) row.addView(View(ui.context), ui.linear(0, 1, 1f))
    row.addView(
      ui.text(17f, if (due) "warning" else "text").apply {
        text = UpkeepText.part(part)
        gravity = android.view.Gravity.END
      },
      ui.linear(ui.px(130), ui.wrap()),
    )
    return row
  }

  private fun renderDock(data: VacuumUpkeep) {
    dockTitle.shown(data.dock.isNotEmpty())
    dock.shown(data.dock.isNotEmpty())
    dock.removeAllViews()
    for (fact in data.dock) {
      val wants = UpkeepText.wants(fact)
      val box = ui.column(4f)
      ui.surface(box, "panel", 16f, "border-subtle")
      box.pad(ui, 18f, 14f)
      box.addView(ui.text(16f, "dim").apply { text = fact.name })
      val line = ui.row(8f)
      line.addView(ui.icon(if (wants) "close" else "check", 20f, if (wants) "warning" else "accent"))
      line.addView(ui.text(18f, if (wants) "warning" else "text").apply { text = UpkeepText.fact(fact) })
      box.addView(line)
      dock.addView(box, ui.linear(0, ui.wrap(), 1f))
    }
  }

  private fun renderErrors(data: VacuumUpkeep) {
    val list = data.errors
    errors.shown(list != null)
    errorRows.removeAllViews()
    if (list == null) return
    for (text in list.ifEmpty { listOf(null) }) {
      val line = ui.row(10f)
      line.addView(ui.icon(if (text == null) "check" else "close", 20f, if (text == null) "accent" else "warning"))
      line.addView(ui.text(18f, if (text == null) "text" else "warning", lines = 2).apply { this.text = text ?: "None right now" })
      errorRows.addView(line, ui.linear(ui.match(), ui.wrap()))
    }
  }

  private fun renderSettings(data: VacuumUpkeep) {
    val quiet = data.quiet
    val number = data.volume
    settings.shown(quiet != null || number != null)
    dnd.shown(quiet != null)
    if (quiet != null) {
      dndSwitch.set(dndPending?.takeIf { it.second == quiet.on }?.first ?: quiet.on)
      val hours = if (quiet.from != null && quiet.to != null) UpkeepText.hoursSpan(quiet.from, quiet.to) else null
      dndHours.say(hours)
      dndHours.shown(hours != null)
    }
    voice.shown(number != null)
    if (number != null && !dragging) {
      volume.max = ((number.max - number.min) / number.step).roundToInt()
      volume.progress = ((number.value - number.min) / number.step).roundToInt()
      volumeValue.say(format(number.value))
    }
  }

  private fun renderHistory(data: VacuumUpkeep, now: Long) {
    val sums = data.totals
    history.shown(sums != null || data.cleans.isNotEmpty())
    totals.removeAllViews()
    val stats = listOfNotNull(
      sums?.cleans?.let { UpkeepText.total(it) to "cleans" },
      sums?.hours?.let { "${UpkeepText.total(it)} h" to "cleaning" },
      sums?.area?.let { UpkeepText.total(it, sums.areaUnit) to "covered" },
    )
    totals.shown(stats.isNotEmpty())
    for ((value, label) in stats) {
      val stat = ui.column()
      stat.addView(ui.text(28f).apply { text = value })
      stat.addView(ui.text(16f, "dim").apply { text = label })
      totals.addView(stat)
    }
    cleans.removeAllViews()
    data.cleans.forEachIndexed { index, clean ->
      val row = ui.row(12f)
      row.minimumHeight = ui.touch(52f)
      row.addView(ui.text(17f, "text").apply { text = formats.moment(clean.at, now, today = true) }, ui.linear(0, ui.wrap(), 1f))
      row.addView(ui.text(16f, "dim", mono = true).apply { text = UpkeepText.length(clean.minutes) })
      cleans.addView(row, ui.linear(ui.match(), ui.wrap()))
      if (index < data.cleans.size - 1) cleans.addView(hairline(), ui.linear(ui.match(), ui.px(1)))
    }
  }

  private fun hairline() = View(ui.context).also { line -> ui.bind(line) { line.setBackgroundColor(it["border-subtle"]) } }

  private companion object {
    val PART_ICONS = mapOf("brush" to "brush", "filter" to "wind", "sensor" to "locate", "mop" to "droplet")
  }
}
