package com.visor.frame.ui

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import com.visor.frame.Actions
import com.visor.frame.data.Entity
import com.visor.frame.data.HomeCall
import com.visor.frame.data.Store
import com.visor.frame.logic.Entities
import com.visor.frame.logic.LightSteps
import com.visor.frame.logic.Formats
import com.visor.frame.theme.Tokens
import kotlin.math.roundToInt

/** A detail screen's header: the way back to Home, the entity's name and room, and room for a switch. */
class DetailHeader(ui: Ui, onBack: () -> Unit, backLabel: String = "Back to Home") {
  val view: LinearLayout = ui.row(20f)
  /** The way back, whose label a screen that goes back to its tab changes. */
  val back: LinearLayout = ui.iconButton("back", backLabel)
  val title: TextView = ui.text(28f, "text", 600)
  val subtitle: TextView = ui.text(16f, "muted")
  val end: LinearLayout = ui.row(14f)

  init {
    view.pad(ui, 32f, 0f)
    back.setOnClickListener { onBack() }
    view.addView(back)
    val titles = ui.column(4f)
    titles.addView(title)
    titles.addView(subtitle)
    view.addView(titles, ui.linear(0, ui.wrap(), 1f))
    view.addView(end)
  }
}

/** Sends a value as it moves at most every 250 ms, the latest last, and at once on [flush]. */
class Throttle<T>(private val ms: Long = 250, private val send: (T) -> Unit) {
  private val main = Handler(Looper.getMainLooper())
  private var last = 0L
  private var latest: T? = null
  private var waiting = false
  private val fire = Runnable { flush() }

  fun push(value: T) {
    latest = value
    val wait = ms - (System.currentTimeMillis() - last)
    if (wait <= 0) flush() else if (!waiting) {
      waiting = true
      main.postDelayed(fire, wait)
    }
  }

  fun flush() {
    main.removeCallbacks(fire)
    waiting = false
    val value = latest ?: return
    latest = null
    last = System.currentTimeMillis()
    send(value)
  }
}

/**
 * A light's brightness sent to Home Assistant one call at a time: a level set while one is on its
 * way waits and only the newest goes after it, so two can't land out of order and leave the light
 * at the older. The level shows at once and goes back if Home Assistant refuses it; 0 turns it off.
 */
class LightLevel(private val actions: com.visor.frame.Actions) {
  private var sending = false
  private var queued: Pair<Entity, Int>? = null

  fun set(entity: Entity, level: Int) {
    if (sending) {
      queued = entity to level
      return
    }
    sending = true
    val done: (Boolean) -> Unit = {
      sending = false
      val next = queued
      queued = null
      if (next != null) set(next.first, next.second)
    }
    if (level == 0) {
      actions.home(HomeCall(entity.id, "turn_off"), entity.name, "off", entity.state, done)
      return
    }
    val key = "${entity.id}#brightness"
    val mark = actions.pending.holdNumber(key, level.toDouble(), entity.brightness, System.currentTimeMillis())
    actions.home(HomeCall(entity.id, "turn_on", brightness = level), entity.name, "on", entity.state) { ok ->
      if (!ok && queued == null) actions.pending.drop(key, mark)
      done(ok)
    }
  }
}

/**
 * The tall brightness bar: a finger anywhere on it sets the level it points at, and the fill
 * follows in the light's own color, with the level written on it in a dark shade of that color.
 */
class LevelBar(context: Context, private val ui: Ui, private val onMove: (Int) -> Unit, private val onRelease: () -> Unit) : View(context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val text = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    textAlign = Paint.Align.CENTER
    typeface = ui.font(300)
    textSize = ui.pxf(48f)
  }
  private val rect = RectF()
  var level = 0
    private set
  var color = 0
  private val touch = StepTouch(this, ui, { level }, onMove, onRelease)

  /** The light's five quick steps, marked on the bar. */
  var steps: List<Int>
    get() = touch.steps
    set(value) {
      touch.steps = value
      invalidate()
    }

  init {
    contentDescription = "Brightness"
    isClickable = true
    ui.bind(this) { invalidate() }
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    // The percent fits the bar: 48 px where there's room, smaller on a narrow or short bar.
    text.textSize = minOf(ui.pxf(48f), w * 0.34f, h * 0.22f)
  }

  fun set(level: Int, color: Int) {
    if (level == this.level && color == this.color) return
    this.level = level
    this.color = color
    invalidate()
  }

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(event: MotionEvent): Boolean = touch.touch(event, height - event.y, height.toFloat())

  override fun onDraw(canvas: Canvas) {
    val t = ui.tokens
    val radius = ui.pxf(32f)
    rect.set(0f, 0f, width.toFloat(), height.toFloat())
    paint.style = Paint.Style.FILL
    paint.color = t["panel-dark"]
    canvas.drawRoundRect(rect, radius, radius, paint)
    canvas.save()
    canvas.clipRect(0f, height * (1 - level / 100f), width.toFloat(), height.toFloat())
    paint.color = color
    canvas.drawRoundRect(rect, radius, radius, paint)
    canvas.restore()
    // No mark through the percent near the bar's foot.
    val baseline = height - ui.pxf(24f)
    drawStepMarks(canvas, paint, steps, level, false, 0f, 0f, width.toFloat(), height.toFloat(), t["border-strong"], Tokens.scaled(color, 0.4), ui, (baseline - text.textSize - ui.pxf(6f))..(baseline + ui.pxf(6f)))
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = ui.pxf(1f)
    paint.color = t["border-subtle"]
    rect.inset(ui.pxf(0.5f), ui.pxf(0.5f))
    canvas.drawRoundRect(rect, radius, radius, paint)
    // The label reads in the text color over the empty bar and dark over the fill, wherever the line crosses it.
    val fill = height * (1 - level / 100f)
    val label = "$level%"
    for ((top, bottom, tone) in listOf(Triple(0f, fill, t["text"]), Triple(fill, height.toFloat(), Tokens.scaled(color, 0.25)))) {
      canvas.save()
      canvas.clipRect(0f, top, width.toFloat(), bottom)
      text.color = tone
      canvas.drawText(label, width / 2f, height - ui.pxf(24f), text)
      canvas.restore()
    }
  }
}

internal fun Ui.section(title: String): LinearLayout = column(12f).apply {
  addView(text(18f, "muted", 600).apply { text = title })
}

/** One light: on and off, brightness on a tall bar and its card's five steps, its whites, and its room's other lights. */
class LightDetail(private val ui: Ui, private val store: Store, private val actions: Actions, onBack: () -> Unit) : TabView {
  override val view: LinearLayout = ui.column()
  private val header = DetailHeader(ui, onBack)
  private val power = SwitchView(ui.context, ui)
  private val powerLabel = ui.text(18f, "text", 500)
  private var dragging: Int? = null
  // A drag moves only the bar and the steps; the rest waits for Home Assistant's answer.
  private val bar = LevelBar(ui.context, ui, { level ->
    dragging = level
    throttle.push(level)
    entity()?.let { renderLevel(it, System.currentTimeMillis()) }
  }, {
    throttle.flush()
    dragging = null
    entity()?.let { renderLevel(it, System.currentTimeMillis()) }
  })
  private var whitesShown: Any? = null
  private var neighboursShown: Any? = null
  private val throttle = Throttle<Int> { brightness(it) }
  private val whites = ui.section("Color")
  private val whiteRow = ui.row(28f)
  private val presets = ui.section("Brightness")
  private val stepButtons = StepButtons(ui) { brightness(it) }
  private var steps = LightSteps.DEFAULT
  private val neighbours = ui.section("Also in this room")
  private val neighbourList = ui.column(12f)
  private var id: String? = null

  init {
    header.end.addView(powerLabel)
    header.end.addView(power)
    power.setOnClickListener { entity()?.let { toggle(it) } }
    view.addView(header.view, ui.linear(ui.match(), ui.px(104)))
    val body = ui.row(48f, center = false)
    body.pad(ui, 32f, 0f, 32f, 32f)
    body.addView(bar, ui.linear(ui.px(208), ui.match()))
    val side = ui.column(36f)
    side.pad(ui, 0f, 8f, 0f, 0f)
    whites.addView(whiteRow)
    presets.addView(stepButtons.view, ui.linear(ui.px(520), ui.wrap()))
    neighbours.addView(neighbourList)
    side.addView(whites)
    side.addView(presets)
    side.addView(neighbours)
    body.addView(ScrollView(ui.context).apply {
      isVerticalScrollBarEnabled = false
      addView(side)
    }, ui.linear(0, ui.match(), 1f))
    view.addView(body, ui.linear(ui.match(), 0, 1f))
  }

  /** Shows a light, with the steps of the card it was opened from. */
  fun open(id: String, steps: List<Int>?) {
    if (this.id != id) dragging = null
    this.id = id
    this.steps = steps ?: LightSteps.DEFAULT
    bar.steps = this.steps
    whitesShown = null
    neighboursShown = null
  }

  private fun entity(): Entity? = store.home?.entities?.firstOrNull { it.id == id }

  private fun toggle(entity: Entity) {
    val on = Entities.isOn(actions.pending.state(entity.id, entity.state, System.currentTimeMillis()))
    actions.home(HomeCall(entity.id, if (on) "turn_off" else "turn_on"), entity.name, if (on) "off" else "on", entity.state)
  }

  private val levels = LightLevel(actions)

  private fun brightness(value: Int) {
    entity()?.let { levels.set(it, value) }
  }

  override fun render(now: Long) {
    val entity = entity()
    val area = store.home?.areas?.firstOrNull { it.id == entity?.area }
    header.title.say(entity?.name ?: "Light")
    header.subtitle.say(if (entity == null) "No longer pinned" else area?.name)
    header.end.shown(entity != null)
    for (part in listOf(bar, whites, presets, neighbours)) part.shown(entity != null)
    if (entity == null) return
    val on = renderLevel(entity, now)
    powerLabel.say(if (on) "On" else "Off")
    power.set(on)
    power.contentDescription = "${entity.name} power"
    val color = Entities.bulbColor(entity)
    // The whites and the room's lights are rebuilt only when what they show changed.
    val whitesKey = listOf(entity.id, color, entity.minColorTemp, entity.maxColorTemp, ui.tokens)
    if (whitesKey != whitesShown) {
      whitesShown = whitesKey
      renderWhites(entity, color)
    }
    val others = neighboursOf(entity)
    val neighboursKey = listOf(area?.name, others, others.map { actions.pending.state(it.id, it.state, now) }, ui.tokens)
    if (neighboursKey != neighboursShown) {
      neighboursShown = neighboursKey
      renderNeighbours(others, area?.name, now)
    }
  }

  /** The bar and the steps, which a drag moves; answers whether the light shows as on. */
  private fun renderLevel(entity: Entity, now: Long): Boolean {
    val on = Entities.isOn(actions.pending.state(entity.id, entity.state, now))
    val held = actions.pending.number("${entity.id}#brightness", entity.brightness, now, untilMatch = true)
    val level = dragging ?: if (on) (held ?: 100.0).roundToInt() else 0
    bar.set(level, Entities.bulbColor(entity))
    stepButtons.set(steps, if (on) level else null)
    return on
  }

  private fun neighboursOf(entity: Entity) = store.home?.entities?.filter {
    it.kind == entity.kind && it.id != entity.id && it.area != null && it.area == entity.area
  } ?: emptyList()

  private fun renderWhites(entity: Entity, color: Int) {
    val list = Entities.whitesFor(entity)
    whites.shown(list.isNotEmpty())
    whiteRow.removeAllViews()
    for (white in list) {
      val chosen = white.color == color
      val item = ui.column(10f).apply {
        gravity = Gravity.CENTER_HORIZONTAL
        isClickable = true
        isSelected = chosen
        contentDescription = white.label
        setOnClickListener {
          actions.home(HomeCall(entity.id, "turn_on", colorTemp = white.kelvin), entity.name, "on", entity.state)
        }
      }
      val swatch = View(ui.context)
      ui.bind(swatch) { t ->
        swatch.background = if (chosen) {
          android.graphics.drawable.LayerDrawable(arrayOf(ui.shape(t["text"], 40f), ui.shape(t["bg"], 37f), ui.shape(white.color, 36f))).apply {
            setLayerInset(1, ui.px(3), ui.px(3), ui.px(3), ui.px(3))
            setLayerInset(2, ui.px(7), ui.px(7), ui.px(7), ui.px(7))
          }
        } else ui.shape(white.color, 36f).let { shape ->
          android.graphics.drawable.InsetDrawable(shape, ui.px(7))
        }
      }
      item.addView(swatch, ui.linear(ui.px(86), ui.px(86)))
      item.addView(ui.text(16f, if (chosen) "text" else "muted", 500).apply { text = white.label })
      whiteRow.addView(item)
    }
  }

  private fun renderNeighbours(list: List<Entity>, room: String?, now: Long) {
    neighbours.shown(list.isNotEmpty())
    (neighbours.getChildAt(0) as TextView).say("Also in ${room ?: "this room"}")
    neighbourList.removeAllViews()
    for (other in list) neighbourList.addView(neighbour(other, now), ui.linear(ui.px(640), ui.px(64)))
  }

  private fun neighbour(entity: Entity, now: Long): View {
    val t = ui.tokens
    val shown = actions.pending.state(entity.id, entity.state, now)
    val on = Entities.isOn(shown)
    val row = ui.row(16f)
    row.pad(ui, 16f, 0f)
    row.background = ui.shape(t["panel"], 12f)
    val icon = IconView(ui.context, "bulb", ui.pxf(22f))
    val bulb = if (on) Entities.bulbColor(entity) else null
    icon.color = bulb ?: t["dim"]
    val box = ui.row().apply { gravity = Gravity.CENTER; addView(icon) }
    box.background = ui.shape(bulb?.let { Tokens.withAlpha(it, 0.14) } ?: t["panel-light"], 12f)
    row.addView(box, ui.linear(ui.px(40), ui.px(40)))
    row.addView(ui.text(18f, "text", 500).apply { text = entity.name })
    row.addView(ui.text(15f, "muted").apply { text = Entities.stateText(entity, shown) }, ui.linear(0, ui.wrap(), 1f))
    val switch = SwitchView(ui.context, ui)
    switch.set(on, animate = false)
    switch.contentDescription = entity.name
    switch.setOnClickListener {
      actions.home(HomeCall(entity.id, if (on) "turn_off" else "turn_on"), entity.name, if (on) "off" else "on", entity.state)
    }
    row.addView(switch)
    return row
  }
}

/** The thermostat: its target, modes, fan, presets and readings. */
class ClimateDetail(private val ui: Ui, private val store: Store, private val actions: Actions, onBack: () -> Unit) : TabView {
  override val view: LinearLayout = ui.column()
  private val header = DetailHeader(ui, onBack)
  private val main = ui.column(12f).apply { gravity = Gravity.CENTER }
  private val status = ui.row(10f)
  private val statusIcon = ui.icon("flame", 24f, "muted")
  private val statusText = ui.text(20f, "muted", 500)
  private val lower = ui.round("minus", "Lower target", size = 104f, iconSize = 36f)
  private val target = ui.text(184f, "text", 300).apply { gravity = Gravity.CENTER }
  private val raise = ui.round("plus", "Raise target", size = 104f, iconSize = 36f)
  private val now = ui.text(22f, "muted")
  private val side = ui.column(28f)
  private val modes = ChoiceSection(ui, "Mode") { call("set_hvac_mode", it) }
  private val fans = ChoiceSection(ui, "Fan") { call("set_fan_mode", it) }
  private val presets = ChoiceSection(ui, "Preset") { call("set_preset_mode", it) }
  private val stats = ui.row(12f)
  private var id: String? = null
  private val climate = ClimateTarget(actions) { render(System.currentTimeMillis()) }

  init {
    view.addView(header.view, ui.linear(ui.match(), ui.px(104)))
    val body = ui.row(48f, center = false)
    body.pad(ui, 32f, 0f, 32f, 32f)
    status.addView(statusIcon)
    status.addView(statusText)
    main.addView(status, ui.linear(ui.wrap(), ui.wrap()))
    val steps = ui.row(48f)
    steps.addView(lower)
    target.letterSpacing = -6f / 184f
    target.contentDescription = "Target"
    steps.addView(target, ui.linear(ui.px(300), ui.wrap()))
    steps.addView(raise)
    main.addView(steps, ui.linear(ui.wrap(), ui.wrap()))
    main.addView(now, ui.linear(ui.wrap(), ui.wrap()))
    body.addView(main, ui.linear(0, ui.match(), 1f))
    ui.surface(side, "panel", 16f, "border-subtle")
    side.pad(ui, 28f)
    side.addView(modes.view)
    side.addView(fans.view)
    side.addView(presets.view)
    side.addView(View(ui.context), ui.linear(1, 0, 1f))
    side.addView(stats, ui.linear(ui.match(), ui.wrap()))
    body.addView(side, ui.linear(ui.px(440), ui.match()))
    view.addView(body, ui.linear(ui.match(), 0, 1f))
    lower.setOnClickListener { entity()?.let { climate.nudge(it, -1) } }
    raise.setOnClickListener { entity()?.let { climate.nudge(it, 1) } }
  }

  fun open(id: String) {
    this.id = id
  }

  private fun entity(): Entity? = store.home?.entities?.firstOrNull { it.id == id }

  private fun call(service: String, mode: String) {
    val entity = entity() ?: return
    actions.home(HomeCall(entity.id, service, mode = mode), entity.name)
  }

  override fun render(now: Long) {
    val entity = entity()
    val area = store.home?.areas?.firstOrNull { it.id == entity?.area }
    header.title.say(entity?.name ?: "Thermostat")
    header.subtitle.say(if (entity == null) "No longer pinned" else area?.name)
    main.shown(entity != null)
    side.shown(entity != null)
    if (entity == null) return
    val t = ui.tokens
    val off = entity.state == "off"
    val status = Entities.climateStatus(entity)
    statusText.say(status.text)
    statusText.setTextColor(t[status.color])
    statusIcon.name = status.icon
    statusIcon.color = t[status.color]
    val shown = climate.shown(entity, now)
    target.say(if (off || shown == null) "Off" else Formats.halfDegrees(shown))
    target.setTextColor(t[if (off || shown == null) "dim" else "text"])
    for (button in listOf(lower, raise)) {
      button.isEnabled = !off && shown != null
      button.alpha = if (button.isEnabled) 1f else 0.5f
    }
    val reading = Entities.climateReading(entity)
    this.now.say(reading)
    this.now.shown(reading != null)
    modes.render(entity.hvacModes, entity.state)
    fans.render(entity.fanModes, entity.fanMode)
    presets.render(entity.presets, entity.preset)
    renderStats(entity)
  }

  private fun renderStats(entity: Entity) {
    stats.removeAllViews()
    val outside = store.today?.weather
    val values = listOf(
      "Inside" to entity.current?.let(Formats::degrees),
      "Humidity" to entity.humidity?.let { "${it.roundToInt()}%" },
      "Outside" to outside?.let { Formats.degrees(it.temperature) },
    )
    for ((label, value) in values) {
      if (value == null) continue
      val stat = ui.column(2f)
      ui.surface(stat, "panel-dark", 12f)
      stat.pad(ui, 16f, 14f)
      stat.addView(ui.text(15f, "muted").apply { this.text = label })
      stat.addView(ui.text(26f).apply { this.text = value })
      stat.contentDescription = "$label $value"
      stats.addView(stat, ui.linear(0, ui.wrap(), 1f))
    }
  }
}

/**
 * A set of choices, like a thermostat's modes or a vacuum's suction: the segmented control when
 * every option fits at full width in a side panel `panelWidth` px wide, else a wrapping grid of
 * chips, two or three to a row, marked as the segmented control marks its choice. Never cut short.
 */
class ChoiceSection(
  private val ui: Ui,
  title: String,
  private val panelWidth: Float = 440f,
  private val label: (String) -> String = Entities::modeLabel,
  private val onPick: (String) -> Unit,
) {
  val view: LinearLayout = ui.section(title)
  private var options: List<String> = emptyList()
  private var segments: Segments? = null
  private var chips: ChoiceChips? = null

  fun render(list: List<String>?, current: String?) {
    val next = list ?: emptyList()
    view.shown(next.size > 1)
    if (next != options) {
      options = next
      segments?.let { view.removeView(it.view) }
      chips?.let { view.removeView(it.view) }
      segments = null
      chips = null
      val labels = next.map { it to label(it) }
      // The side panel, less its 28 px padding and the control's own 4 px.
      val width = ui.px(panelWidth) - ui.px(28) * 2
      if (Choices.segmentsFit(labels.map { it.second }, width.toFloat(), ui)) {
        segments = Segments(ui, labels, true, onPick = onPick).also { view.addView(it.view, ui.linear(ui.match(), ui.wrap())) }
      } else {
        chips = ChoiceChips(ui, labels, Choices.chipColumns(labels.map { it.second }, width.toFloat(), ui), onPick)
          .also { view.addView(it.view, ui.linear(ui.match(), ui.wrap())) }
      }
    }
    segments?.choose(current)
    chips?.choose(current)
  }
}

/** How choices fit: measured with the font they're drawn in. */
object Choices {
  private const val SEGMENT_PADDING = 22f
  private const val CHIP_PADDING = 16f
  private const val GAP = 8f

  private fun widest(labels: List<String>, ui: Ui): Float {
    val paint = android.graphics.Paint().apply {
      typeface = ui.font(500)
      textSize = ui.pxf(ui.textSize(17f) / ui.scale)
    }
    return labels.maxOfOrNull { paint.measureText(it) } ?: 0f
  }

  /** Whether every label fits its share of the segmented control, with its padding, uncut. */
  fun segmentsFit(labels: List<String>, width: Float, ui: Ui): Boolean {
    if (labels.isEmpty()) return true
    val share = (width - ui.pxf(8f) - ui.pxf(2f) * (labels.size - 1)) / labels.size
    return widest(labels, ui) + ui.pxf(SEGMENT_PADDING) * 2 <= share
  }

  /** Three chips to a row when the widest label fits a third, else two. */
  fun chipColumns(labels: List<String>, width: Float, ui: Ui): Int {
    val third = (width - ui.pxf(GAP) * 2) / 3
    return if (widest(labels, ui) + ui.pxf(CHIP_PADDING) * 2 <= third) 3 else 2
  }
}

/** Choices as a wrapping grid of chips, `columns` to a row; a long name wraps, never ends in "…". */
class ChoiceChips(private val ui: Ui, labels: List<Pair<String, String>>, columns: Int, onPick: (String) -> Unit) {
  val view: LinearLayout = ui.column(8f)
  private val items = LinkedHashMap<String, TextView>()
  private var chosen: String? = null

  init {
    for (row in labels.chunked(columns)) {
      val line = ui.row(8f, center = false)
      for ((id, label) in row) {
        val chip = ui.text(17f, "muted", 500, lines = 0).apply {
          text = label
          gravity = Gravity.CENTER
          minHeight = ui.touch(48f)
          pad(ui, 16f, 8f)
          isClickable = true
          contentDescription = label
          setOnClickListener { onPick(id) }
        }
        items[id] = chip
        line.addView(chip, ui.linear(0, ui.wrap(), 1f))
      }
      // A short last row keeps its chips the same width as the rows above.
      repeat(columns - row.size) { line.addView(View(ui.context), ui.linear(0, 1, 1f)) }
      view.addView(line, ui.linear(ui.match(), ui.wrap()))
    }
    ui.bind(view) { paint(it) }
  }

  fun choose(id: String?) {
    if (chosen == id) return
    chosen = id
    paint(ui.tokens)
  }

  private fun paint(t: Tokens) {
    for ((id, chip) in items) {
      val on = id == chosen
      chip.isSelected = on
      chip.setTextColor(t[if (on) "accent" else "muted"])
      chip.background = ui.shape(t[if (on) "panel-light" else "panel-dark"], 8f, t[if (on) "accent-border" else "border-subtle"])
    }
  }
}
