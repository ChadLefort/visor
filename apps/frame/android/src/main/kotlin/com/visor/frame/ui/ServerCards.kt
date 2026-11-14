package com.visor.frame.ui

import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import com.visor.frame.data.Card as LayoutCard
import com.visor.frame.data.Server
import com.visor.frame.logic.CardSizes
import com.visor.frame.logic.ServerText

/** A reading out of 100 as a 10 px bar: the series blue, yellow from 80% and red from 90%. */
class MeterBar(private val ui: Ui) : View(ui.context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val rect = RectF()

  var percent = 0.0
    set(value) {
      field = value
      invalidate()
    }

  override fun onDraw(canvas: Canvas) {
    val t = ui.tokens
    val radius = height / 2f
    paint.color = t["border-subtle"]
    rect.set(0f, 0f, width.toFloat(), height.toFloat())
    canvas.drawRoundRect(rect, radius, radius, paint)
    paint.color = when (ServerText.tone(percent)) {
      "danger" -> t["danger"]
      "warning" -> t["warning"]
      else -> t["series-first"]
    }
    rect.set(0f, 0f, (width * percent.coerceIn(0.0, 100.0) / 100).toFloat(), height.toFloat())
    canvas.drawRoundRect(rect, radius, radius, paint)
  }
}

/**
 * One meter: its label, bar and value in a row with its sizes under the bar, as the web frame's
 * `Meter`; or, with [stacked], label and value over the bar, for meters side by side.
 */
class MeterRow(private val ui: Ui, label: String, private val stacked: Boolean = false) {
  private val name = ui.text(if (stacked) 16f else 17f, "muted").name().apply { text = label }
  private val value = ui.text(if (stacked) 18f else 22f, "text", 500).apply { gravity = Gravity.END }
  private val bar = MeterBar(ui)
  private val detail = ui.text(15f, "dim")
  val view: LinearLayout = ui.column(if (stacked) 4f else 2f)

  init {
    if (stacked) {
      val top = ui.row(4f)
      top.addView(name, ui.linear(0, ui.wrap(), 1f))
      top.addView(value)
      view.addView(top, ui.linear(ui.match(), ui.wrap()))
      view.addView(bar, ui.linear(ui.match(), ui.px(10)))
    } else {
      val top = ui.row()
      top.addView(name)
      top.addView(bar)
      top.addView(value)
      view.addView(top, ui.linear(ui.match(), ui.wrap()))
      view.addView(detail)
      narrow(false)
    }
  }

  /**
   * In a narrow card the label and value columns tighten, as the web frame's do under 300 px:
   * 84 and 64 px with 14 px between, else 60 and 48 with 8.
   */
  fun narrow(narrow: Boolean) {
    if (stacked) return
    val label = ui.px(if (narrow) 60 else 84)
    val gap = ui.px(if (narrow) 8 else 14)
    name.layoutParams = ui.linear(label, ui.wrap())
    bar.layoutParams = ui.linear(0, ui.px(10), 1f).apply {
      leftMargin = gap
      rightMargin = gap
    }
    value.layoutParams = ui.linear(ui.px(if (narrow) 48 else 64), ui.wrap())
    // Narrow, the sizes run under the label rather than beside it, so they keep their room.
    detail.layoutParams = LinearLayout.LayoutParams(ui.match(), ui.wrap()).apply { leftMargin = if (narrow) 0 else label + gap }
  }

  fun show(percent: Double, sizes: String?) {
    value.say(ServerText.percent(percent))
    bar.percent = percent
    detail.say(sizes)
    detail.shown(sizes != null)
    view.contentDescription = listOfNotNull(name.text.toString(), ServerText.percent(percent), sizes).joinToString(", ")
  }
}

/** A status dot: the accent's teal while up, red when down, dim while paused or waiting. */
class StatusDot(private val ui: Ui) : View(ui.context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)

  var status = "up"
    set(value) {
      field = value
      invalidate()
    }

  override fun onDraw(canvas: Canvas) {
    val t = ui.tokens
    paint.color = when (status) {
      "up" -> t["teal"]
      "down" -> t["danger"]
      else -> t["dim"]
    }
    canvas.drawCircle(width / 2f, height / 2f, minOf(width, height) / 2f, paint)
  }
}

/**
 * One of Beszel's systems, big enough to read across the room, as the web frame's `ServerCard`:
 * its name and uptime, its CPU, memory and disk, and its foot. A tap opens its last hour.
 */
class ServerCard(private val deps: CardDeps, private val card: LayoutCard) : CardView {
  private val ui = deps.ui
  private val look = CardSizes.server(card.w, card.h)
  private val column = ui.column()
  override val view: View = column
  private val dot = StatusDot(ui)
  private val name = ui.text(if (card.h < 3) 20f else 24f, "text", 600).name()
  private val up = ui.text(16f, "muted")
  private val os = ui.text(16f, "dim").name()
  private val meters = if (look.row) ui.row(12f) else ui.column()
  private val cpu = MeterRow(ui, "CPU", look.row)
  private val memory = MeterRow(ui, if (look.row) "Mem" else "Memory", look.row)
  private val disk = MeterRow(ui, "Disk", look.row)
  private val foot = ui.text(16f, "muted")
  private val missing = ui.text(17f, "muted", lines = 0)
  private val content = ui.column()
  private val head = ui.row(10f)
  private val rule = View(ui.context).also { line -> ui.bind(line) { line.setBackgroundColor(it["border-subtle"]) } }

  /** What fits at the card's size in pixels, which with area chips or a larger scale is less than its cells say. */
  private var fitted = Fitted(look.os, look.details, look.foot, tight = card.h < 3)
  private var footRoom = Int.MAX_VALUE

  private data class Fitted(val os: Boolean, val details: Boolean, val foot: Boolean, val tight: Boolean)

  init {
    ui.surface(column, "panel", 16f, "border-subtle", pressed = "surface-active")
    // The owner's icon stands in for the status dot, as on the web frame.
    val icon = card.icon
    if (icon != null) head.addView(ui.icon(icon, 20f, "text"), ui.linear(ui.px(20), ui.px(20))) else head.addView(dot, ui.linear(ui.px(12), ui.px(12)))
    head.addView(name, ui.linear(0, ui.wrap(), 1f))
    head.addView(up)
    content.addView(head, ui.linear(ui.match(), ui.wrap()))
    content.addView(os, LinearLayout.LayoutParams(ui.match(), ui.wrap()).apply { leftMargin = ui.px(22) })
    for (meter in listOf(cpu, memory, disk))
      meters.addView(meter.view, if (look.row) ui.linear(0, ui.wrap(), 1f) else ui.linear(ui.match(), ui.wrap()))
    content.addView(meters, ui.linear(ui.match(), ui.wrap()))
    content.addView(View(ui.context), ui.linear(0, 0, 1f))
    content.addView(rule, ui.linear(ui.match(), ui.px(1)))
    content.addView(foot, LinearLayout.LayoutParams(ui.match(), ui.wrap()).apply { topMargin = ui.px(12) })
    space()
    column.addView(content, ui.linear(ui.match(), ui.match()))
    column.addView(missing, ui.linear(ui.match(), ui.wrap()))
    column.isClickable = true
    column.setOnClickListener {
      val id = card.system ?: return@setOnClickListener
      deps.onScreen(Screen(detail = Detail(DetailKind.SERVER, id)))
    }
  }

  // The height each look takes, from the parts' line heights at the owner's scale.
  private fun need(look: Fitted) =
    ui.px(if (look.tight) 28 else 40) + ui.px(30) + (if (look.os) ui.px(24) else 0) + ui.px(if (look.tight) 8 else 18) +
      3 * ui.px(28) + 2 * ui.px(if (look.tight) 4 else 10) + (if (look.details) 3 * ui.px(20) else 0) + (if (look.foot) ui.px(46) else 0)

  /**
   * Under 250 px of room the meters tighten and the uptime steps aside, as on the web frame; short
   * of height, the OS goes first, then the foot, then the sizes, then the spacing tightens.
   */
  override fun fit(width: Int, height: Int) {
    val narrow = width - column.paddingLeft - column.paddingRight < ui.px(250)
    footRoom = width - ui.px(48)
    for (meter in listOf(cpu, memory, disk)) meter.narrow(narrow)
    up.shown(!narrow)
    if (look.row) return
    val options = listOf(
      Fitted(look.os, look.details, look.foot, tight = false),
      Fitted(false, look.details, look.foot, tight = false),
      Fitted(false, look.details, false, tight = false),
      Fitted(false, false, false, tight = false),
      Fitted(false, false, false, tight = true),
    )
    fitted = options.firstOrNull { need(it) <= height } ?: options.last()
    space()
    bind(System.currentTimeMillis())
  }

  // Padding, the meters' margin and the gaps between them, as tight or roomy as the card's look.
  private fun space() {
    val tight = fitted.tight
    if (tight) column.pad(ui, 18f, 14f) else column.pad(ui, 24f, 20f)
    (meters.layoutParams as? LinearLayout.LayoutParams)?.topMargin = ui.px(if (tight) 8 else 18)
    if (!look.row) for ((index, meter) in listOf(cpu, memory, disk).withIndex())
      (meter.view.layoutParams as? LinearLayout.LayoutParams)?.topMargin = if (index == 0) 0 else ui.px(if (tight) 4 else 10)
    rule.shown(fitted.foot)
    foot.shown(fitted.foot)
  }

  override fun bind(now: Long) {
    val servers = deps.store.servers
    val server = servers?.systems?.firstOrNull { it.id == card.system }
    content.shown(server != null)
    missing.shown(server == null)
    column.isClickable = server != null
    if (server == null) {
      missing.say(if (servers?.systems.isNullOrEmpty()) "Connect Beszel in Visor, Bot, Connectors." else "Beszel no longer reports this server.")
      return
    }
    show(server)
  }

  private fun show(server: Server) {
    val label = card.title ?: server.name
    val status = ServerText.status(server)
    dot.status = server.status
    name.say(label)
    up.say(status)
    up.setTextColor(ui.tokens[if (server.status == "down") "danger" else "muted"])
    os.say(server.os)
    os.shown(fitted.os && server.os != null)
    val faded = server.status == "down" || server.status == "paused"
    meters.alpha = if (faded) 0.55f else 1f
    cpu.show(server.cpu, server.load?.takeIf { fitted.details }?.let { "load ${"%.1f".format(it)}" })
    memory.show(server.memoryPercent, server.memory?.takeIf { fitted.details }?.let(ServerText::usage))
    disk.show(server.diskPercent, server.disk?.takeIf { fitted.details }?.let(ServerText::usage))
    // As many of its facts as its width has room for.
    foot.say((3 downTo 1).map { ServerText.foot(server, it) }.firstOrNull { foot.paint.measureText(it) <= footRoom } ?: ServerText.foot(server, 1))
    column.contentDescription = "$label, $status"
  }
}

/** The busiest containers across every system, a row each with the system it runs on, as many as fit whole. */
class BusyContainersCard(deps: CardDeps) : ListCard(deps, "Busiest containers", null, false) {
  override fun bind(now: Long) {
    val servers = deps.store.servers
    val containers = servers?.containers.orEmpty()
    if (!changed(listOf(containers, servers?.connected))) return
    body.removeAllViews()
    for ((index, container) in containers.withIndex()) {
      val row = ui.row(12f)
      val names = ui.column()
      names.addView(ui.text(18f, "text").name().apply { text = container.name })
      names.addView(ui.text(14f, "dim").name().apply { text = container.system })
      row.addView(names, ui.linear(0, ui.wrap(), 1f))
      row.addView(ui.text(20f, "text", 500).apply { text = ServerText.percent(container.cpu) })
      row.minimumHeight = ui.px(48)
      body.addView(ruled(row, index == 0), ui.linear(ui.match(), ui.wrap()))
    }
    showEmpty(
      if (containers.isEmpty()) empty(if (servers?.connected == true) "No containers running." else "Connect Beszel in Visor, Bot, Connectors.") else null,
    )
  }
}
