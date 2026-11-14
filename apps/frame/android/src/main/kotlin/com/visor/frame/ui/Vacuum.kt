package com.visor.frame.ui

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.drawable.InsetDrawable
import android.graphics.drawable.StateListDrawable
import android.os.SystemClock
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import com.visor.frame.Actions
import com.visor.frame.data.Entity
import com.visor.frame.data.HomeCall
import com.visor.frame.data.Routine
import com.visor.frame.data.Store
import com.visor.frame.logic.Entities
import com.visor.frame.logic.Vacuums
import com.visor.frame.logic.Vacuums.Phase
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/**
 * The vacuum from above, drawn by what it's doing, as the web frame's `Robot` draws it: cleaning,
 * its side brush spins, its lidar sweeps and the floor slides under it; docked, its light breathes;
 * heading home, it rolls to the dock; in trouble, a ring pulses. A mini one, in an icon box, is
 * lighter and has no floor. It moves only while shown, at 30 frames a second, and not at all when
 * Android's animations are off.
 */
class RobotView(context: Context, private val ui: Ui, private val mini: Boolean = false) : View(context) {
  var phase: Phase = Phase.DOCKED
    set(value) {
      if (field == value) return
      field = value
      invalidate()
    }

  private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
  private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeCap = Paint.Cap.ROUND
  }
  private val wedge = Path()
  private val arc = RectF()
  private val lidar = RectF(-34f, -34f, 34f, 34f)
  private val motion = Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) > 0f

  init {
    ui.bind(this) { invalidate() }
  }

  private fun light(): Int = ui.tokens[
    when (phase) {
      Phase.CLEANING, Phase.DOCKED -> "accent"
      Phase.HOME -> "blue"
      Phase.NEEDS -> "danger"
      else -> "muted"
    },
  ]

  override fun onDraw(canvas: Canvas) {
    val now = if (motion) SystemClock.uptimeMillis() else 0L
    val scale = minOf(width, height) / 260f
    canvas.save()
    canvas.translate(width / 2f, height / 2f)
    canvas.scale(scale, scale)
    canvas.clipRect(-128f, -128f, 128f, 128f)
    when (phase) {
      Phase.CLEANING -> {
        if (!mini) floor(canvas, now)
        canvas.save()
        canvas.translate(0f, -3f * ((1 - cos(2 * PI * (now % 900) / 900.0)) / 2).toFloat())
        robot(canvas, now)
        canvas.restore()
      }
      Phase.DOCKED -> {
        fill.color = ui.tokens["panel-dark"]
        canvas.drawRoundRect(-74f, 58f, 74f, 114f, 16f, 16f, fill)
        robot(canvas, now)
      }
      Phase.HOME -> home(canvas, now)
      Phase.NEEDS -> {
        val beat = ((1 - cos(2 * PI * (now % 1200) / 1200.0)) / 2).toFloat()
        stroke.color = light()
        stroke.strokeWidth = 6f
        stroke.alpha = (0.2f + 0.7f * beat).times(255).toInt()
        canvas.drawCircle(0f, 0f, 104f * (0.96f + 0.08f * beat), stroke)
        stroke.alpha = 255
        robot(canvas, now)
      }
      else -> robot(canvas, now)
    }
    canvas.restore()
    if (motion && phase != Phase.IDLE && phase != Phase.PAUSED && isShown) postInvalidateDelayed(FRAME_MS)
  }

  private fun floor(canvas: Canvas, now: Long) {
    stroke.color = ui.tokens["panel-light"]
    stroke.strokeWidth = 2f
    val shift = 24f * (now % 900) / 900f
    var y = -150f + shift
    while (y < 150f) {
      canvas.drawLine(-120f, y, 120f, y, stroke)
      y += 24f
    }
  }

  private fun home(canvas: Canvas, now: Long) {
    fill.color = ui.tokens["panel-dark"]
    canvas.drawRoundRect(88f, -60f, 122f, 60f, 10f, 10f, fill)
    val t = (now % 3200) / 3200f
    val x = -70f + 98f * (t / 0.75f).coerceAtMost(1f)
    canvas.save()
    canvas.translate(x, 0f)
    canvas.scale(0.62f, 0.62f)
    canvas.rotate(90f)
    robot(canvas, now)
    canvas.restore()
  }

  // Seen from above, front up: the side brush, the body and bumper, the lidar turret and the light.
  private fun robot(canvas: Canvas, now: Long) {
    val t = ui.tokens
    canvas.save()
    canvas.translate(-62f, -60f)
    if (phase == Phase.CLEANING) canvas.rotate(360f * (now % 700) / 700f)
    stroke.color = t["muted"]
    stroke.strokeWidth = 3f
    for (angle in listOf(0.0, 120.0, 240.0)) {
      val radians = angle * PI / 180
      canvas.drawLine(0f, 0f, (26 * cos(radians)).toFloat(), (26 * sin(radians)).toFloat(), stroke)
    }
    canvas.restore()
    fill.color = t[if (mini) "muted" else "panel-light"]
    canvas.drawCircle(0f, 0f, 88f, fill)
    stroke.color = t[if (mini) "text" else "border-strong"]
    stroke.strokeWidth = if (mini) 6f else 3f
    canvas.drawCircle(0f, 0f, 88f, stroke)
    stroke.color = t["border"]
    stroke.strokeWidth = 9f
    arc.set(-88f, -88f, 88f, 88f)
    canvas.drawArc(arc, 220f, 100f, false, stroke)
    if (phase == Phase.CLEANING) {
      wedge.reset()
      wedge.moveTo(0f, 0f)
      wedge.arcTo(lidar, -90f, 60f)
      wedge.close()
      canvas.save()
      canvas.translate(0f, -18f)
      canvas.rotate(360f * (now % 1800) / 1800f)
      fill.color = light()
      fill.alpha = 115
      canvas.drawPath(wedge, fill)
      fill.alpha = 255
      canvas.restore()
    }
    fill.color = t["bg"]
    canvas.drawCircle(0f, -18f, 22f, fill)
    stroke.color = t["muted"]
    stroke.strokeWidth = 2f
    canvas.drawCircle(0f, -18f, 22f, stroke)
    fill.color = light()
    canvas.drawCircle(0f, -18f, 6f, fill)
    fill.color = t["bg"]
    canvas.drawCircle(0f, 44f, 12f, fill)
    val breathe = if (phase == Phase.DOCKED) 0.35f + 0.65f * ((1 - cos(2 * PI * (now % 2400) / 2400.0)) / 2).toFloat() else 1f
    fill.color = light()
    fill.alpha = (255 * breathe).toInt()
    canvas.drawCircle(0f, 44f, 5f, fill)
    fill.alpha = 255
  }

  private companion object {
    const val FRAME_MS = 33L
  }
}

/**
 * A routine's button: its icon and its name, pressed as Home Assistant presses the routine's
 * button. In a card's control row it's drawn as [rowButton] draws, 8 px shorter than its touch row.
 */
private fun Ui.routineButton(routine: Routine, inRow: Boolean, onPress: () -> Unit): LinearLayout = row(8f).apply {
  gravity = Gravity.CENTER
  isClickable = true
  contentDescription = routine.name
  val inset = if (inRow) dp(ControlRow.INSET) else 0
  bind(this) { t ->
    val fill = shape(t["panel-light"], 8f, t["border"])
    val pressed = shape(t["surface-active"], 8f, t["border"])
    background = StateListDrawable().apply {
      addState(intArrayOf(android.R.attr.state_pressed), InsetDrawable(pressed, 0, inset, 0, inset))
      addState(intArrayOf(), InsetDrawable(fill, 0, inset, 0, inset))
    }
  }
  routine.icon?.let { addView(icon(it, 20f, "text")) }
  addView(text(17f, "text", 500).name().apply { text = routine.name })
  pad(this@routineButton, 12f, 0f)
  setOnClickListener { onPress() }
}

/** A vacuum's standard buttons, as Home Assistant's vacuum card has them: start or pause, stop, dock and locate. */
private class Squares(ui: Ui, private val actions: Actions, private val press: (Entity, String) -> Unit) {
  private val go = ui.squareButton("play", "Start", fill = true)
  private val halt = ui.squareButton("stop", "Stop", fill = true)
  private val home = ui.squareButton("house", "Dock", fill = true)
  private val locate = ui.squareButton("locate", "Locate", fill = true)
  private val all = listOf(go, halt, home, locate)
  val view = ui.squareRow(fill = true).apply { for (square in all) addView(square) }
  var entity: Entity? = null

  init {
    go.setOnClickListener { entity?.let { e -> press(e, if (Vacuums.working(phase(e))) "pause" else "start") } }
    halt.setOnClickListener { entity?.let { e -> press(e, "stop") } }
    home.setOnClickListener { entity?.let { e -> press(e, "return_to_base") } }
    locate.setOnClickListener { entity?.let { e -> actions.home(HomeCall(e.id, "locate"), e.name) } }
  }

  private fun phase(entity: Entity) = Vacuums.phase(actions.pending.state(entity.id, entity.state, System.currentTimeMillis()))

  /** As many as fit across: Locate steps aside first, then Stop; Start or Pause and Dock stay. */
  fun fit(fits: Int) {
    locate.shown(fits >= 4)
    halt.shown(fits >= 3)
  }

  fun render(entity: Entity, phase: Phase) {
    this.entity = entity
    val working = Vacuums.working(phase)
    (go.getChildAt(0) as? android.view.ViewGroup)?.let { face -> (face.getChildAt(0) as? IconView)?.name = if (working) "pause" else "play" }
    go.contentDescription = "${if (working) "Pause" else if (Vacuums.stopped(phase)) "Resume" else "Start"} ${entity.name}"
    halt.contentDescription = "Stop ${entity.name}"
    home.contentDescription = "Dock ${entity.name}"
    locate.contentDescription = "Locate ${entity.name}"
    val off = Entities.unavailable(entity)
    for (square in all) {
      square.isEnabled = !off && !(square === home && phase == Phase.DOCKED)
      square.alpha = if (square.isEnabled) 1f else 0.5f
    }
  }
}

/**
 * A vacuum. Docked or idle, its first two routines, else Start and Dock; working, Pause and Dock;
 * paused or stuck, Resume and Dock. With `controls` on, its standard buttons instead, whatever it's
 * doing. A card tall enough for two rows shows both, its standard buttons and its routines, the
 * owner's pick first, as the web frame's does. While it cleans, its icon is the robot at work.
 * Opens its screen.
 */
class VacuumTile(ui: Ui, actions: Actions, private val onScreen: (Screen) -> Unit, private val controls: Boolean = false) : HeaderTile(ui, actions) {
  private var entity: Entity? = null
  override val current get() = entity
  override val hasScreen = true
  private val robot = RobotView(ui.context, ui, mini = true)
  private val first = ui.rowButton("Start", primary = true)
  private val second = ui.rowButton("Dock")
  private val buttons = ui.row(8f).apply {
    addView(first, ui.linear(0, ui.match(), 1f))
    addView(second, ui.linear(0, ui.match(), 1f))
  }
  private val routines = ui.row(8f)
  private val squares = Squares(ui, actions, ::press)
  private val row = ui.layer().apply {
    addView(buttons, ui.frame(ui.match(), ui.match()))
    addView(routines, ui.frame(ui.match(), ui.match()))
    addView(squares.view, ui.frame(ui.match(), ui.match()))
  }
  // The second row on a tall card: the kind the first doesn't show.
  private val lowRoutines = ui.row(8f)
  private val lowSquares = Squares(ui, actions, ::press)
  private val low = ui.layer().apply {
    addView(lowRoutines, ui.frame(ui.match(), ui.match()))
    addView(lowSquares.view, ui.frame(ui.match(), ui.match()))
  }
  private val shownRoutines = HashMap<LinearLayout, List<Routine>>()
  private var width = 0
  private var height = 0
  private var both = false
  override val extraWanted get() = both

  init {
    place(row, low)
    low.layoutParams = (low.layoutParams as LinearLayout.LayoutParams).apply { height = ui.touch(48f) }
    box.addView(robot, LinearLayout.LayoutParams(ui.px(40), ui.px(40)))
    val open = View.OnClickListener { entity?.let { onScreen(Screen(detail = Detail(DetailKind.VACUUM, it.id))) } }
    label.setOnClickListener(open)
    more.setOnClickListener(open)
    first.setOnClickListener { entity?.let { e -> press(e, if (Vacuums.working(phase(e))) "pause" else "start") } }
    second.setOnClickListener { entity?.let { e -> press(e, "return_to_base") } }
  }

  override fun fit(width: Int, height: Int) {
    super.fit(width, height)
    this.width = width
    this.height = height
    compact(routines)
    compact(lowRoutines)
    val gap = ui.px(10f)
    val fits = (width - view.paddingLeft - view.paddingRight + gap) / (ui.touch(48f) + gap)
    squares.fit(fits)
    lowSquares.fit(fits)
    entity?.let { bind(it, System.currentTimeMillis()) }
  }

  /** Room under the header for two rows of controls, 8 px apart. */
  private fun tall() = height >= view.paddingTop + side + ui.px(ControlRow.GAP) - ui.dp(ControlRow.INSET) + ui.touch(48f) * 2 + ui.px(8) + view.paddingBottom

  /** Each routine's name beside its icon when both fit across the card, else just the icons. */
  private fun compact(row: LinearLayout) {
    val buttons = (0 until row.childCount).map { row.getChildAt(it) as LinearLayout }
    val labels = buttons.map { it.getChildAt(it.childCount - 1) as TextView }
    val inner = width - view.paddingLeft - view.paddingRight
    val needed = labels.sumOf { it.widthOf(it.text).toInt() + ui.px(24) + ui.px(28) } + ui.px(8) * (labels.size - 1)
    val iconsOnly = width > 0 && needed > inner
    for ((button, label) in buttons.zip(labels)) label.shown(!iconsOnly || button.childCount == 1)
  }

  private fun phase(entity: Entity) = Vacuums.phase(actions.pending.state(entity.id, entity.state, System.currentTimeMillis()))

  private fun press(entity: Entity, service: String) {
    val optimistic = when (service) {
      "stop" -> "idle"
      "pause" -> "paused"
      "return_to_base" -> "returning"
      else -> "cleaning"
    }
    actions.home(HomeCall(entity.id, service), entity.name, optimistic, entity.state)
  }

  override fun bind(entity: Entity, now: Long) {
    this.entity = entity
    val shownState = actions.pending.state(entity.id, entity.state, now)
    val phase = Vacuums.phase(shownState)
    val needs = phase == Phase.NEEDS
    paint(Vacuums.working(phase), alert = needs)
    icon.name = iconFor("bot")
    robot.phase = Phase.CLEANING
    robot.shown(phase == Phase.CLEANING)
    icon.shown(phase != Phase.CLEANING)
    name.say(entity.name)
    more.contentDescription = "${entity.name} settings"
    val room = width - view.paddingLeft - view.paddingRight - side - ui.px(12) - ui.touch(48f)
    val words = listOf(Vacuums.status(entity, shownState), Vacuums.phaseText(shownState))
    status(if (width > 0) state.firstFitting(words, room) ?: words.last() else words.first())
    state.setTextColor(ui.tokens[if (needs) "warning" else "muted"])
    val offer = !Vacuums.working(phase) && !Vacuums.stopped(phase) && entity.routines.isNotEmpty()
    // A tall card with no routines to offer shows its standard buttons rather than Start and Dock.
    val upperSquares = controls || (tall() && !offer)
    squares.view.shown(upperSquares)
    routines.shown(!upperSquares && offer)
    buttons.shown(!upperSquares && !offer)
    when {
      upperSquares -> squares.render(entity, phase)
      offer -> renderRoutines(entity, routines)
      else -> renderButtons(entity, phase)
    }
    both = tall() && offer
    lowSquares.view.shown(!upperSquares)
    lowRoutines.shown(upperSquares)
    if (both) if (upperSquares) renderRoutines(entity, lowRoutines) else lowSquares.render(entity, phase)
    if (height > 0) super.fit(width, height)
  }

  private fun renderButtons(entity: Entity, phase: Phase) {
    first.text = when {
      Vacuums.working(phase) -> "Pause"
      Vacuums.stopped(phase) -> "Resume"
      else -> "Start"
    }
    first.contentDescription = "${first.text} ${entity.name}"
    second.contentDescription = "Dock ${entity.name}"
    val off = Entities.unavailable(entity)
    first.isEnabled = !off
    second.isEnabled = !off && phase != Phase.DOCKED
    first.alpha = if (first.isEnabled) 1f else 0.5f
    second.alpha = if (second.isEnabled) 1f else 0.5f
  }

  private fun renderRoutines(entity: Entity, row: LinearLayout) {
    val next = entity.routines.take(2)
    if (next == shownRoutines[row]) return
    shownRoutines[row] = next
    row.removeAllViews()
    for (routine in next) {
      val button = ui.routineButton(routine, inRow = true) { actions.home(HomeCall(entity.id, "press", part = routine.id), routine.name) }
      row.addView(button, LinearLayout.LayoutParams(0, ui.touch(48f), 1f))
    }
    compact(row)
  }
}

/**
 * A vacuum's screen, as the web frame's: the rooms Home Assistant maps for it to pick on the left,
 * else the robot; beside them the robot at work and its status, its routines, suction and choices,
 * and Clean, Pause or Resume, and Dock. Upkeep in its header opens its parts and history.
 */
class VacuumDetail(
  private val ui: Ui,
  private val store: Store,
  private val actions: Actions,
  onBack: () -> Unit,
  onUpkeep: (String) -> Unit,
) : TabView {
  override val view: LinearLayout = ui.column()
  private val header = DetailHeader(ui, onBack)
  // Its upkeep and history, from the header.
  private val upkeep = ui.rowButton("Upkeep")
  private val main = ui.column(12f)
  private val roomsTitle = ui.text(18f, "muted", 600).apply { text = "Rooms" }
  // Draw an area, or back to Pick rooms, beside the heading when the map can take an area.
  private val drawToggle = ui.rowButton("Draw an area")
  private val headingRow = ui.row(12f)
  private val rooms = ui.column(8f)
  private val picked = ui.text(16f, "muted")
  private val pickAll = ui.rowButton("Pick all")
  private val clear = ui.rowButton("Clear")
  private val pickRow = ui.row(8f)
  private val hero = RobotView(ui.context, ui)
  private val side = ui.column(20f)
  private val settings = ui.column(28f)
  private val robot = RobotView(ui.context, ui)
  private val status = ui.text(26f, "text", 600)
  private val routines = ui.section("Routines")
  private val routineGrid = ui.column(8f)
  private val suction = ChoiceSection(ui, "Suction", SIDE, Vacuums::optionLabel) { call("set_fan_speed", mode = it) }
  private val choices = ui.column(28f)
  private var choiceSections = emptyMap<String, ChoiceSection>()
  private val primary = ui.button("Clean everywhere", primary = true, height = 64f, size = 19f)
  private val dock = ui.button("Dock", height = 64f, size = 19f)
  private var id: String? = null
  private var chosen = emptyList<String>()
  private var drawing = false
  private var zone: List<Float>? = null
  private var roomKeys: List<String>? = null
  private val mapView = VacuumMapView(
    ui.context,
    ui,
    onPick = { area -> pick(if (area in chosen) chosen - area else chosen + area) },
    onZone = { drawn ->
      zone = drawn
      render(System.currentTimeMillis())
    },
  )
  // The vacuum and map version last asked for, so a map is fetched once a version.
  private var mapKey: String? = null
  private var routineKeys: List<Routine>? = null
  private val roomButtons = LinkedHashMap<String, TextView>()

  init {
    view.addView(header.view, ui.linear(ui.match(), ui.px(104)))
    upkeep.pad(ui, 20f, 0f)
    header.end.addView(upkeep, ui.linear(ui.wrap(), ui.touch(48f)))
    upkeep.setOnClickListener { id?.let(onUpkeep) }
    val body = ui.row(48f, center = false)
    body.pad(ui, 32f, 0f, 32f, 32f)
    headingRow.addView(roomsTitle, ui.linear(0, ui.wrap(), 1f))
    drawToggle.pad(ui, 20f, 0f)
    headingRow.addView(drawToggle, ui.linear(ui.wrap(), ui.touch(48f)))
    main.addView(headingRow, ui.linear(ui.match(), ui.wrap()))
    main.addView(rooms, ui.linear(ui.match(), ui.wrap()))
    main.addView(mapView, ui.linear(ui.match(), 0, 1f))
    pickRow.addView(picked, ui.linear(0, ui.wrap(), 1f))
    for (button in listOf(pickAll, clear)) {
      button.pad(ui, 20f, 0f)
      pickRow.addView(button, ui.linear(ui.wrap(), ui.touch(48f)))
    }
    main.addView(pickRow, ui.linear(ui.match(), ui.wrap()))
    main.addView(hero, ui.linear(ui.match(), 0, 1f))
    routines.addView(routineGrid, ui.linear(ui.match(), ui.wrap()))
    main.addView(routines, ui.linear(ui.match(), ui.wrap()).apply { topMargin = ui.px(16) })
    body.addView(main, ui.linear(0, ui.match(), 1f))
    ui.surface(side, "panel", 16f, "border-subtle")
    side.pad(ui, 28f)
    val now = ui.row(16f)
    now.addView(robot, ui.linear(ui.px(88), ui.px(88)))
    now.addView(status, ui.linear(0, ui.wrap(), 1f))
    settings.addView(now, ui.linear(ui.match(), ui.wrap()))
    settings.addView(suction.view, ui.linear(ui.match(), ui.wrap()))
    settings.addView(choices, ui.linear(ui.match(), ui.wrap()))
    // A vacuum with many settings scrolls them; Clean and Dock stay put under them.
    val scroll = android.widget.ScrollView(ui.context).apply {
      isVerticalScrollBarEnabled = false
      addView(settings, android.widget.FrameLayout.LayoutParams(ui.match(), ui.wrap()))
    }
    side.addView(scroll, ui.linear(ui.match(), 0, 1f))
    val actionsRow = ui.row(12f)
    actionsRow.addView(primary, ui.linear(0, ui.wrap(), 1f))
    actionsRow.addView(dock, ui.linear(0, ui.wrap(), 1f))
    side.addView(actionsRow, ui.linear(ui.match(), ui.wrap()))
    body.addView(side, ui.linear(ui.px(SIDE), ui.match()))
    view.addView(body, ui.linear(ui.match(), 0, 1f))
    pickAll.setOnClickListener { entity()?.let { pick(it.rooms.map { room -> room.id }) } }
    clear.setOnClickListener {
      if (drawn()) {
        zone = null
        render(System.currentTimeMillis())
      } else {
        pick(emptyList())
      }
    }
    drawToggle.setOnClickListener {
      drawing = !drawing
      render(System.currentTimeMillis())
    }
    primary.setOnClickListener { entity()?.let(::primaryPress) }
    dock.setOnClickListener { call("return_to_base", optimistic = "returning") }
  }

  fun open(id: String) {
    if (this.id != id) {
      chosen = emptyList()
      drawing = false
      zone = null
      mapView.map = null
      mapKey = null
    }
    this.id = id
  }

  // Its map from Visor once a version, drawn when it comes; until then, or without one, the buttons.
  private fun followMap(entity: Entity) {
    val key = entity.mapVersion?.let { "${entity.id}\n$it" } ?: return
    if (key == mapKey) return
    mapKey = key
    actions.vacuumMap(entity.id) { map ->
      if (mapKey != key || map == null) return@vacuumMap
      mapView.map = map
      render(System.currentTimeMillis())
    }
  }

  private fun entity(): Entity? = store.home?.entities?.firstOrNull { it.id == id }

  private fun call(service: String, mode: String? = null, areas: List<String>? = null, zone: List<Float>? = null, optimistic: String? = null) {
    val entity = entity() ?: return
    actions.home(HomeCall(entity.id, service, mode = mode, areas = areas, zone = zone), entity.name, optimistic, optimistic?.let { entity.state })
  }

  /** Drawing an area, while the map can take one. */
  private fun drawn() = drawing && mapView.map?.zones == true

  private fun pick(next: List<String>) {
    chosen = next
    render(System.currentTimeMillis())
  }

  private fun primaryPress(entity: Entity) {
    val phase = Vacuums.phase(actions.pending.state(entity.id, entity.state, System.currentTimeMillis()))
    when {
      Vacuums.working(phase) -> call("pause", optimistic = "paused")
      Vacuums.stopped(phase) -> call("start", optimistic = "cleaning")
      drawn() -> zone?.let { call("clean_zone", zone = it, optimistic = "cleaning") } ?: call("start", optimistic = "cleaning")
      chosen.isEmpty() -> call("start", optimistic = "cleaning")
      else -> call("clean_area", areas = chosen, optimistic = "cleaning")
    }
  }

  override fun render(now: Long) {
    val entity = entity()
    val area = store.home?.areas?.firstOrNull { it.id == entity?.area }
    header.title.say(entity?.name ?: "Vacuum")
    header.subtitle.say(if (entity == null) "No longer pinned" else area?.name)
    main.shown(entity != null)
    side.shown(entity != null)
    if (entity == null) return
    val state = actions.pending.state(entity.id, entity.state, now)
    val phase = Vacuums.phase(state)
    // Rooms Home Assistant stopped mapping drop out of what's picked.
    chosen = chosen.filter { id -> entity.rooms.any { it.id == id } }
    val hasRooms = entity.rooms.isNotEmpty()
    followMap(entity)
    val hasMap = entity.mapVersion != null && mapView.map != null
    headingRow.shown(hasRooms)
    val drawn = hasMap && drawn()
    roomsTitle.say(if (drawn) "Area" else "Rooms")
    drawToggle.shown(hasMap && mapView.map?.zones == true)
    drawToggle.text = if (drawn) "Pick rooms" else "Draw an area"
    rooms.shown(hasRooms && !hasMap)
    mapView.shown(hasMap)
    mapView.drawing = drawn
    mapView.zone = if (drawn) zone else null
    mapView.picked = chosen.toSet()
    mapView.phase = phase
    pickRow.shown(hasRooms)
    hero.shown(!hasRooms)
    hero.phase = phase
    robot.shown(hasRooms)
    robot.phase = phase
    status.say(Vacuums.status(entity, state))
    renderRooms(entity)
    renderRoutines(entity)
    suction.render(Vacuums.shownOptions(entity.fanSpeeds, entity.fanSpeed), entity.fanSpeed)
    renderChoices(entity)
    renderActions(entity, phase)
  }

  private fun renderRooms(entity: Entity) {
    val keys = entity.rooms.map { "${it.id}\n${it.name}" }
    if (keys != roomKeys) {
      roomKeys = keys
      rooms.removeAllViews()
      roomButtons.clear()
      for (row in entity.rooms.chunked(3)) {
        val line = ui.row(8f, center = false)
        for (room in row) {
          val button = ui.text(17f, "text", 500, lines = 2).apply {
            text = room.name
            gravity = Gravity.CENTER_VERTICAL
            minHeight = ui.touch(64f)
            pad(ui, 16f, 8f)
            isClickable = true
            contentDescription = room.name
            setOnClickListener { pick(if (room.id in chosen) chosen - room.id else chosen + room.id) }
          }
          roomButtons[room.id] = button
          line.addView(button, ui.linear(0, ui.wrap(), 1f))
        }
        repeat(3 - row.size) { line.addView(View(ui.context), ui.linear(0, 1, 1f)) }
        rooms.addView(line, ui.linear(ui.match(), ui.wrap()))
      }
    }
    val t = ui.tokens
    for ((id, button) in roomButtons) {
      val on = id in chosen
      button.isSelected = on
      button.background = ui.shape(t[if (on) "accent-soft" else "panel-dark"], 12f, t[if (on) "accent" else "border-subtle"])
    }
    val drawn = drawn()
    picked.say(
      when {
        drawn && zone != null -> "Area marked"
        drawn -> "Drag across the map to mark an area"
        chosen.isEmpty() -> "Pick rooms to clean only those"
        else -> "${chosen.size} picked"
      },
    )
    pickAll.shown(!drawn)
    clear.isEnabled = if (drawn) zone != null else chosen.isNotEmpty()
    clear.alpha = if (clear.isEnabled) 1f else 0.5f
  }

  private fun renderRoutines(entity: Entity) {
    routines.shown(entity.routines.isNotEmpty())
    if (entity.routines == routineKeys) return
    routineKeys = entity.routines
    routineGrid.removeAllViews()
    for (row in entity.routines.chunked(2)) {
      val line = ui.row(8f)
      for (routine in row) {
        val button = ui.routineButton(routine, inRow = false) { actions.home(HomeCall(entity.id, "press", part = routine.id), routine.name) }
        line.addView(button, ui.linear(0, ui.touch(64f), 1f))
      }
      if (row.size == 1) line.addView(View(ui.context), ui.linear(0, 1, 1f))
      routineGrid.addView(line, ui.linear(ui.match(), ui.wrap()))
    }
  }

  private fun renderChoices(entity: Entity) {
    val keys = entity.choices.map { "${it.id}\n${it.name}" }
    if (keys != choiceSections.keys.toList()) {
      choices.removeAllViews()
      choiceSections = entity.choices.associate { choice ->
        "${choice.id}\n${choice.name}" to ChoiceSection(ui, choice.name, SIDE, Vacuums::optionLabel) { option ->
          val current = entity() ?: return@ChoiceSection
          actions.home(HomeCall(current.id, "select_option", mode = option, part = choice.id), current.name)
        }.also { choices.addView(it.view, ui.linear(ui.match(), ui.wrap())) }
      }
    }
    for (choice in entity.choices) choiceSections["${choice.id}\n${choice.name}"]?.render(Vacuums.shownOptions(choice.options, choice.option), choice.option)
    choices.shown(entity.choices.isNotEmpty())
  }

  private fun renderActions(entity: Entity, phase: Phase) {
    primary.text = when {
      Vacuums.working(phase) -> "Pause"
      Vacuums.stopped(phase) -> "Resume"
      drawn() && zone != null -> "Clean this area"
      drawn() || chosen.isEmpty() -> "Clean everywhere"
      chosen.size == 1 -> "Clean 1 room"
      else -> "Clean ${chosen.size} rooms"
    }
    val off = Entities.unavailable(entity)
    primary.isEnabled = !off
    dock.isEnabled = !off && phase != Phase.DOCKED
    primary.alpha = if (primary.isEnabled) 1f else 0.5f
    dock.alpha = if (dock.isEnabled) 1f else 0.5f
  }

  private companion object {
    /** The side panel's width, as the web frame's. */
    const val SIDE = 512f
  }
}
