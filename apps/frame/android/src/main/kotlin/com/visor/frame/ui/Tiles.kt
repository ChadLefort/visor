package com.visor.frame.ui

import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import com.visor.frame.Actions
import com.visor.frame.data.Entity
import com.visor.frame.data.EntityKind
import com.visor.frame.data.HomeCall
import com.visor.frame.logic.Devices
import com.visor.frame.logic.Entities
import com.visor.frame.logic.Formats
import com.visor.frame.logic.SensorText
import com.visor.frame.theme.Tokens
import kotlin.math.roundToInt

fun Ui.round(icon: String, label: String, primary: Boolean = false, size: Float = 56f, iconSize: Float = 22f): LinearLayout =
  row().apply {
    gravity = Gravity.CENTER
    isClickable = true
    contentDescription = label
    if (primary) surface(this, "accent", size / 2, "accent", "accent-hover") else surface(this, "panel-light", size / 2, "border", "surface-active")
    addView(icon(icon, iconSize, if (primary) "on-accent" else "text"))
    layoutParams = linear(touch(size), touch(size))
  }

class ClimateTarget(private val actions: Actions, private val redraw: () -> Unit) {
  private val main = Handler(Looper.getMainLooper())
  private var send: Runnable? = null

  fun shown(entity: Entity, now: Long) = actions.pending.number(key(entity), entity.target, now)

  fun nudge(entity: Entity, direction: Int) {
    val now = System.currentTimeMillis()
    val current = shown(entity, now) ?: return
    val temperature = current + direction * Entities.climateStep(entity)
    val mark = actions.pending.holdNumber(key(entity), temperature, entity.target, now)
    redraw()
    send?.let(main::removeCallbacks)
    send = Runnable {
      actions.home(HomeCall(entity.id, "set_temperature", temperature = temperature), entity.name) { ok ->
        if (!ok) {
          actions.pending.drop(key(entity), mark)
          redraw()
        }
      }
    }.also { main.postDelayed(it, PAUSE_MS) }
  }

  companion object {
    const val PAUSE_MS = 600L

    fun key(entity: Entity) = "${entity.id}#target"
  }
}

class TileFace(private val ui: Ui, private val box: View, private val icon: IconView, private val name: TextView, private val state: TextView, private val track: View? = null) : ViewGroup(ui.context) {
  var end = 0
  var endHeight = 0
  private var stacked = true
  private val gap = ui.px(12)

  init {
    addView(box)
    addView(name)
    addView(state)
    track?.let(::addView)
  }

  private fun shownTrack() = track?.takeIf { it.visibility != GONE }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    val width = MeasureSpec.getSize(widthMeasureSpec)
    val height = MeasureSpec.getSize(heightMeasureSpec)
    val inner = width - paddingLeft - paddingRight
    val room = height - paddingTop - paddingBottom
    val side = (minOf(inner, room) * 0.3f).toInt().coerceIn(ui.px(44), ui.px(64))
    val words = words()
    stacked = maxOf(side, endHeight) + ui.px(8) + words <= room
    val box = if (stacked) side else minOf(side, room).coerceAtLeast(ui.px(32))
    this.box.measure(exactly(box), exactly(box))
    icon.size = box * 0.55f
    val textWidth = if (stacked) inner else inner - box - gap - end
    state.visibility = if (state.text.isNotEmpty() && state.widthOf(state.text) <= textWidth) VISIBLE else GONE
    for (text in listOf(name, state)) text.measure(exactly(maxOf(0, textWidth)), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED))
    shownTrack()?.measure(exactly(maxOf(0, textWidth)), exactly(ui.px(4)))
    setMeasuredDimension(width, height)
  }

  private fun words(): Int {
    var total = name.lineHeight()
    if (state.visibility != GONE) total += state.lineHeight()
    if (shownTrack() != null) total += ui.px(12)
    return total
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    val left = paddingLeft
    val words = name.measuredHeight + (if (state.visibility != GONE) state.measuredHeight else 0) + (shownTrack()?.let { ui.px(12) } ?: 0)
    val textLeft: Int
    var y: Int
    if (stacked) {
      box.layout(left, paddingTop, left + box.measuredWidth, paddingTop + box.measuredHeight)
      textLeft = left
      y = height - paddingBottom - words
    } else {
      val middle = (paddingTop + height - paddingBottom) / 2
      box.layout(left, middle - box.measuredHeight / 2, left + box.measuredWidth, middle + box.measuredHeight / 2)
      textLeft = left + box.measuredWidth + gap
      y = middle - words / 2
    }
    name.layout(textLeft, y, textLeft + name.measuredWidth, y + name.measuredHeight)
    y += name.measuredHeight
    if (state.visibility != GONE) {
      state.layout(textLeft, y, textLeft + state.measuredWidth, y + state.measuredHeight)
      y += state.measuredHeight
    }
    shownTrack()?.let { it.layout(textLeft, y + ui.px(8), textLeft + it.measuredWidth, y + ui.px(12)) }
  }

  private fun exactly(size: Int) = MeasureSpec.makeMeasureSpec(size, MeasureSpec.EXACTLY)
}

class ToggleTile(ui: Ui, actions: Actions, private val onScreen: (Screen) -> Unit, private val inBar: Boolean = false) : Tile(ui, actions) {
  override val view = FrameLayout(ui.context)
  private val icon = tileIcon("bulb")
  private val box = iconBox(icon)
  private val name = ui.text(18f, "text", 500).lines().name()
  private val state = ui.text(15f, "muted")
  private val track = BarView(ui.context, ui.pxf(4f))
  private val face = TileFace(ui, box, icon, name, state, track)
  private val more = ui.row().apply {
    gravity = Gravity.CENTER
    isClickable = true
    addView(ui.icon("forward", 20f, "dim"))
  }
  private var entity: Entity? = null

  init {
    face.pad(ui, 18f, 16f)
    view.isClickable = true
    view.addView(face, ui.frame(ui.match(), ui.match()))
    view.addView(more, ui.frame(ui.touch(48f), ui.touch(48f), Gravity.END or Gravity.TOP).apply {
      topMargin = ui.px(8)
      rightMargin = ui.px(8)
    })
    view.setOnClickListener { entity?.let(::toggle) }
    more.setOnClickListener { entity?.let { onScreen(Screen(detail = Detail(DetailKind.LIGHT, it.id))) } }
    ui.bind(view) { entity?.let { bind(it, System.currentTimeMillis()) } }
  }

  fun compactHeight(): Int = face.paddingTop + face.paddingBottom + maxOf(ui.px(44), name.lineHeight() + state.lineHeight() + ui.px(12))

  private fun toggle(entity: Entity) {
    val on = Entities.isOn(actions.pending.state(entity.id, entity.state, System.currentTimeMillis()))
    actions.home(HomeCall(entity.id, if (on) "turn_off" else "turn_on"), entity.name, if (on) "off" else "on", entity.state)
  }

  override fun bind(entity: Entity, now: Long) {
    this.entity = entity
    val t = ui.tokens
    val shown = actions.pending.state(entity.id, entity.state, now)
    val on = Entities.isOn(shown)
    val light = entity.kind == EntityKind.LIGHT
    val bulb = if (on && light) Entities.bulbColor(entity) else null
    val (fill, border) = frame(on)
    ui.ground(view, listOf(t["surface-active"], fill, border)) {
      android.graphics.drawable.StateListDrawable().apply {
        addState(intArrayOf(android.R.attr.state_pressed), ui.shape(t["surface-active"], 16f, if (inBar) null else border))
        addState(intArrayOf(), if (inBar) ui.shape(0, 16f) else ui.shape(fill, 16f, border))
      }
    }
    icon.name = iconFor(Tile.ICONS[entity.kind] ?: "bulb")
    when {
      bulb != null -> paintIcon(box, icon, bulb, Tokens.withAlpha(bulb, 0.14))
      on -> paintIcon(box, icon, t["accent"], t["accent-soft"])
      else -> paintIcon(box, icon, t["dim"], t["panel-light"])
    }
    name.say(entity.name)
    state.say(Entities.stateText(entity, shown))
    track.shown(light && !inBar)
    track.track = t["border"]
    track.fill = bulb ?: t["accent"]
    track.set(0f, if (on) ((entity.brightness ?: 100.0) / 100).toFloat() else 0f)
    track.invalidate()
    more.shown(light)
    more.contentDescription = "${entity.name} settings"
    face.end = if (light) ui.touch(48f) else 0
    face.endHeight = if (light) ui.touch(48f) else 0
    view.isEnabled = !Entities.unavailable(entity)
    view.alpha = if (view.isEnabled) 1f else 0.5f
    view.isSelected = on
    view.contentDescription = entity.name
  }
}

@android.annotation.SuppressLint("ClickableViewAccessibility")
class LightSlider(private val ui: Ui, private val onMove: (Int) -> Unit, private val onRelease: () -> Unit) : View(ui.context) {
  private val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG)
  private val rect = android.graphics.RectF()
  var level = 0
    private set
  var color = 0
  private val touch = StepTouch(this, ui, { level }, { next ->
    level = next
    invalidate()
    onMove(next)
  }, onRelease)

  var steps: List<Int>
    get() = touch.steps
    set(value) {
      touch.steps = value
      invalidate()
    }

  init {
    isClickable = true
    ui.bind(this) { invalidate() }
  }

  fun set(level: Int, color: Int) {
    if (level == this.level && color == this.color) return
    this.level = level
    this.color = color
    invalidate()
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) =
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), resolveSize(ui.touch(48f), heightMeasureSpec))

  override fun onTouchEvent(event: android.view.MotionEvent): Boolean = touch.touch(event, event.x, width.toFloat())

  val trackTop: Float get() = ui.dp(ControlRow.INSET).toFloat().coerceAtMost(height - ui.pxf(22f).coerceAtMost(height.toFloat()))

  override fun onDraw(canvas: android.graphics.Canvas) {
    val t = ui.tokens
    val thick = ui.pxf(22f).coerceAtMost(height.toFloat())
    val top = ui.dp(ControlRow.INSET).toFloat().coerceAtMost(height - thick)
    val radius = thick / 2
    rect.set(0f, top, width.toFloat(), top + thick)
    paint.color = t["panel-dark"]
    canvas.drawRoundRect(rect, radius, radius, paint)
    if (level > 0) {
      canvas.save()
      canvas.clipRect(0f, 0f, width * level / 100f, height.toFloat())
      paint.color = color
      canvas.drawRoundRect(rect, radius, radius, paint)
      canvas.restore()
    }
    drawStepMarks(canvas, paint, steps, level, true, 0f, top, width.toFloat(), top + thick, t["border-strong"], Tokens.scaled(color, 0.4), ui)
  }
}

class CardHeader(private val ui: Ui) {
  val icon = IconView(ui.context, "gauge", ui.pxf(GLYPH)).apply { color = ui.tokens["dim"] }
  val box: LinearLayout = ui.row().apply {
    gravity = Gravity.CENTER
    addView(icon)
    layoutParams = LinearLayout.LayoutParams(ui.touch(BOX), ui.touch(BOX))
  }
  val name = ui.text(18f, "text", 500).name()
  val state = ui.text(15f, "muted")
  val label: LinearLayout = ui.column()
  val more: LinearLayout = ui.row().apply {
    gravity = Gravity.END or Gravity.TOP
    isClickable = true
    addView(ui.icon("forward", 20f, "dim"))
  }
  val view: LinearLayout = ui.row(12f, center = false)

  val side get() = ui.touch(BOX)

  init {
    view.setTag(com.visor.frame.R.id.card_header, true)
    label.addView(name, ui.linear(ui.match(), ui.wrap()))
    label.addView(state, ui.linear(ui.match(), ui.wrap()))
    view.addView(box)
    view.addView(label, ui.linear(0, ui.touch(BOX), 1f))
    view.addView(more, ui.linear(ui.touch(48f), ui.touch(48f)))
    status(null)
  }

  fun status(text: CharSequence?) {
    state.say(text)
    val shown = !text.isNullOrEmpty()
    state.shown(shown)
    label.gravity = if (shown) Gravity.TOP else Gravity.CENTER_VERTICAL
    more.setPadding(0, if (shown) maxOf(0, (name.lineHeight() - ui.px(20)) / 2) else 0, 0, 0)
    more.gravity = Gravity.END or if (shown) Gravity.TOP else Gravity.CENTER_VERTICAL
  }

  fun chevron(shown: Boolean, inner: Int) {
    more.shown(shown && inner - side - ui.touch(48f) - ui.px(12) * 2 >= ui.px(96))
  }

  fun reserveRight(width: Int) {
    if (view.paddingRight != width) view.setPadding(view.paddingLeft, view.paddingTop, width, view.paddingBottom)
  }

  companion object {
    const val TOP = 14f
    const val LEFT = 18f
    const val BOX = 48f
    const val GLYPH = 24f
  }
}

/** Shared control-row inset and gap so drawn controls inside 48 dp touch rows align across adjacent cards. */
object ControlRow {
  const val GAP = 12f
  const val INSET = 4f
}

/** Pixels for `dp` at the frame's density, whatever the owner's scale. */
fun Ui.dp(dp: Float): Int = (dp * context.resources.displayMetrics.density + 0.5f).toInt()

fun Ui.squareRow(fill: Boolean = false): LinearLayout = row().apply {
  gravity = Gravity.START or Gravity.CENTER_VERTICAL
  val gap = if (fill) px(10f) else (px(10f) - dp(ControlRow.INSET * 2)).coerceAtLeast(0)
  showDividers = LinearLayout.SHOW_DIVIDER_MIDDLE
  dividerDrawable = android.graphics.drawable.GradientDrawable().apply { setSize(gap, gap) }
}

fun Ui.squareButton(icon: String, label: String, fill: Boolean = false): FrameLayout = FrameLayout(context).apply {
  isClickable = true
  contentDescription = label
  val face = row().apply {
    gravity = Gravity.CENTER
    addView(IconView(context, icon, pxf(CardHeader.GLYPH)).also { view -> bind(view) { view.color = it["text"] } })
  }
  bind(face) { t ->
    face.background = android.graphics.drawable.StateListDrawable().apply {
      addState(intArrayOf(android.R.attr.state_pressed), shape(t["surface-active"], 12f))
      addState(intArrayOf(), shape(t["panel-light"], 12f))
    }
  }
  face.isDuplicateParentStateEnabled = true
  val side = touch(CardHeader.BOX) - dp(ControlRow.INSET * 2)
  addView(face, frame(if (fill) ViewGroup.LayoutParams.MATCH_PARENT else side, side, Gravity.START or Gravity.TOP).apply { topMargin = dp(ControlRow.INSET) })
  layoutParams = if (fill) LinearLayout.LayoutParams(0, touch(48f), 1f) else LinearLayout.LayoutParams(touch(48f), touch(48f))
}

fun Ui.rowButton(label: String, primary: Boolean = false): TextView = button(label, primary).apply {
  val inset = dp(ControlRow.INSET)
  bind(this) { t ->
    val fill = shape(t[if (primary) "accent" else "panel-light"], 8f, t[if (primary) "accent" else "border"])
    val pressed = shape(t[if (primary) "accent-hover" else "surface-active"], 8f, t[if (primary) "accent" else "border"])
    // A view takes on its background's padding, and an inset drawable's is its insets with no sides,
    // so the button's own sides are put back each time the theme draws it again.
    val (left, right) = paddingLeft to paddingRight
    background = android.graphics.drawable.StateListDrawable().apply {
      addState(intArrayOf(android.R.attr.state_pressed), android.graphics.drawable.InsetDrawable(pressed, 0, inset, 0, inset))
      addState(intArrayOf(), android.graphics.drawable.InsetDrawable(fill, 0, inset, 0, inset))
    }
    setPadding(left, 0, right, 0)
  }
}

abstract class HeaderTile(ui: Ui, actions: Actions) : Tile(ui, actions) {
  override val view = ui.column()
  private val header = CardHeader(ui)
  protected val icon = header.icon
  protected val box = header.box
  protected val name = header.name
  protected val state = header.state

  protected fun status(text: CharSequence?) = header.status(text)
  protected val label = header.label
  protected val more = header.more
  protected val gap = View(ui.context)
  private var control: View? = null
  private var extra: View? = null

  protected open val hasScreen = false

  protected open val extraLeast = 0
  protected open val extraWanted = false

  protected val side get() = header.side

  init {
    view.setPadding(ui.px(CardHeader.LEFT), ui.px(CardHeader.TOP), ui.px(CardHeader.LEFT), ui.px(8))
    view.addView(header.view, ui.linear(ui.match(), ui.wrap()))
    ui.bind(view) { current?.let { bind(it, System.currentTimeMillis()) } }
  }

  protected abstract val current: Entity?

  protected fun place(control: View, extra: View? = null) {
    this.control = control
    control.setTag(com.visor.frame.R.id.card_control, true)
    view.addView(control, LinearLayout.LayoutParams(ui.match(), ui.touch(48f)).apply { topMargin = ui.px(ControlRow.GAP) - ui.dp(ControlRow.INSET) })
    extra?.let {
      this.extra = it
      view.addView(it, LinearLayout.LayoutParams(ui.match(), ui.wrap()).apply { topMargin = ui.px(8) })
    }
    view.addView(gap, ui.linear(1, 0, 1f))
  }

  override fun fit(width: Int, height: Int) {
    val inner = width - view.paddingLeft - view.paddingRight
    val touch = ui.touch(48f)
    val controlEnd = view.paddingTop + side + ui.px(ControlRow.GAP) - ui.dp(ControlRow.INSET) + touch
    val fits = controlEnd + view.paddingBottom <= height
    control?.shown(fits)
    extra?.shown(fits && extraWanted && inner >= extraLeast && controlEnd + ui.px(8) + touch + view.paddingBottom <= height)
    header.chevron(hasScreen, inner)
  }

  fun reserveRight(width: Int) = header.reserveRight(width)

  protected fun opensSheet(onScreen: (Screen) -> Unit, entity: () -> Entity?) {
    val open = View.OnClickListener { entity()?.takeIf(Entities::hasSheet)?.let { onScreen(Screen(detail = Detail(DetailKind.SHEET, it.id))) } }
    label.setOnClickListener(open)
    more.setOnClickListener(open)
  }

  protected fun chevron(width: Int) = header.chevron(hasScreen, width - view.paddingLeft - view.paddingRight)

  protected fun paint(on: Boolean, alert: Boolean = false, tint: Int? = null) {
    val t = ui.tokens
    val (fill, border) = frame(on, alert)
    ui.ground(view, fill to border) { ui.shape(fill, 16f, border) }
    when {
      tint != null -> paintIcon(box, icon, tint, Tokens.withAlpha(tint, 0.14))
      alert -> paintIcon(box, icon, t["warning"], t["warning-soft"])
      on -> paintIcon(box, icon, t["accent"], t["accent-soft"])
      else -> paintIcon(box, icon, t["dim"], t["panel-light"])
    }
  }
}

class LightSliderTile(ui: Ui, actions: Actions, private val steps: List<Int>, private val buttons: Boolean, private val onScreen: (Screen) -> Unit) : HeaderTile(ui, actions) {
  private var entity: Entity? = null
  override val current get() = entity
  override val hasScreen = true
  private var dragging: Int? = null
  private val levels = LightLevel(actions)
  private val throttle = Throttle<Int> { level -> entity?.let { levels.set(it, level) } }
  private val slider = LightSlider(ui, { level ->
    dragging = level
    throttle.push(level)
    entity?.let { bindLevel(it, System.currentTimeMillis()) }
  }, {
    throttle.flush()
    dragging = null
    entity?.let { bindLevel(it, System.currentTimeMillis()) }
  })
  private val stepButtons = StepButtons(ui) { step ->
    entity?.let {
      levels.set(it, step)
      bindLevel(it, System.currentTimeMillis())
    }
  }
  override val extraWanted get() = buttons
  override val extraLeast get() = stepButtons.least

  init {
    slider.steps = steps
    place(slider, stepButtons.view)
    box.isClickable = true
    label.isClickable = true
    box.setOnClickListener { entity?.let(::toggle) }
    val open = View.OnClickListener { entity?.let { onScreen(Screen(detail = Detail(DetailKind.LIGHT, it.id, steps))) } }
    label.setOnClickListener(open)
    more.setOnClickListener(open)
  }

  private fun toggle(entity: Entity) {
    val on = Entities.isOn(actions.pending.state(entity.id, entity.state, System.currentTimeMillis()))
    actions.home(HomeCall(entity.id, if (on) "turn_off" else "turn_on"), entity.name, if (on) "off" else "on", entity.state)
  }

  override fun bind(entity: Entity, now: Long) {
    this.entity = entity
    val on = Entities.isOn(actions.pending.state(entity.id, entity.state, now))
    icon.name = iconFor("bulb")
    paint(on, tint = if (on) Entities.bulbColor(entity) else null)
    name.say(entity.name)
    box.contentDescription = if (on) "Turn ${entity.name} off" else "Turn ${entity.name} on"
    label.contentDescription = entity.name
    more.contentDescription = "${entity.name} settings"
    slider.contentDescription = "${entity.name} brightness"
    val enabled = !Entities.unavailable(entity)
    for (part in listOf(box, slider)) {
      part.isEnabled = enabled
      part.alpha = if (enabled) 1f else 0.5f
    }
    bindLevel(entity, now)
  }

  private fun bindLevel(entity: Entity, now: Long) {
    val on = Entities.isOn(actions.pending.state(entity.id, entity.state, now))
    val held = actions.pending.number("${entity.id}#brightness", entity.brightness, now, untilMatch = true)
    val level = dragging ?: if (on) (held ?: 100.0).toInt() else 0
    slider.set(level, if (on || dragging != null) Entities.bulbColor(entity) else ui.tokens["border"])
    status(if (level > 0) "$level%" else "Off")
    stepButtons.set(steps, if (on || dragging != null) level else null)
  }
}

class SwitchTile(ui: Ui, actions: Actions, private val onScreen: (Screen) -> Unit) : HeaderTile(ui, actions) {
  private var entity: Entity? = null
  override val current get() = entity
  override val hasScreen get() = entity?.let { it.kind == EntityKind.LIGHT || Entities.hasSheet(it) } == true
  private val toggle = SwitchView(ui.context, ui).apply { top = ui.dp(ControlRow.INSET).toFloat() }
  private val controls = ui.row().apply {
    gravity = Gravity.END or Gravity.CENTER_VERTICAL
    addView(toggle)
  }

  init {
    place(controls)
    box.isClickable = true
    box.setOnClickListener { entity?.let(::flip) }
    toggle.setOnClickListener { entity?.let(::flip) }
    val open = View.OnClickListener {
      entity?.let {
        when {
          it.kind == EntityKind.LIGHT -> onScreen(Screen(detail = Detail(DetailKind.LIGHT, it.id)))
          Entities.hasSheet(it) -> onScreen(Screen(detail = Detail(DetailKind.SHEET, it.id)))
        }
      }
    }
    label.setOnClickListener(open)
    more.setOnClickListener(open)
  }

  private fun flip(entity: Entity) {
    val on = Entities.isOn(actions.pending.state(entity.id, entity.state, System.currentTimeMillis()))
    actions.home(HomeCall(entity.id, if (on) "turn_off" else "turn_on"), entity.name, if (on) "off" else "on", entity.state)
  }

  override fun bind(entity: Entity, now: Long) {
    this.entity = entity
    val shown = actions.pending.state(entity.id, entity.state, now)
    val on = Entities.isOn(shown)
    icon.name = iconFor(Tile.ICONS[entity.kind] ?: "fan")
    paint(on, tint = if (on && entity.kind == EntityKind.LIGHT) Entities.bulbColor(entity) else null)
    name.say(entity.name)
    status(Entities.stateText(entity, shown))
    label.isClickable = hasScreen
    label.contentDescription = entity.name
    more.contentDescription = "${entity.name} settings"
    box.contentDescription = if (on) "Turn ${entity.name} off" else "Turn ${entity.name} on"
    toggle.set(on)
    toggle.contentDescription = "${entity.name} power"
    val enabled = !Entities.unavailable(entity)
    for (part in listOf(box, toggle)) {
      part.isEnabled = enabled
      part.alpha = if (enabled) 1f else 0.5f
    }
  }
}

/** Keeps open/close always enabled without optimistic state because Home Assistant template covers may report guessed state and sensitive covers confirm first. */
class CoverTile(ui: Ui, actions: Actions, private val onScreen: (Screen) -> Unit) : HeaderTile(ui, actions) {
  private var entity: Entity? = null
  override val current get() = entity
  override val hasScreen get() = entity?.let { Entities.hasSheet(it) || Devices.coverHasView(it) } == true
  private val open = ui.squareButton("arrowUp", "Open", fill = true)
  private val stop = ui.squareButton("stop", "Stop", fill = true)
  private val close = ui.squareButton("arrowDown", "Close", fill = true)
  private val controls = ui.squareRow(fill = true)

  init {
    controls.addView(open)
    controls.addView(close)
    place(controls)
    open.setOnClickListener { entity?.let { actions.home(HomeCall(it.id, "open_cover"), it.name) } }
    stop.setOnClickListener { entity?.let { actions.home(HomeCall(it.id, "stop_cover"), it.name) } }
    close.setOnClickListener { entity?.let { actions.home(HomeCall(it.id, "close_cover"), it.name) } }
    val opens = View.OnClickListener {
      entity?.let {
        when {
          Entities.hasSheet(it) -> onScreen(Screen(detail = Detail(DetailKind.SHEET, it.id)))
          Devices.coverHasView(it) -> onScreen(Screen(detail = Detail(DetailKind.COVER, it.id)))
        }
      }
    }
    label.setOnClickListener(opens)
    more.setOnClickListener(opens)
  }

  private var width = 0

  override fun fit(width: Int, height: Int) {
    super.fit(width, height)
    this.width = width
    placeStop()
  }

  private fun placeStop() {
    val wanted = entity?.canStop == true && (width == 0 || ui.touch(48f) * 3 + ui.px(10f) * 2 <= width - view.paddingLeft - view.paddingRight)
    if (wanted && stop.parent == null) controls.addView(stop, 1)
    if (!wanted && stop.parent != null) controls.removeView(stop)
  }

  override fun bind(entity: Entity, now: Long) {
    this.entity = entity
    val opened = Entities.isOpen(entity)
    icon.name = iconFor(Entities.coverIcon(entity))
    paint(false, alert = opened)
    name.say(entity.name)
    status(Entities.stateText(entity))
    state.setTextColor(ui.tokens[if (opened) "warning" else "muted"])
    open.contentDescription = "Open ${entity.name}"
    stop.contentDescription = "Stop ${entity.name}"
    close.contentDescription = "Close ${entity.name}"
    view.contentDescription = entity.name
    label.isClickable = hasScreen
    more.contentDescription = "${entity.name} settings"
    placeStop()
    if (width > 0) chevron(width)
  }
}

class LockTile(ui: Ui, actions: Actions, private val onScreen: (Screen) -> Unit) : HeaderTile(ui, actions) {
  private var entity: Entity? = null
  override val current get() = entity
  override val hasScreen = true
  private val button = ui.rowButton("Lock")
  private val controls = ui.row().apply {
    gravity = Gravity.CENTER_VERTICAL
    addView(button, ui.linear(0, ui.wrap(), 1f))
  }

  init {
    place(controls)
    button.setOnClickListener { entity?.let { e -> Entities.lockCall(e)?.let { actions.home(it, e.name) } } }
    more.setOnClickListener { entity?.let { onScreen(Screen(detail = Detail(DetailKind.LOCK, it.id))) } }
  }

  override fun bind(entity: Entity, now: Long) {
    this.entity = entity
    val opened = Entities.isOpen(entity)
    icon.name = iconFor(if (opened) "unlock" else "lock")
    paint(false, alert = opened)
    name.say(entity.name)
    status(Entities.stateText(entity))
    state.setTextColor(ui.tokens[if (opened) "warning" else "muted"])
    val call = Entities.lockCall(entity)
    button.text = if (call?.service == "unlock") "Unlock" else "Lock"
    button.contentDescription = "${button.text} ${entity.name}"
    more.contentDescription = "${entity.name} settings"
    button.isEnabled = !Entities.unavailable(entity) && call != null
    button.alpha = if (button.isEnabled) 1f else 0.5f
  }
}

class ClimateTile(ui: Ui, actions: Actions, private val onScreen: (Screen) -> Unit) : Tile(ui, actions) {
  override val view = FitRow(ui.context, ui, 16f)
  private val icon = tileIcon("thermometer")
  private val box = iconBox(icon).optional()
  private val link = ui.column()
  private val name = ui.text(18f, "text", 500).lines().name()
  private val state = ui.text(15f, "muted")
  private val lower = ui.round("minus", "Lower target")
  private val target = ui.text(40f, "text", 300).apply { gravity = Gravity.CENTER }
  private val raise = ui.round("plus", "Raise target")
  private var entity: Entity? = null
  private val climate = ClimateTarget(actions) { entity?.let { bind(it, System.currentTimeMillis()) } }
  private var width = 0

  init {
    view.pad(ui, 18f, 16f)
    link.isClickable = true
    link.gravity = Gravity.CENTER_VERTICAL
    link.minimumHeight = ui.touch(56f)
    link.addView(name)
    link.addView(state)
    view.addView(box)
    view.addView(link, ui.linear(0, ui.wrap(), 1f))
    view.addView(lower)
    view.addView(target, ui.linear(ui.wrap(), ui.wrap()))
    view.addView(raise)
    link.setOnClickListener { entity?.let { onScreen(Screen(detail = Detail(DetailKind.CLIMATE, it.id))) } }
    lower.setOnClickListener { entity?.let { climate.nudge(it, -1) } }
    raise.setOnClickListener { entity?.let { climate.nudge(it, 1) } }
    ui.bind(view) { entity?.let { bind(it, System.currentTimeMillis()) } }
  }

  override fun fit(width: Int, height: Int) {
    this.width = width
    target.sizePx(((height - view.paddingTop - view.paddingBottom) * 0.42f).coerceIn(ui.textPx(28f), ui.textPx(48f)))
    entity?.let { bind(it, System.currentTimeMillis()) }
  }

  override fun bind(entity: Entity, now: Long) {
    this.entity = entity
    val t = ui.tokens
    val (fill, border) = frame(true)
    ui.ground(view, fill to border) { ui.shape(fill, 16f, border) }
    val status = Entities.climateStatus(entity)
    icon.name = iconFor(status.icon)
    paintIcon(box, icon, t[status.color], t["panel-dark"])
    name.say(entity.name)
    val shown = climate.shown(entity, now)
    target.say(shown?.let(Formats::halfDegrees) ?: "")
    val steps = ui.touch(56f) * 2 + ui.px(16) * 3 + target.widthOf(target.text).toInt()
    val room = width - view.paddingLeft - view.paddingRight - steps
    val withIcon = room - ui.px(44) - ui.px(16)
    val words = state.firstFitting(listOf(Entities.climateText(entity), Entities.climateShort(entity)), if (withIcon >= ui.px(120)) withIcon else room)
    state.say(words)
    state.shown(words != null)
    link.contentDescription = entity.name
    val enabled = shown != null && entity.state != "off"
    for (button in listOf(lower, raise)) {
      button.isEnabled = enabled
      button.alpha = if (enabled) 1f else 0.5f
    }
  }
}

class MediaTile(ui: Ui, actions: Actions, private val onScreen: (Screen) -> Unit) : HeaderTile(ui, actions) {
  private var entity: Entity? = null
  override val current get() = entity
  override val hasScreen = true
  private val play = ui.squareButton("play", "Play")
  private val previous = ui.squareButton("previous", "Previous").optional()
  private val next = ui.squareButton("next", "Next").optional()
  private val controls = FitRow(ui.context, ui, 12f, nameMin = 0f).apply { gravity = Gravity.END or Gravity.CENTER_VERTICAL }

  init {
    controls.addView(previous)
    controls.addView(play)
    controls.addView(next)
    place(controls)
    state.setTag(com.visor.frame.R.id.name_text, true)
    more.setOnClickListener { entity?.let { onScreen(Screen(detail = Detail(DetailKind.MEDIA, it.id))) } }
    previous.setOnClickListener { entity?.let { actions.home(HomeCall(it.id, "media_previous_track"), it.name) } }
    next.setOnClickListener { entity?.let { actions.home(HomeCall(it.id, "media_next_track"), it.name) } }
    play.setOnClickListener {
      entity?.let {
        val playing = actions.pending.state(it.id, it.state, System.currentTimeMillis()) == "playing"
        actions.home(HomeCall(it.id, "media_play_pause"), it.name, if (playing) "paused" else "playing", it.state)
      }
    }
  }

  override fun bind(entity: Entity, now: Long) {
    this.entity = entity
    val shown = actions.pending.state(entity.id, entity.state, now)
    val playing = shown == "playing"
    icon.name = iconFor("speaker")
    paint(playing)
    name.say(entity.name)
    status(Entities.stateText(entity, shown))
    ((play.getChildAt(0) as? ViewGroup)?.getChildAt(0) as? IconView)?.name = if (playing) "pause" else "play"
    play.contentDescription = if (playing) "Pause" else "Play"
    more.contentDescription = "${entity.name} settings"
  }
}

class SceneTile(ui: Ui, actions: Actions, onScreen: (Screen) -> Unit) : HeaderTile(ui, actions) {
  private var entity: Entity? = null
  override val current get() = entity
  override val hasScreen = true
  private val run = ui.rowButton("Run", primary = true)
  private val controls = ui.row().apply {
    gravity = Gravity.CENTER_VERTICAL
    addView(run, ui.linear(0, ui.wrap(), 1f))
  }

  init {
    place(controls)
    run.setOnClickListener { entity?.let { actions.home(HomeCall(it.id, "turn_on"), it.name) } }
    opensSheet(onScreen) { entity }
  }

  override fun bind(entity: Entity, now: Long) {
    this.entity = entity
    icon.name = iconFor("scene")
    paint(false)
    name.say(entity.name)
    status(null)
    run.contentDescription = "Run ${entity.name}"
    more.contentDescription = "${entity.name} settings"
  }
}

class SensorTile(ui: Ui, actions: Actions, onScreen: (Screen) -> Unit, private val formats: Formats) : HeaderTile(ui, actions) {
  private var entity: Entity? = null
  override val current get() = entity
  override val hasScreen get() = entity?.let(Entities::hasSheet) == true

  private var room = 0

  init {
    opensSheet(onScreen) { entity }
  }

  override fun fit(width: Int, height: Int) {
    super.fit(width, height)
    room = width - view.paddingLeft - view.paddingRight - side - ui.px(12) * 2 - ui.touch(48f)
    entity?.let { bind(it, System.currentTimeMillis()) }
  }

  override fun bind(entity: Entity, now: Long) {
    this.entity = entity
    icon.name = iconFor(Tile.ICONS[entity.kind] ?: "gauge")
    paint(false)
    name.say(entity.name)
    val lasted = if (entity.kind == EntityKind.PERSON) Entities.lastedSince(entity, entity.state, now, formats) else null
    val text = lasted?.takeIf { room > 0 && state.widthOf(it) <= room } ?: Entities.stateText(entity)
    status(text)
    label.isClickable = hasScreen
    more.contentDescription = "${entity.name} settings"
    view.contentDescription = "${entity.name}, $text"
  }
}

class AlarmTile(ui: Ui, actions: Actions, private val onScreen: (Screen) -> Unit) : HeaderTile(ui, actions) {
  private var entity: Entity? = null
  override val current get() = entity
  override val hasScreen = true
  private val first = ui.rowButton("Arm home")
  private val second = ui.rowButton("Arm away")
  private val controls = ui.row(8f).apply {
    gravity = Gravity.CENTER_VERTICAL
    addView(first, ui.linear(0, ui.wrap(), 1f))
    addView(second, ui.linear(0, ui.wrap(), 1f))
  }
  private var services = emptyList<String>()
  private var room = 0

  init {
    place(controls)
    opensSheet(onScreen) { entity }
    first.setOnClickListener { press(0) }
    second.setOnClickListener { press(1) }
  }

  private fun press(index: Int) {
    val entity = entity ?: return
    val service = services.getOrNull(index) ?: return
    if (Entities.codeFor(entity, !Entities.isArmed(entity)) != null) onScreen(Screen(detail = Detail(DetailKind.SHEET, entity.id)))
    else actions.home(HomeCall(entity.id, service), entity.name)
  }

  override fun fit(width: Int, height: Int) {
    super.fit(width, height)
    room = width - view.paddingLeft - view.paddingRight
    entity?.let { bind(it, System.currentTimeMillis()) }
  }

  override fun bind(entity: Entity, now: Long) {
    this.entity = entity
    val armed = Entities.isArmed(entity)
    val triggered = entity.state == "triggered"
    icon.name = iconFor(if (armed) "shieldCheck" else "shield")
    paint(armed && !triggered, alert = triggered)
    name.say(entity.name)
    status(Entities.stateText(entity))
    state.setTextColor(ui.tokens[if (triggered) "warning" else "muted"])
    more.contentDescription = "${entity.name} settings"
    val two = entity.armModes.take(2).map { "Arm $it" }
    val fits = room == 0 || two.sumOf { first.widthOf(it).toDouble() } + ui.px(8) <= room
    val modes = entity.armModes.take(if (fits) 2 else 1)
    services = if (armed) listOf("alarm_disarm") else modes.map { "alarm_arm_$it" }
    val labels = if (armed) listOf("Disarm") else modes.map { "Arm $it" }
    val enabled = !Entities.unavailable(entity)
    for ((index, button) in listOf(first, second).withIndex()) {
      val label = labels.getOrNull(index)
      button.shown(label != null)
      button.text = label ?: ""
      button.contentDescription = label?.let { "$it ${entity.name}" }
      button.isEnabled = enabled
      button.alpha = if (enabled) 1f else 0.5f
    }
  }
}

abstract class Tile(protected val ui: Ui, protected val actions: Actions) {
  abstract val view: View
  abstract fun bind(entity: Entity, now: Long)

  open fun fit(width: Int, height: Int) = Unit

  var iconName: String? = null

  protected fun iconFor(default: String) = iconName ?: default

  protected fun tileIcon(name: String) = IconView(ui.context, name, ui.pxf(24f)).apply { color = ui.tokens["dim"] }

  protected fun paintIcon(holder: View, icon: IconView, fg: Int, bg: Int) {
    icon.color = fg
    ui.ground(holder, bg) { ui.shape(bg, 12f) }
  }

  protected fun iconBox(icon: IconView, size: Float = 44f): LinearLayout = ui.row().apply {
    gravity = Gravity.CENTER
    addView(icon)
    layoutParams = LinearLayout.LayoutParams(ui.px(size), ui.px(size))
  }

  protected fun frame(on: Boolean, alert: Boolean = false): Pair<Int, Int> {
    val t = ui.tokens
    return Pair(if (on) t["panel-light"] else t["panel"], when {
      alert -> t["warning-border"]
      on -> t["border-strong"]
      else -> t["border-subtle"]
    })
  }

  protected fun TextView.lines() = apply { setLineSpacing(0f, 1.15f) }

  companion object {
    val ICONS = mapOf(
      EntityKind.LIGHT to "bulb",
      EntityKind.SWITCH to "fan",
      EntityKind.FAN to "fan",
      EntityKind.CLIMATE to "thermometer",
      EntityKind.LOCK to "lock",
      EntityKind.COVER to "garage",
      EntityKind.MEDIA to "speaker",
      EntityKind.SCENE to "scene",
      EntityKind.SENSOR to "gauge",
      EntityKind.BINARY_SENSOR to "door",
      EntityKind.VACUUM to "bot",
      EntityKind.ALARM to "shield",
      EntityKind.PERSON to "user",
    )
  }
}
