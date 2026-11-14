package com.visor.frame.ui

import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.TextView
import com.visor.frame.Actions
import com.visor.frame.data.Entity
import com.visor.frame.data.EntityKind
import com.visor.frame.data.HomeCall
import com.visor.frame.data.Store
import com.visor.frame.logic.Entities
import com.visor.frame.logic.Formats
import kotlin.math.roundToInt

/**
 * A smaller kind's sheet over the tab, which stays in view behind the scrim's tint: [ItemModal]'s
 * card, 640 px wide near the top, with the entity's icon tinted by kind, its name, its room and how
 * long it's been as it is, then what it offers: a switch's toggle and draw, a door's state, a
 * scene's Run and entities, an alarm's arming with its keypad, a garage door's one move, a
 * person's place and phone. A tap outside or Close closes it. The web frame's `HomeSheet` is the
 * same sheet.
 */
class EntitySheet(
  private val ui: Ui,
  private val store: Store,
  private val formats: Formats,
  private val actions: Actions,
  private val onClose: () -> Unit,
) : TabView {
  override val view: FrameLayout = ui.layer()
  private val card = ui.column(20f)
  private val iconBox = ui.layer()
  private val icon = IconView(ui.context, "power", ui.pxf(26f))
  private val title = ui.text(26f, "text", 600, lines = 3)
  private val whenText = ui.text(18f, "muted")
  private val body = ui.column(20f)
  private var id: String? = null
  // What the keypad holds, sent with the alarm's call and cleared after.
  private var code = ""
  private var shown: Any? = null

  init {
    ui.bind(view) { view.setBackgroundColor(it["scrim"]) }
    view.isClickable = true
    view.contentDescription = "Close, outside the card"
    view.setOnClickListener { onClose() }
    card.isClickable = true
    ui.surface(card, "panel", 20f, "border")
    card.pad(ui, 32f, 28f, 32f, 32f)
    val head = ui.row(16f, center = false)
    iconBox.addView(icon, ui.frame(ui.px(26), ui.px(26), Gravity.CENTER))
    head.addView(iconBox, ui.linear(ui.px(56), ui.px(56)))
    val titles = ui.column(4f)
    titles.pad(ui, 0f, 2f, 0f, 0f)
    titles.addView(title)
    titles.addView(whenText)
    head.addView(titles, ui.linear(0, ui.wrap(), 1f))
    val close = ui.iconButton("close", "Close")
    close.setOnClickListener { onClose() }
    head.addView(close)
    card.addView(head)
    card.addView(body, ui.linear(ui.match(), ui.wrap()))
    view.addView(card, ui.frame(ui.px(640), ui.wrap(), Gravity.CENTER_HORIZONTAL or Gravity.TOP).apply { topMargin = ui.px(120) })
    view.shown(false)
  }

  /** Opens the sheet for one entity by its id. */
  fun open(id: String) {
    if (this.id != id) {
      code = ""
      shown = null
      // It rises 12 px as it fades in, as Today's card does.
      card.alpha = 0f
      card.translationY = ui.pxf(Fades.RISE)
      card.animate().alpha(1f).translationY(0f).setDuration(Fades.DETAIL_MS).onLayer(card).start()
    }
    this.id = id
  }

  override fun render(now: Long) {
    val entity = store.home?.entities?.firstOrNull { it.id == id }?.takeIf(Entities::hasSheet) ?: return onClose()
    val state = actions.pending.state(entity.id, entity.state, now)
    val place = store.home?.areas?.firstOrNull { it.id == entity.area }?.name
    val lasted = Entities.lastedSince(entity, state, now, formats)
    // Built again only when what it shows changes, so a tap's press isn't lost to a redraw.
    val key = listOf(entity, state, lasted, code, ui.tokens)
    if (key == shown) return
    shown = key
    title.say(entity.name)
    body.removeAllViews()
    when (entity.kind) {
      EntityKind.SWITCH -> switch(entity, state)
      EntityKind.BINARY_SENSOR -> door(entity)
      EntityKind.SCENE -> scene(entity)
      EntityKind.ALARM -> alarm(entity)
      EntityKind.PERSON -> person(entity)
      else -> garage(entity)
    }
    val line = when (entity.kind) {
      EntityKind.SCENE -> sceneLine(entity)
      EntityKind.ALARM -> Entities.stateText(entity)
      else -> lasted
    }
    // The state's word in lower case after the room ("Kitchen, on for 12 m"); a person's place is
    // a name, so it keeps its case.
    val after = if (place != null && entity.kind != EntityKind.PERSON) line?.replaceFirstChar { it.lowercaseChar() } else line
    whenText.say(listOfNotNull(place, after).joinToString(", "))
  }

  /** The icon box: its glyph, tinted by kind as a card's header is, else neutral. */
  private fun head(glyph: String, tone: String?) {
    val t = ui.tokens
    icon.name = glyph
    icon.color = t[tone ?: "text"]
    iconBox.background = ui.shape(t[tone?.let { "$it-soft" } ?: "panel-light"], 14f)
  }

  /** The state in large type, with what goes beside it at the right. */
  private fun big(text: String, warning: Boolean = false, beside: View? = null) {
    val row = ui.row(16f)
    row.minimumHeight = ui.px(64)
    row.addView(ui.text(44f, if (warning) "warning" else "text", 300, lines = 2).apply { this.text = text }, ui.linear(0, ui.wrap(), 1f))
    beside?.let { row.addView(it) }
    body.addView(row, ui.linear(ui.match(), ui.wrap()))
  }

  /** A label 96 px wide and its value, under a divider, as Today's card's facts are. */
  private fun fact(label: String, value: String) {
    val row = ui.row(16f, center = false)
    row.addView(ui.text(15f, "muted").apply {
      text = label
      setPadding(0, ui.px(2), 0, 0)
    }, ui.linear(ui.px(96), ui.wrap()))
    row.addView(ui.text(18f, "text", lines = 0).apply { text = value }, ui.linear(0, ui.wrap(), 1f))
    body.addView(divided(row), ui.linear(ui.match(), ui.wrap()))
  }

  private fun divided(content: View): View {
    val row = ui.column()
    row.addView(View(ui.context).also { line -> line.setBackgroundColor(ui.tokens["border-subtle"]) }, ui.linear(ui.match(), ui.px(1)))
    content.pad(ui, 0f, 12f, 0f, 12f)
    row.addView(content, ui.linear(ui.match(), ui.wrap()))
    return row
  }

  /** A 60 px button across the card, its glyph before its label. */
  private fun action(label: String, glyph: String? = null, primary: Boolean = false, enabled: Boolean = true, onPress: () -> Unit): TextView =
    ui.button(label, primary, height = 60f, size = 19f).apply {
      glyph?.let { name ->
        setCompoundDrawablesWithIntrinsicBounds(IconView.drawable(name, ui.pxf(22f), ui.tokens[if (primary) "on-accent" else "text"]), null, null, null)
        compoundDrawablePadding = ui.px(10)
      }
      isEnabled = enabled
      alpha = if (enabled) 1f else 0.5f
      setOnClickListener { onPress() }
    }

  /** Buttons side by side, sharing the card's width. */
  private fun actions(buttons: List<TextView>) {
    val row = ui.row(12f)
    for (button in buttons) row.addView(button, ui.linear(0, ui.touch(60f), 1f))
    body.addView(row, ui.linear(ui.match(), ui.wrap()))
  }

  private fun switch(entity: Entity, state: String) {
    val on = Entities.isOn(state)
    head("power", if (on) "accent" else null)
    val toggle = SwitchView(ui.context, ui).apply {
      set(on, animate = false)
      contentDescription = "${entity.name} power"
      isEnabled = !Entities.unavailable(entity)
      setOnClickListener {
        actions.home(HomeCall(entity.id, if (on) "turn_off" else "turn_on"), entity.name, if (on) "off" else "on", entity.state)
      }
    }
    big(Entities.stateText(entity, state), beside = toggle)
    entity.power?.let { fact("Power now", Entities.powerText(it)) }
  }

  private fun door(entity: Entity) {
    val open = Entities.isOn(entity.state)
    head("door", if (open) "warning" else null)
    big(Entities.stateText(entity), warning = open)
  }

  private fun scene(entity: Entity) {
    head("scene", "accent")
    actions(listOf(action("Run", "play", primary = true) { actions.home(HomeCall(entity.id, "turn_on"), entity.name) }))
    for (member in entity.members) {
      val row = ui.row(16f)
      row.addView(ui.text(18f, "text").name().apply { text = member.name }, ui.linear(0, ui.wrap(), 1f))
      row.addView(ui.text(18f, "muted").apply { text = Entities.humanize(member.state) })
      body.addView(divided(row), ui.linear(ui.match(), ui.wrap()))
    }
  }

  private fun sceneLine(entity: Entity): String {
    val count = entity.members.size
    return if (count == 0) "Scene" else "Scene, $count ${if (count == 1) "device" else "devices"}"
  }

  private fun alarm(entity: Entity) {
    val armed = Entities.isArmed(entity)
    head(if (armed) "shieldCheck" else "shield", if (entity.state == "triggered") "warning" else if (armed) "accent" else null)
    val wanted = Entities.codeFor(entity, !armed)
    val keypad = wanted == "number"
    // A text code is one the frame can't type, so the call can't go.
    val ready = wanted == null || (keypad && code.isNotEmpty())
    val enabled = ready && !Entities.unavailable(entity)
    val send = { service: String ->
      val typed = code.takeIf { keypad }
      code = ""
      actions.home(HomeCall(entity.id, service, code = typed), entity.name)
      render(System.currentTimeMillis())
    }
    actions(
      if (armed) listOf(action("Disarm", primary = true, enabled = enabled) { send("alarm_disarm") })
      else entity.armModes.map { mode -> action("Arm $mode", enabled = enabled) { send("alarm_arm_$mode") } },
    )
    if (keypad) keypad()
    if (wanted == "text") fact("Code", "Its code is text, which only Home Assistant can take.")
  }

  /** The keypad: what's typed as dots, then 1 to 9, and Clear, 0 and erase. */
  private fun keypad() {
    fact("Code", if (code.isEmpty()) "None yet" else "•".repeat(code.length))
    val pad = ui.column(8f)
    val keys = listOf("1", "2", "3", "4", "5", "6", "7", "8", "9", "Clear", "0", "erase")
    for (row in keys.chunked(3)) {
      val line = ui.row(8f)
      for (key in row) {
        val full = code.length >= CODE_MAX
        val button = ui.button(if (key == "erase") "" else key, size = 18f).apply {
          when (key) {
            "Clear" -> setOnClickListener { typed("") }
            "erase" -> {
              contentDescription = "Erase a digit"
              setCompoundDrawablesWithIntrinsicBounds(null, IconView.drawable("back", ui.pxf(22f), ui.tokens["text"]), null, null)
              setPadding(0, (ui.touch(48f) - ui.px(22)) / 2, 0, 0)
              setOnClickListener { typed(code.dropLast(1)) }
            }
            else -> {
              isEnabled = !full
              alpha = if (full) 0.5f else 1f
              setOnClickListener { typed(code + key) }
            }
          }
        }
        line.addView(button, ui.linear(0, ui.touch(48f), 1f))
      }
      pad.addView(line, ui.linear(ui.match(), ui.wrap()))
    }
    body.addView(pad, ui.linear(ui.match(), ui.wrap()))
  }

  private fun typed(next: String) {
    code = next
    render(System.currentTimeMillis())
  }

  /**
   * A garage door, a gate or a door: the one move its state calls for, which Visor asks about
   * first; Stop while it moves, when it can stop; both ways when its state is unknown.
   */
  private fun garage(entity: Entity) {
    val open = Entities.isOpen(entity)
    head(Entities.coverIcon(entity), if (open) "warning" else null)
    val moving = entity.state == "opening" || entity.state == "closing"
    val both = !moving && entity.state != "open" && entity.state != "closed"
    val cover = { service: String -> actions.home(HomeCall(entity.id, service), entity.name) }
    actions(listOfNotNull(
      if (moving && entity.canStop == true) action("Stop", "stop") { cover("stop_cover") } else null,
      if (both || entity.state == "closed") action("Open", "arrowUp") { cover("open_cover") } else null,
      if (both || entity.state == "open") action("Close", "arrowDown") { cover("close_cover") } else null,
    ))
  }

  private fun person(entity: Entity) {
    val home = entity.state == "home"
    head("user", if (home) "accent" else null)
    big(Entities.stateText(entity), beside = ui.icon(if (home) "house" else "mapPin", 40f, "muted"))
    entity.battery?.let { fact("Phone", "${it.roundToInt()}% battery") }
  }

  private companion object {
    const val CODE_MAX = 12
  }
}
