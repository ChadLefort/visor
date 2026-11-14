package com.visor.frame.ui

import android.annotation.SuppressLint
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import com.visor.frame.Actions
import com.visor.frame.data.Entity
import com.visor.frame.data.HomeCall
import com.visor.frame.data.Store
import com.visor.frame.logic.Devices
import com.visor.frame.logic.Entities
import kotlin.math.roundToInt

/**
 * The window is a cover's slider: the blind comes down from the top to where the cover is, and a
 * finger drags its foot, sent once on release since a motor can't follow every step.
 */
class CoverWindow(private val ui: Ui, private val onMove: (Int) -> Unit) : View(ui.context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val text = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    textAlign = Paint.Align.CENTER
    typeface = ui.font(300)
    textSize = ui.pxf(32f)
  }
  private val rect = RectF()
  private val clip = Path()
  private var position = 0
  private var dragging: Int? = null

  init {
    isClickable = true
    ui.bind(this) { invalidate() }
  }

  /** The position Home Assistant reports, or the owner just set. */
  fun set(value: Int) {
    if (value == position) return
    position = value
    invalidate()
  }

  private fun shown() = dragging ?: position

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(event: MotionEvent): Boolean {
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN, MotionEvent.ACTION_MOVE -> {
        parent?.requestDisallowInterceptTouchEvent(true)
        dragging = Devices.openAt(event.y / height)
      }
      MotionEvent.ACTION_UP -> {
        dragging?.let(onMove)
        dragging = null
      }
      MotionEvent.ACTION_CANCEL -> dragging = null
    }
    contentDescription = "Position ${Devices.positionText(shown())}"
    invalidate()
    return true
  }

  override fun onDraw(canvas: Canvas) {
    val t = ui.tokens
    val radius = ui.pxf(20f)
    rect.set(0f, 0f, width.toFloat(), height.toFloat())
    clip.reset()
    clip.addRoundRect(rect, radius, radius, Path.Direction.CW)
    canvas.save()
    canvas.clipPath(clip)
    paint.style = Paint.Style.FILL
    paint.color = t["panel-dark"]
    canvas.drawRect(rect, paint)
    paint.color = t["panel"]
    canvas.drawRect(0f, height - ui.pxf(120f), width.toFloat(), height.toFloat(), paint)
    // The blind down to its foot, its slats 18 px every 22.
    val foot = height * (100 - shown()) / 100f
    paint.color = t["panel-dark"]
    canvas.drawRect(0f, 0f, width.toFloat(), foot, paint)
    paint.color = t["border-strong"]
    var y = 0f
    while (y < foot) {
      canvas.drawRect(0f, y, width.toFloat(), minOf(y + ui.pxf(18f), foot), paint)
      y += ui.pxf(22f)
    }
    paint.color = t["muted"]
    canvas.drawRect(0f, foot - ui.pxf(8f), width.toFloat(), foot + ui.pxf(8f), paint)
    paint.color = t["text"]
    val handle = RectF(width / 2f - ui.pxf(32f), foot - ui.pxf(14f), width / 2f + ui.pxf(32f), foot + ui.pxf(14f))
    canvas.drawRoundRect(handle, ui.pxf(14f), ui.pxf(14f), paint)
    text.color = t["text"]
    canvas.drawText(Devices.positionText(shown()), width / 2f, height - ui.pxf(28f), text)
    canvas.restore()
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = ui.pxf(1f)
    paint.color = t["border-subtle"]
    rect.inset(ui.pxf(0.5f), ui.pxf(0.5f))
    canvas.drawRoundRect(rect, radius, radius, paint)
  }
}

/** A big square button with its label under it: a cover's up, stop and down. */
private fun Ui.bigButton(icon: String, onPress: () -> Unit): Pair<LinearLayout, TextView> {
  val label = text(15f, "muted")
  val button = column(10f).apply {
    gravity = Gravity.CENTER_HORIZONTAL
    isClickable = true
    setOnClickListener { onPress() }
  }
  val box = row().apply {
    gravity = Gravity.CENTER
    addView(icon(icon, 44f, "text"))
  }
  surface(box, "panel-light", 24f, pressed = "surface-active")
  box.isDuplicateParentStateEnabled = true
  button.addView(box, linear(px(120), px(120)))
  button.addView(label, linear(wrap(), wrap()))
  return button to label
}

/** A screen's header for one entity, its title and subtitle, or a note that it's no longer pinned. */
private fun DetailHeader.say(entity: Entity?, fallback: String, subtitle: String?) {
  title.say(entity?.name ?: fallback)
  this.subtitle.say(if (entity == null) "No longer pinned" else subtitle)
}

private fun Store.entity(id: String?) = home?.entities?.firstOrNull { it.id == id }

private fun Store.areaName(entity: Entity?) = home?.areas?.firstOrNull { it.id == entity?.area }?.name

/**
 * A cover: up, stop when it can stop partway, and down; and when it reports them, the window as its
 * slider with the position's steps, and its tilt. A cover that reports neither is just its three
 * buttons. A garage door asks before it moves, so it never moves ahead of Home Assistant.
 */
class CoverDetail(private val ui: Ui, private val store: Store, private val actions: Actions, onBack: () -> Unit) : TabView {
  override val view: LinearLayout = ui.column()
  private val header = DetailHeader(ui, onBack)
  private val window = CoverWindow(ui) { move(it) }
  private val side = ui.column(36f)
  private val buttons = ui.row(16f, center = false)
  private val up = ui.bigButton("arrowUp") { call("open_cover") }
  private val stop = ui.bigButton("stop") { call("stop_cover") }
  private val down = ui.bigButton("arrowDown") { call("close_cover") }
  private val position = ChoiceSection(ui, "Position", 804f, { "$it%" }) { move(it.toInt()) }
  private val tilt = ChoiceSection(ui, "Tilt", 804f, { id -> Devices.TILTS.firstOrNull { "${it.first}" == id }?.second ?: id }) {
    val entity = entity() ?: return@ChoiceSection
    actions.home(HomeCall(entity.id, "set_cover_tilt_position", position = it.toInt().toDouble()), entity.name)
  }
  private var id: String? = null

  init {
    view.addView(header.view, ui.linear(ui.match(), ui.px(104)))
    val body = ui.row(48f, center = false)
    body.pad(ui, 32f, 0f, 32f, 32f)
    body.addView(window, ui.linear(ui.px(420), ui.match()))
    stop.second.text = "Stop"
    for (button in listOf(up, stop, down)) buttons.addView(button.first)
    side.pad(ui, 0f, 8f, 0f, 0f)
    side.addView(buttons)
    side.addView(position.view)
    side.addView(tilt.view)
    body.addView(side, ui.linear(0, ui.match(), 1f))
    view.addView(body, ui.linear(ui.match(), 0, 1f))
  }

  fun open(id: String) {
    this.id = id
  }

  private fun entity() = store.entity(id)

  private fun key(entity: Entity) = "${entity.id}#position"

  private fun call(service: String) {
    val entity = entity() ?: return
    actions.home(HomeCall(entity.id, service), entity.name)
  }

  private fun move(value: Int) {
    val entity = entity() ?: return
    // A garage door asks first, so it shows only what Home Assistant says.
    val mark = if (entity.sensitive) null else actions.pending.holdNumber(key(entity), value.toDouble(), entity.position, System.currentTimeMillis())
    render(System.currentTimeMillis())
    actions.home(HomeCall(entity.id, "set_cover_position", position = value.toDouble()), entity.name) { ok ->
      if (!ok && mark != null) actions.pending.drop(key(entity), mark)
      render(System.currentTimeMillis())
    }
  }

  override fun render(now: Long) {
    val entity = entity()
    header.say(entity, "Cover", entity?.let { listOfNotNull(store.areaName(it), Entities.stateText(it)).joinToString(", ") })
    side.shown(entity != null)
    window.shown(entity?.position != null)
    if (entity == null) return
    val (upWord, downWord) = Devices.coverWords(entity)
    up.second.say(upWord)
    down.second.say(downWord)
    stop.first.shown(entity.canStop == true)
    val enabled = !Entities.unavailable(entity)
    for ((button, label) in listOf(up, stop, down)) {
      button.isEnabled = enabled
      button.alpha = if (enabled) 1f else 0.5f
      button.contentDescription = label.text
    }
    val at = actions.pending.number(key(entity), entity.position, now)?.roundToInt()
    at?.let { window.set(it) }
    position.render(at?.let { Devices.POSITION_STEPS.map(Int::toString) }, at?.toString())
    tilt.render(entity.tilt?.let { Devices.TILTS.map { "${it.first}" } }, entity.tilt?.let { "${Devices.tiltAt(it)}" })
  }
}

/**
 * A lock: what it is in a big ring, the one button that changes it, and its door and battery when
 * its device reports them. Unlocking always asks first, locking never does; Visor decides which,
 * so the ring only ever shows what Home Assistant says.
 */
class LockDetail(private val ui: Ui, private val store: Store, private val actions: Actions, onBack: () -> Unit) : TabView {
  override val view: LinearLayout = ui.column()
  private val header = DetailHeader(ui, onBack)
  private val main = ui.column(24f).apply { gravity = Gravity.CENTER_HORIZONTAL }
  private val ring = ui.column(8f).apply { gravity = Gravity.CENTER }
  private val ringIcon = IconView(ui.context, "lock", ui.pxf(96f), 1.6f)
  private val ringState = ui.text(30f, "text", 600)
  // The button's glyph beside its word, both centred.
  private val action = ui.row(10f).apply {
    gravity = Gravity.CENTER
    isClickable = true
  }
  private val actionIcon = ui.icon("unlock", 22f, "text")
  private val actionText = ui.text(18f, "text", 600)
  private val note = ui.text(16f, "muted")
  private val facts = ui.row(16f, center = false)
  private var id: String? = null

  init {
    view.addView(header.view, ui.linear(ui.match(), ui.px(104)))
    val body = ui.row(48f, center = false)
    body.pad(ui, 32f, 0f, 32f, 32f)
    ring.addView(ringIcon)
    ring.addView(ringState, ui.linear(ui.wrap(), ui.wrap()))
    main.pad(ui, 0f, 16f, 0f, 0f)
    main.addView(ring, ui.linear(ui.px(300), ui.px(300)))
    ui.surface(action, "panel-light", 16f, "border", "surface-active")
    action.addView(actionIcon)
    action.addView(actionText)
    main.addView(action, ui.linear(ui.px(300), ui.px(64)))
    main.addView(note, ui.linear(ui.wrap(), ui.wrap()))
    body.addView(main, ui.linear(ui.px(360), ui.match()))
    facts.pad(ui, 0f, 16f, 0f, 0f)
    body.addView(facts, ui.linear(0, ui.wrap(), 1f))
    view.addView(body, ui.linear(ui.match(), 0, 1f))
    action.setOnClickListener {
      val entity = entity() ?: return@setOnClickListener
      Entities.lockCall(entity)?.let { actions.home(it, entity.name) }
    }
  }

  fun open(id: String) {
    this.id = id
  }

  private fun entity() = store.entity(id)

  override fun render(now: Long) {
    val entity = entity()
    header.say(entity, "Lock", store.areaName(entity))
    main.shown(entity != null)
    facts.shown(entity != null)
    if (entity == null) return
    val t = ui.tokens
    val locked = entity.state == "locked"
    val off = Entities.unavailable(entity)
    val (tone, ground) = when (entity.state) {
      "locked" -> "accent" to "accent-soft"
      "jammed" -> "danger" to "danger-soft"
      "unlocked", "open" -> "warning" to "warning-soft"
      else -> "muted" to "panel"
    }
    ring.background = ui.shape(t[ground], 150f, t[if (tone == "muted") "border-strong" else tone], 6f)
    ringIcon.name = if (locked) "lock" else "unlock"
    ringIcon.color = t[tone]
    ringState.say(if (off) "Unavailable" else Entities.humanize(entity.state))
    ringState.setTextColor(t[tone])
    actionText.say(if (locked) "Unlock" else "Lock")
    actionIcon.name = if (locked) "unlock" else "lock"
    action.contentDescription = "${actionText.text} ${entity.name}"
    action.isEnabled = !off
    action.alpha = if (off) 0.5f else 1f
    note.say(if (locked) "Unlocking asks first." else "Locks right away.")
    renderFacts(entity)
  }

  private fun renderFacts(entity: Entity) {
    facts.removeAllViews()
    val values = listOf(
      "Door" to entity.doorOpen?.let { if (it) "Open" else "Closed" },
      "Battery" to entity.battery?.let { "${it.roundToInt()}%" },
    )
    for ((label, value) in values) {
      if (value == null) continue
      val fact = ui.column(10f)
      ui.surface(fact, "panel", 16f, "border-subtle")
      fact.pad(ui, 20f)
      fact.addView(ui.text(16f, "dim").apply { text = label })
      fact.addView(ui.text(22f).apply { text = value })
      fact.contentDescription = "$label $value"
      facts.addView(fact, ui.linear(0, ui.wrap(), 1f))
    }
  }
}

/**
 * A fan: on and off, and only what it reports beside that: its speeds, its swing, which way it
 * turns and its presets. A plain fan is just its switch.
 */
class FanDetail(private val ui: Ui, private val store: Store, private val actions: Actions, onBack: () -> Unit) : TabView {
  override val view: LinearLayout = ui.column()
  private val header = DetailHeader(ui, onBack)
  private val power = SwitchView(ui.context, ui)
  private val powerLabel = ui.text(18f, "text", 500)
  private val main = ui.column(24f).apply { gravity = Gravity.CENTER_HORIZONTAL }
  private val ring = ui.column().apply { gravity = Gravity.CENTER }
  private val ringIcon = IconView(ui.context, "fan", ui.pxf(150f), 1.4f)
  private val level = ui.text(34f, "text", 300)
  private val speed = ui.section("Speed")
  private var speeds: Segments? = null
  private var speedsShown: List<Int>? = null
  private val side = ui.column(36f)
  private val swing = ui.row(16f)
  private val swingSwitch = SwitchView(ui.context, ui)
  private val direction = ChoiceSection(ui, "Direction", 864f, { if (it == "reverse") "Reverse, winter" else "Forward, summer" }) {
    send(HomeCall(entityId(), "set_direction", mode = it))
  }
  private val presets = ChoiceSection(ui, "Preset", 864f) { send(HomeCall(entityId(), "set_preset_mode", mode = it)) }
  private var id: String? = null

  init {
    header.end.addView(powerLabel)
    header.end.addView(power)
    power.setOnClickListener { entity()?.let { toggle(it) } }
    view.addView(header.view, ui.linear(ui.match(), ui.px(104)))
    val body = ui.row(48f, center = false)
    body.pad(ui, 32f, 0f, 32f, 32f)
    ring.addView(ringIcon)
    ring.addView(level, ui.linear(ui.wrap(), ui.wrap()).apply { topMargin = ui.px(10) })
    main.pad(ui, 0f, 16f, 0f, 0f)
    main.addView(ring, ui.linear(ui.px(360), ui.px(360)))
    main.addView(speed, ui.linear(ui.match(), ui.wrap()))
    body.addView(main, ui.linear(ui.px(360), ui.match()))
    swing.pad(ui, 20f, 0f)
    ui.surface(swing, "panel", 16f, "border-subtle")
    swing.addView(ui.icon("repeat", 26f, "text"))
    swing.addView(ui.text(18f).apply { text = "Oscillate" }, ui.linear(0, ui.wrap(), 1f))
    swingSwitch.contentDescription = "Oscillate"
    swingSwitch.setOnClickListener { entity()?.let { oscillate(it) } }
    swing.addView(swingSwitch)
    side.pad(ui, 0f, 8f, 0f, 0f)
    side.addView(swing, ui.linear(ui.match(), ui.px(96)))
    side.addView(direction.view)
    side.addView(presets.view)
    body.addView(side, ui.linear(0, ui.match(), 1f))
    view.addView(body, ui.linear(ui.match(), 0, 1f))
  }

  fun open(id: String) {
    this.id = id
  }

  private fun entity() = store.entity(id)

  private fun entityId() = id ?: ""

  private fun send(call: HomeCall, optimistic: String? = null, answered: (Boolean) -> Unit = {}) {
    val entity = entity() ?: return
    actions.home(call, entity.name, optimistic, entity.state, answered)
  }

  private fun toggle(entity: Entity) {
    val on = Entities.isOn(actions.pending.state(entity.id, entity.state, System.currentTimeMillis()))
    send(HomeCall(entity.id, if (on) "turn_off" else "turn_on"), if (on) "off" else "on")
  }

  private fun setSpeed(percent: Int) {
    val entity = entity() ?: return
    if (percent == 0) return send(HomeCall(entity.id, "turn_off"), "off")
    val key = "${entity.id}#percentage"
    val mark = actions.pending.holdNumber(key, percent.toDouble(), entity.percentage, System.currentTimeMillis())
    send(HomeCall(entity.id, "set_percentage", percentage = percent), "on") { ok ->
      if (!ok) actions.pending.drop(key, mark)
    }
    render(System.currentTimeMillis())
  }

  private fun oscillate(entity: Entity) {
    val key = "${entity.id}#oscillating"
    val now = System.currentTimeMillis()
    val swinging = (actions.pending.number(key, entity.oscillating?.let { if (it) 1.0 else 0.0 }, now) ?: 0.0) > 0
    val mark = actions.pending.holdNumber(key, if (swinging) 0.0 else 1.0, entity.oscillating?.let { if (it) 1.0 else 0.0 }, now)
    send(HomeCall(entity.id, "oscillate", oscillating = !swinging)) { ok ->
      if (!ok) actions.pending.drop(key, mark)
      render(System.currentTimeMillis())
    }
    render(now)
  }

  override fun render(now: Long) {
    val entity = entity()
    val on = entity != null && Entities.isOn(actions.pending.state(entity.id, entity.state, now))
    val percent = entity?.let { if (on) actions.pending.number("${it.id}#percentage", it.percentage, now) else 0.0 }
    header.say(entity, "Fan", entity?.let { listOfNotNull(store.areaName(it), Devices.fanStatus(it, on, percent)).joinToString(", ") })
    header.end.shown(entity != null)
    main.shown(entity != null)
    side.shown(entity != null)
    if (entity == null) return
    val t = ui.tokens
    powerLabel.say(if (on) "On" else "Off")
    power.set(on)
    power.contentDescription = "${entity.name} power"
    ring.background = ui.shape(t[if (on) "accent-soft" else "panel"], 180f, t[if (on) "accent-border" else "border-subtle"], 2f)
    ringIcon.color = t[if (on) "accent" else "dim"]
    val list = Devices.fanSpeeds(entity)
    level.say(if (!on) "Off" else if (list.isNotEmpty() && (percent ?: 0.0) > 0) "${percent?.roundToInt()}%" else "On")
    level.setTextColor(t[if (on) "accent" else "dim"])
    renderSpeeds(entity, list, percent)
    val swinging = actions.pending.number("${entity.id}#oscillating", entity.oscillating?.let { if (it) 1.0 else 0.0 }, now)
    swing.shown(swinging != null)
    swingSwitch.set((swinging ?: 0.0) > 0)
    direction.render(entity.direction?.let { listOf("forward", "reverse") }, entity.direction)
    presets.render(entity.presets, entity.preset)
  }

  private fun renderSpeeds(entity: Entity, list: List<com.visor.frame.logic.FanSpeed>, percent: Double?) {
    speed.shown(list.isNotEmpty())
    val percents = list.map { it.percent }
    if (percents != speedsShown) {
      speedsShown = percents
      speeds?.let { speed.removeView(it.view) }
      val labels = listOf("0" to "Off") + list.map { "${it.percent}" to it.label }
      speeds = Segments(ui, labels, true) { setSpeed(it.toInt()) }.also { speed.addView(it.view, ui.linear(ui.match(), ui.wrap())) }
    }
    val at = Devices.fanSpeedAt(entity, percent)
    speeds?.choose(at?.let { "${list[it].percent}" } ?: "0")
  }
}

/**
 * A fan: the header, with its speed and the chevron to its screen when it does more than turn on
 * and off, and under it its speeds by the switch when they fit, else just the switch.
 */
class FanTile(ui: Ui, actions: Actions, private val onScreen: (Screen) -> Unit) : HeaderTile(ui, actions) {
  private var entity: Entity? = null
  override val current get() = entity
  override val hasScreen get() = entity?.let(Devices::fanHasView) == true
  private val toggle = SwitchView(ui.context, ui).apply { top = ui.dp(ControlRow.INSET).toFloat() }
  private val speeds = ui.row(2f)
  private var speedsShown: List<Int>? = null
  private val controls = ui.row().apply { gravity = Gravity.END or Gravity.CENTER_VERTICAL }
  private var width = 0

  init {
    ui.surface(speeds, "panel-dark", 12f, "border-subtle")
    controls.addView(speeds, ui.linear(0, ui.touch(48f), 1f).apply { marginEnd = ui.px(8) })
    controls.addView(toggle)
    place(controls)
    box.isClickable = true
    box.setOnClickListener { entity?.let(::flip) }
    toggle.setOnClickListener { entity?.let(::flip) }
    more.setOnClickListener { entity?.takeIf(Devices::fanHasView)?.let { onScreen(Screen(detail = Detail(DetailKind.FAN, it.id))) } }
  }

  private fun flip(entity: Entity) {
    val on = Entities.isOn(actions.pending.state(entity.id, entity.state, System.currentTimeMillis()))
    actions.home(HomeCall(entity.id, if (on) "turn_off" else "turn_on"), entity.name, if (on) "off" else "on", entity.state)
  }

  private fun setSpeed(entity: Entity, percent: Int) {
    val key = "${entity.id}#percentage"
    val mark = actions.pending.holdNumber(key, percent.toDouble(), entity.percentage, System.currentTimeMillis())
    actions.home(HomeCall(entity.id, "set_percentage", percentage = percent), entity.name, "on", entity.state) { ok ->
      if (!ok) actions.pending.drop(key, mark)
    }
    bind(entity, System.currentTimeMillis())
  }

  override fun fit(width: Int, height: Int) {
    super.fit(width, height)
    this.width = width
    entity?.let { placeSpeeds(it) }
  }

  private fun placeSpeeds(entity: Entity) {
    val inner = width - view.paddingLeft - view.paddingRight
    speeds.shown(width > 0 && Devices.speedsFit(entity, inner.toFloat(), ui.pxf(1f)))
  }

  override fun bind(entity: Entity, now: Long) {
    this.entity = entity
    val on = Entities.isOn(actions.pending.state(entity.id, entity.state, now))
    val percent = if (on) actions.pending.number("${entity.id}#percentage", entity.percentage, now) else 0.0
    icon.name = iconFor("fan")
    paint(on)
    name.say(entity.name)
    status(Devices.fanStatus(entity, on, percent))
    box.contentDescription = if (on) "Turn ${entity.name} off" else "Turn ${entity.name} on"
    more.contentDescription = "${entity.name} settings"
    toggle.set(on)
    toggle.contentDescription = entity.name
    val enabled = !Entities.unavailable(entity)
    for (part in listOf(box, toggle, speeds)) {
      part.isEnabled = enabled
      part.alpha = if (enabled) 1f else 0.5f
    }
    renderSpeeds(entity, Devices.fanSpeedAt(entity, percent))
    placeSpeeds(entity)
    if (width > 0) chevron(width)
  }

  private fun renderSpeeds(entity: Entity, at: Int?) {
    val list = Devices.fanSpeeds(entity)
    if (list.map { it.percent } != speedsShown) {
      speedsShown = list.map { it.percent }
      speeds.removeAllViews()
      for (speed in list) {
        val item = ui.text(16f, "muted", 500).apply {
          text = speed.label
          gravity = Gravity.CENTER
          isClickable = true
          contentDescription = "Speed ${speed.label}"
          setOnClickListener { this@FanTile.entity?.let { setSpeed(it, speed.percent) } }
        }
        speeds.addView(item, ui.linear(0, ui.match(), 1f))
      }
    }
    val t = ui.tokens
    for (index in 0 until speeds.childCount) {
      val item = speeds.getChildAt(index) as TextView
      val chosen = index == at
      item.isSelected = chosen
      item.setTextColor(t[if (chosen) "accent" else "muted"])
      item.background = if (chosen) ui.shape(t["panel-light"], 8f, t["accent-border"]) else null
    }
  }
}
