package com.visor.frame.ui

import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import com.visor.frame.Actions
import com.visor.frame.data.Card as LayoutCard
import com.visor.frame.data.Entity
import com.visor.frame.data.EntityKind
import com.visor.frame.data.HomeCall
import com.visor.frame.logic.CardSizes
import com.visor.frame.logic.Dial
import com.visor.frame.logic.Entities
import com.visor.frame.logic.Formats
import com.visor.frame.logic.LightSteps
import com.visor.frame.logic.SensorText
import com.visor.frame.theme.Tokens

/**
 * One pinned Home Assistant entity on the grid. It picks what to show from the entity's kind and
 * the card's size (the brief's table), and makes that again only when either changes. With area
 * chips on, a card outside the chosen area keeps its place but isn't shown.
 */
class EntityCard(private val deps: CardDeps, private val card: LayoutCard) : CardView {
  private val ui = deps.ui
  override val view: FrameLayout = ui.layer()
  private var inner: Tile? = null
  private var key: String? = null
  // Made only for an entity Home Assistant stopped sending.
  private val missing by lazy(LazyThreadSafetyMode.NONE) {
    ui.text(16f, "muted", lines = 3).name().apply {
      pad(ui, 18f, 16f)
      ui.surface(this, "panel", 16f, "border-subtle")
    }
  }
  private var width = 0
  private var height = 0

  override fun bind(now: Long) {
    val entity = deps.store.home?.entities?.firstOrNull { it.id == card.entity }
    if (entity == null) {
      if (key != MISSING) {
        key = MISSING
        inner = null
        view.removeAllViews()
        view.addView(missing, ui.frame(ui.match(), ui.match()))
      }
      missing.say("${card.entity} isn't sending anything.")
      return
    }
    val next = variant(entity)
    if (next != key) {
      key = next
      view.removeAllViews()
      inner = make(entity).also {
        it.iconName = card.icon
        view.addView(it.view, ui.frame(ui.match(), ui.match()))
        if (width > 0) it.fit(width, height)
      }
    }
    // The owner's name for the card stands in for Home Assistant's everywhere the card says it.
    inner?.bind(card.title?.let { entity.copy(name = it, shortName = null) } ?: entity, now)
  }

  override fun fit(width: Int, height: Int) {
    this.width = width
    this.height = height
    inner?.fit(width, height)
  }

  private fun variant(entity: Entity): String = when (entity.kind) {
    EntityKind.LIGHT -> "light ${CardSizes.lightBar(card.h)} ${CardSizes.lightBarBeside(card.w)} ${Entities.dimmable(entity)}"
    EntityKind.CLIMATE -> "climate ${CardSizes.climate(card.w, card.h)}"
    EntityKind.SENSOR -> "sensor ${SensorText.number(entity.state) != null} ${CardSizes.sensorGraph(card.w)}"
    EntityKind.VACUUM -> "vacuum ${card.controls}"
    EntityKind.COVER -> "cover ${entity.sensitive}"
    else -> entity.kind.wire
  }

  private val steps get() = card.steps ?: LightSteps.DEFAULT

  private fun make(entity: Entity): Tile {
    val actions = deps.actions
    return when (entity.kind) {
      EntityKind.LIGHT -> when {
        CardSizes.lightBar(card.h) -> LightBarCard(ui, actions, CardSizes.lightBarBeside(card.w), steps, deps.onScreen)
        Entities.dimmable(entity) -> LightSliderTile(ui, actions, steps, CardSizes.stepButtons(card.w, card.h), deps.onScreen)
        else -> SwitchTile(ui, actions, deps.onScreen)
      }
      EntityKind.SWITCH -> SwitchTile(ui, actions, deps.onScreen)
      EntityKind.FAN -> FanTile(ui, actions, deps.onScreen)
      EntityKind.LOCK -> LockTile(ui, actions, deps.onScreen)
      EntityKind.COVER -> CoverTile(ui, actions, deps.onScreen)
      EntityKind.CLIMATE -> when (CardSizes.climate(card.w, card.h)) {
        CardSizes.Climate.DIAL -> DialCard(ui, actions, deps)
        CardSizes.Climate.ROW -> ClimateTile(ui, actions, deps.onScreen)
        CardSizes.Climate.NUMBER -> ClimateNumberCard(ui, actions, deps.onScreen)
      }
      EntityKind.MEDIA -> MediaTile(ui, actions, deps.onScreen)
      EntityKind.SCENE -> SceneTile(ui, actions, deps.onScreen)
      EntityKind.SENSOR ->
        if (SensorText.number(entity.state) == null) SensorTile(ui, actions, deps.onScreen, deps.formats) else SensorCard(ui, actions, deps, CardSizes.sensorGraph(card.w))
      EntityKind.BINARY_SENSOR, EntityKind.PERSON -> SensorTile(ui, actions, deps.onScreen, deps.formats)
      EntityKind.ALARM -> AlarmTile(ui, actions, deps.onScreen)
      EntityKind.VACUUM -> VacuumTile(ui, actions, deps.onScreen, card.controls)
    }
  }

  private companion object {
    const val MISSING = "missing"
  }
}

/** A thermostat, small: its name, the target large with the mode's icon, and the status. Opens its screen. */
class ClimateNumberCard(ui: Ui, actions: Actions, private val onScreen: (Screen) -> Unit) : Tile(ui, actions) {
  override val view = ui.column(2f)
  private val name = ui.text(16f, "muted").name()
  private val target = ui.text(44f, "text", 300)
  private val icon = tileIcon("thermometer")
  private val state = ui.text(15f, "muted")
  private var entity: Entity? = null

  init {
    view.pad(ui, 20f, 18f)
    view.isClickable = true
    view.addView(name)
    view.addView(View(ui.context), ui.linear(1, 0, 1f))
    val row = ui.row(10f)
    row.addView(target)
    row.addView(icon)
    view.addView(row)
    view.addView(state)
    view.setOnClickListener { entity?.let { onScreen(Screen(detail = Detail(DetailKind.CLIMATE, it.id))) } }
    ui.bind(view) { entity?.let { bind(it, System.currentTimeMillis()) } }
  }

  override fun bind(entity: Entity, now: Long) {
    this.entity = entity
    val t = ui.tokens
    ui.ground(view, t["panel"] to t["border-subtle"]) { ui.shape(t["panel"], 16f, t["border-subtle"]) }
    val status = Entities.climateStatus(entity)
    name.say(entity.name)
    target.say(actions.pending.number(ClimateTarget.key(entity), entity.target, now)?.let(Formats::halfDegrees) ?: "")
    icon.name = iconFor(status.icon)
    icon.color = t[status.color]
    state.say(Entities.climateShort(entity))
    view.contentDescription = entity.name
  }

  override fun fit(width: Int, height: Int) {
    val inner = width - view.paddingLeft - view.paddingRight
    val room = height - view.paddingTop - view.paddingBottom - name.lineHeight() - ui.px(6)
    // The target as big as the card allows, 28 to 72 px, beside its 24 px icon; the status goes
    // first when the card is too short for both.
    state.shown(room - state.lineHeight() >= ui.textPx(28f) * LINE)
    val tall = (room - if (state.visibility == View.VISIBLE) state.lineHeight() else 0) / LINE
    val wide = (inner - ui.px(34)) / (target.widthOf("88.5°") / target.textSize / FILL)
    target.sizePx(minOf(tall, wide).coerceIn(ui.textPx(28f), ui.textPx(72f)))
    icon.size = ui.pxf(24f)
  }
}

/**
 * A thermostat, large: the three-quarter dial from `CardSizes.dc.html`, its thumb dragged to set
 * the target (sent at most every 250 ms, and once more on release), the status, target and
 * reading in its middle, steps in the ring's open bottom (or beside it, or under it, as they fit),
 * the modes as icon buttons, and fan, preset and humidity while they leave the dial room.
 */
class DialCard(ui: Ui, actions: Actions, private val deps: CardDeps) : Tile(ui, actions) {
  override val view = ui.column()
  /** The shared header, as Office Lights': the mode's icon (or the owner's) in a tinted box, and the name. */
  private val cardHeader = CardHeader(ui)
  private val header = cardHeader.view
  private val dial = DialView(ui.context, ui)
  private val middle = ui.column().apply { gravity = Gravity.CENTER_HORIZONTAL }
  private val status = ui.text(22f, "muted")
  private val target = ui.text(96f, "text", 300)
  private val unit = ui.text(22f, "muted")
  private val now = ui.text(18f, "muted")
  private val lower = ui.round("minus", "Lower target", size = 56f, iconSize = 26f)
  private val raise = ui.round("plus", "Raise target", size = 56f, iconSize = 26f)
  private val number = ui.row(0f, center = false)
  private val area = DialArea(ui, dial, middle, status, number, target, unit, now, lower, raise)
  private val modes = ui.row(4f)
  private val footer = ui.row()
  private var width = 0
  private var height = 0
  /** The modes' buttons' height, as the web's. */
  private val modeHeight = ui.touch(48f)
  private var entity: Entity? = null
  private val climate = ClimateTarget(actions) { entity?.let { bind(it, System.currentTimeMillis()) } }
  private var marked: Long? = null
  private val throttle = Throttle<Double> { value -> entity?.let { send(it, value) } }

  init {
    view.pad(ui, Dial.PAD_SIDE, Dial.PAD_TOP, Dial.PAD_SIDE, Dial.PAD_BOTTOM)
    view.addView(header, ui.linear(ui.match(), ui.wrap()))
    cardHeader.more.setOnClickListener { entity?.let { deps.onScreen(Screen(detail = Detail(DetailKind.CLIMATE, it.id))) } }
    target.letterSpacing = -0.02f
    number.addView(target)
    number.addView(unit, LinearLayout.LayoutParams(ui.wrap(), ui.wrap()))
    middle.addView(status, ui.linear(ui.wrap(), ui.wrap()))
    middle.addView(number, ui.linear(ui.wrap(), ui.wrap()))
    middle.addView(now, ui.linear(ui.wrap(), ui.wrap()))
    // As `cards.css`: the dial's area straight under the header, the modes 12 under it, the footer 12 under them.
    view.addView(area, LinearLayout.LayoutParams(ui.match(), 0, 1f))
    modes.pad(ui, 4f)
    view.addView(modes, LinearLayout.LayoutParams(ui.match(), ui.wrap()).apply { topMargin = ui.px(12) })
    view.addView(footer, LinearLayout.LayoutParams(ui.match(), ui.px(22)).apply { topMargin = ui.px(12) })
    lower.setOnClickListener { entity?.let { climate.nudge(it, -1) } }
    raise.setOnClickListener { entity?.let { climate.nudge(it, 1) } }
    dial.onDrag = { value ->
      entity?.let { marked = actions.pending.holdNumber(ClimateTarget.key(it), value, it.target, System.currentTimeMillis()) }
      throttle.push(value)
      entity?.let { bindNumbers(it, System.currentTimeMillis()) }
    }
    dial.onRelease = { throttle.flush() }
    ui.bind(view) { entity?.let { bind(it, System.currentTimeMillis()) } }
  }

  /** A target still on its way to Visor, and the newest one waiting for it to land. */
  private var sending = false
  private var queued: Double? = null

  /**
   * Sends one target at a time, so two can't reach Home Assistant out of order and leave it on the
   * older; a drag that moves on while one is on its way sends only where it ended up.
   */
  private fun send(entity: Entity, value: Double) {
    if (sending) {
      queued = value
      return
    }
    sending = true
    val mark = marked
    actions.home(HomeCall(entity.id, "set_temperature", temperature = value), entity.name) { ok ->
      sending = false
      if (!ok && mark != null && queued == null) {
        actions.pending.drop(ClimateTarget.key(entity), mark)
        bind(entity, System.currentTimeMillis())
      }
      queued?.let {
        queued = null
        send(entity, it)
      }
    }
  }

  override fun bind(entity: Entity, now: Long) {
    val changed = entity.hvacModes != this.entity?.hvacModes
    this.entity = entity
    val t = ui.tokens
    ui.ground(view, t["panel"] to t["border-subtle"]) { ui.shape(t["panel"], 16f, t["border-subtle"]) }
    ui.ground(modes, t["panel-dark"]) { ui.shape(t["panel-dark"], 16f) }
    cardHeader.name.say(entity.name)
    cardHeader.more.contentDescription = "${entity.name} settings"
    // The header's box and its glyph by the mode, as the web's: tinted as a sensor's box is.
    cardHeader.icon.name = iconFor(Entities.modeIcon(entity.state))
    val tone = Entities.modeTone(entity.state)
    if (tone != null) paintIcon(cardHeader.box, cardHeader.icon, t[tone], Tokens.withAlpha(t[tone], 0.14))
    else paintIcon(cardHeader.box, cardHeader.icon, t["dim"], t["panel-light"])
    bindNumbers(entity, now)
    if (changed || modes.childCount == 0) buildModes(entity)
    paintModes(entity, t)
    bindFooter(entity)
  }

  override fun fit(width: Int, height: Int) {
    this.width = width
    this.height = height
    // The chevron opens the thermostat's screen, as on the web.
    cardHeader.chevron(true, width - view.paddingLeft - view.paddingRight)
    entity?.let(::bindFooter)
  }

  /** The web's `dialPlan` for this card's size and whether it has a footer to show. */
  private fun plan(hasFooter: Boolean) = Dial.plan(width.toFloat(), height.toFloat(), ui.pxf(1f), hasFooter)

  private fun bindNumbers(entity: Entity, at: Long) {
    val t = ui.tokens
    val shown = actions.pending.number(ClimateTarget.key(entity), entity.target, at)
    val tone = t[Entities.modeColor(entity)]
    val statusInfo = Entities.climateStatus(entity)
    // As the web's dial: what it's doing in a word, in the mode's color.
    status.say(Entities.climateAction(entity))
    status.setTextColor(t[when (entity.state) { "cool" -> "blue"; "heat" -> "orange"; else -> "muted" }])
    target.say(shown?.let { Formats.halfDegrees(it).removeSuffix("°") } ?: "Off")
    unit.say(if (shown != null) entity.unit ?: "°" else "")
    now.say(entity.current?.let { "${Formats.halfDegrees(it)} now" })
    area.hasReading = entity.current != null
    val off = entity.state == "off"
    dial.set(if (off) null else shown, Dial.range(entity.unit), Entities.climateStep(entity), tone, entity.state == "cool" || entity.hvacAction == "cooling")
    for (button in listOf(lower, raise)) {
      button.isEnabled = !off && shown != null
      button.alpha = if (button.isEnabled) 1f else 0.5f
    }
  }

  private fun buildModes(entity: Entity) {
    modes.removeAllViews()
    for (mode in entity.hvacModes ?: emptyList()) {
      val button = ui.row().apply {
        gravity = Gravity.CENTER
        isClickable = true
        contentDescription = Entities.humanize(mode)
        setTag(com.visor.frame.R.id.grid_card, mode)
        addView(IconView(ui.context, Entities.modeIcon(mode), ui.pxf(26f)))
        setOnClickListener { this@DialCard.entity?.let { actions.home(HomeCall(it.id, "set_hvac_mode", mode = mode), it.name) } }
      }
      modes.addView(button, ui.linear(0, modeHeight, 1f))
    }
  }

  /** The chosen mode is filled with its color, the others plain; as `CardSizes.dc.html` marks it. */
  private fun paintModes(entity: Entity, t: Tokens) {
    for (i in 0 until modes.childCount) {
      val button = modes.getChildAt(i) as LinearLayout
      val mode = button.getTag(com.visor.frame.R.id.grid_card) as? String
      val on = mode == entity.state
      button.isSelected = on
      button.background = if (on) ui.shape(t[Entities.modeColor(entity)], 12f) else null
      (button.getChildAt(0) as? IconView)?.color = if (on) t["bg"] else t["muted"]
    }
  }

  private fun bindFooter(entity: Entity) {
    footer.removeAllViews()
    val parts = listOfNotNull(
      entity.fanMode?.let { "Fan ${Entities.humanize(it).lowercase()}" },
      entity.preset?.let(Entities::humanize),
      entity.humidity?.let { "${it.toInt()}% humidity" },
    )
    // The dial's size and the footer as the web plans them; the footer's parts spread across it.
    val plan = plan(parts.isNotEmpty())
    footer.shown(plan.footer)
    parts.forEachIndexed { index, text ->
      val label = ui.text(15f, "muted").apply { this.text = text }
      label.gravity = when (index) {
        0 -> Gravity.START
        parts.size - 1 -> Gravity.END
        else -> Gravity.CENTER
      }
      footer.addView(label, ui.linear(0, ui.wrap(), 1f))
    }
  }
}

/**
 * A numeric sensor, as Home Assistant's sensor card: the shared header (its icon in the light's
 * rounded box, tinted in the sensor's color, its name level with the box's top) with its value as
 * the status under the name, the size of every card's status; today's
 * range under the box from 3 cells high; and from 5 cells wide its day's graph over the card's
 * right part, bleeding to the card's right and bottom edges inside its rounded corners, never
 * under the words.
 */
class SensorCard(ui: Ui, actions: Actions, private val deps: CardDeps, private val graph: Boolean) : Tile(ui, actions) {
  private var entity: Entity? = null
  override val view = FrameLayout(ui.context).apply { clipToOutline = true }
  private val range = ui.text(13f, "dim")
  private val plot = GraphView(ui.context, ui)
  private var height = 0
  /** The words' column's width, right of the icon box: the name, value and range keep to it. */
  private var wordsWidth = 0
  private val face = object : HeaderTile(ui, actions) {
    override val current get() = entity

    init {
      // Today's range in the control's row, under the box.
      place(range)
    }

    override fun bind(entity: Entity, now: Long) = this@SensorCard.bind(entity, now)

    fun header(name: String, iconName: String, tint: Int, value: String) {
      icon.name = iconName
      paint(false, tint = tint)
      this.name.say(name)
      status(value)
    }

    /** How wide the name and the value are on one line. */
    fun wordsWidth() = maxOf(name.widthOf(name.text), state.widthOf(state.text))

    val boxSide get() = side
  }

  // Its arrow at the card's top right, over the graph rather than in the words' narrow column.
  private val more = ui.row().apply {
    gravity = Gravity.CENTER_HORIZONTAL or Gravity.TOP
    isClickable = true
    setPadding(0, ui.px(15), 0, 0)
    addView(ui.icon("forward", 20f, "dim"))
    setOnClickListener { entity?.let { deps.onScreen(Screen(detail = Detail(DetailKind.SENSOR, it.id))) } }
  }

  init {
    view.addView(face.view, ui.frame(ui.match(), ui.match()))
    if (graph) view.addView(plot, ui.frame(0, 0, Gravity.END or Gravity.BOTTOM))
    view.addView(more, ui.frame(ui.touch(48f), ui.touch(48f), Gravity.END or Gravity.TOP).apply { rightMargin = ui.px(10) })
  }

  private var width = 0

  /**
   * The header as every small card's. The words take about 38% of a card with a graph, wider for
   * the name or the value up to half of it; the graph the rest, from near the top to the bottom.
   */
  override fun fit(width: Int, height: Int) {
    this.width = width
    this.height = height
    face.fit(width, height)
    val left = face.view.paddingLeft
    val side = face.boxSide
    val gap = ui.px(12)
    val needed = left + side + gap + maxOf(ui.px(72), face.wordsWidth().toInt() + ui.px(4))
    val textEnd = if (graph) needed.coerceIn((width * 0.38f).toInt(), width / 2) else width - face.view.paddingRight
    // Without a graph, the arrow takes the right of the header when the words still fit beside it.
    val arrow = ui.touch(48f) + ui.px(10) - face.view.paddingRight
    val arrowShown = graph || needed + arrow <= width - face.view.paddingRight
    more.shown(arrowShown)
    wordsWidth = maxOf(0, textEnd - left - if (graph || !arrowShown) 0 else arrow)
    // The words keep to their column, clear of the graph and the arrow.
    face.reserveRight(if (graph) width - textEnd - face.view.paddingRight else if (arrowShown) arrow else 0)
    showRange()
    if (graph) {
      plot.layoutParams = (plot.layoutParams as FrameLayout.LayoutParams).apply {
        this.width = width - textEnd
        this.height = height - ui.px(10)
      }
    }
  }

  /** Today's range, from 3 cells high, when it fits the words' column whole. */
  private fun showRange() {
    range.shown(height >= ui.px(200) && range.text.isNotEmpty() && range.widthOf(range.text) <= wordsWidth)
  }

  override fun bind(entity: Entity, now: Long) {
    this.entity = entity
    val reading = SensorText.number(entity.state) ?: return
    val series = deps.store.history[entity.id]
    val unit = entity.unit ?: series?.unit
    val color = SensorText.color(unit)
    val text = SensorText.value(reading, unit)
    face.iconName = iconName
    face.header(
      entity.shortName ?: entity.name,
      iconName ?: when {
        unit != null && unit.startsWith("°") -> "thermometer"
        unit == "%" -> "droplets"
        else -> "gauge"
      },
      ui.tokens[color],
      text,
    )
    // The card's ground is the frame's, so the graph inside it is clipped by its rounded corners. The
    // frame makes one only when its colors change, and keeps none once it's moved.
    face.view.background?.let {
      view.background = it
      face.view.background = null
    }
    range.say(series?.let { SensorText.range(it.copy(unit = unit), now, deps.formats) })
    // The words' column follows the name and value it now has.
    if (width > 0) fit(width, height) else showRange()
    plot.color = color
    plot.set(series)
    view.contentDescription = "${entity.name}, $text"
    more.contentDescription = "${entity.name} settings"
  }
}

/** A light from 4 cells high: its tile beside the tall brightness bar, which a finger sets. */
class LightBarCard(ui: Ui, actions: Actions, private val beside: Boolean, private val steps: List<Int>, onScreen: (Screen) -> Unit) : Tile(ui, actions) {
  override val view = ui.column(12f)
  private val content = if (beside) ui.row(16f, center = false) else ui.column(16f)
  // The light's screen opens with this card's steps.
  private val tile = ToggleTile(ui, actions, { screen -> onScreen(screen.copy(detail = screen.detail?.copy(steps = steps))) }, inBar = true)
  private var dragging: Int? = null
  private var entity: Entity? = null
  private val throttle = Throttle<Int> { level -> entity?.let { brightness(it, level) } }
  private val bar = LevelBar(ui.context, ui, { level ->
    dragging = level
    throttle.push(level)
    entity?.let { bindBar(it, System.currentTimeMillis()) }
  }, {
    throttle.flush()
    dragging = null
    entity?.let { bindBar(it, System.currentTimeMillis()) }
  })

  private val stepButtons = StepButtons(ui) { step ->
    entity?.let {
      levels.set(it, step)
      bindBar(it, System.currentTimeMillis())
    }
  }

  init {
    // One panel holds the light, its bar and its steps.
    view.pad(ui, 8f)
    bar.steps = steps
    if (beside) {
      content.addView(tile.view, ui.linear(0, ui.match(), 1f))
      content.addView(bar, ui.linear(ui.px(120), ui.match()))
    } else {
      // The light's name and state over the bar, which takes what's left.
      content.addView(tile.view, ui.linear(ui.match(), tile.compactHeight()))
      content.addView(bar, ui.linear(ui.match(), 0, 1f))
    }
    view.addView(content, ui.linear(ui.match(), 0, 1f))
    view.addView(stepButtons.view, ui.linear(ui.match(), ui.wrap()))
  }

  override fun fit(width: Int, height: Int) {
    // Beside the light, the bar is about a quarter of the card, 96 to 160 px wide.
    if (beside) bar.layoutParams = (bar.layoutParams as LinearLayout.LayoutParams).apply { this.width = (width * 0.26f).toInt().coerceIn(ui.px(96), ui.px(160)) }
    // The steps' buttons under it all, inside the panel, when five fit across and the bar keeps 120 px.
    val inner = width - view.paddingLeft - view.paddingRight
    val room = height - view.paddingTop - view.paddingBottom
    val above = if (beside) ui.px(120) else tile.compactHeight() + ui.px(16) + ui.px(120)
    stepButtons.view.shown(inner >= stepButtons.least && room - ui.touch(48f) - ui.px(12) >= above)
  }

  private val levels = LightLevel(actions)

  private fun brightness(entity: Entity, level: Int) = levels.set(entity, level)

  override fun bind(entity: Entity, now: Long) {
    this.entity = entity
    val on = Entities.isOn(actions.pending.state(entity.id, entity.state, now))
    val (fill, border) = frame(on)
    ui.ground(view, fill to border) { ui.shape(fill, 16f, border) }
    tile.iconName = iconName
    tile.bind(entity, now)
    bindBar(entity, now)
  }

  private fun bindBar(entity: Entity, now: Long) {
    val on = Entities.isOn(actions.pending.state(entity.id, entity.state, now))
    val held = actions.pending.number("${entity.id}#brightness", entity.brightness, now, untilMatch = true)
    val level = dragging ?: if (on) (held ?: 100.0).toInt() else 0
    bar.set(level, Entities.bulbColor(entity))
    bar.contentDescription = "${entity.name} brightness"
    stepButtons.set(steps, if (on || dragging != null) level else null)
  }
}
