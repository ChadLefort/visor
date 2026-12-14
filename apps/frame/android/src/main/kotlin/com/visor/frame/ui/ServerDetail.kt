package com.visor.frame.ui

import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import com.visor.frame.data.Server
import com.visor.frame.data.Store
import com.visor.frame.generated.FrameCopy
import com.visor.frame.generated.FrameServerText
import com.visor.frame.logic.Formats
import com.visor.frame.logic.ServerText
import com.visor.frame.logic.ThermalZone

class LineChartView(private val ui: Ui) : View(ui.context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val areaPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
  private val path = Path()
  private val areaPath = Path()
  private var series: List<Pair<String, List<Double>>> = emptyList()
  private var max = 1.0
  private var thermal = false

  init {
    ui.bind(this) { invalidate() }
  }

  fun show(lines: List<Pair<String, List<Double>>>, top: Double, thermal: Boolean = false) {
    series = lines
    max = top.takeIf { it > 0 } ?: 1.0
    this.thermal = thermal
    invalidate()
  }

  override fun onDraw(canvas: Canvas) {
    val t = ui.tokens
    val w = width.toFloat()
    val h = height.toFloat()
    paint.shader = null
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = 1f
    paint.color = t["border-subtle"]
    for (y in listOf(0.5f, h / 2, h - 0.5f)) canvas.drawLine(0f, y, w, y, paint)
    paint.strokeWidth = ui.pxf(2.5f)
    paint.strokeCap = Paint.Cap.ROUND
    paint.strokeJoin = Paint.Join.ROUND
    val stops = if (thermal) FrameServerText.TEMP_STOPS.map { it.at to it.token } else null
    val yOf = { value: Double -> h - (value / max).toFloat() * (h - 2) }
    for ((token, values) in series) {
      if (values.size < 2) continue
      path.reset()
      val step = w / (values.size - 1)
      for ((index, value) in values.withIndex()) {
        val y = h - (value.coerceIn(0.0, max) / max).toFloat() * (h - 2)
        if (index == 0) path.moveTo(0f, y) else path.lineTo(index * step, y)
      }
      if (stops != null) {
        areaPath.set(path)
        areaPath.lineTo(w, h)
        areaPath.lineTo(0f, h)
        areaPath.close()
        areaPaint.shader = thermalShader(stops, yOf, t, alpha = 0.18)
        canvas.drawPath(areaPath, areaPaint)
        paint.shader = thermalShader(stops, yOf, t)
      } else {
        paint.shader = null
        paint.color = t[token]
      }
      canvas.drawPath(path, paint)
    }
    paint.shader = null
  }
}

private class ThermalBarView(private val ui: Ui, private val celsius: Double) : View(ui.context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val rect = RectF()

  init {
    ui.bind(this) { invalidate() }
  }

  override fun onDraw(canvas: Canvas) {
    val t = ui.tokens
    val radius = height / 2f
    paint.color = t["border-subtle"]
    rect.set(0f, 0f, width.toFloat(), height.toFloat())
    canvas.drawRoundRect(rect, radius, radius, paint)
    paint.color = when (ServerText.temperatureTone(celsius)) {
      "danger" -> t["danger"]
      "warning" -> t["warning"]
      else -> t["series-first"]
    }
    rect.set(0f, 0f, (width * celsius.coerceIn(0.0, 100.0) / 100).toFloat(), height.toFloat())
    canvas.drawRoundRect(rect, radius, radius, paint)
  }
}

private class ThermalZonesPanel(private val ui: Ui) {
  val view: LinearLayout = ui.row(16f, center = false)
  private val divider = View(ui.context).also { line -> ui.bind(line) { line.setBackgroundColor(it["border-subtle"]) } }
  private val rows = ui.column(8f).apply { gravity = Gravity.CENTER_VERTICAL }

  init {
    view.addView(divider, ui.linear(ui.px(1), ui.match()))
    view.addView(rows, ui.linear(ui.px(320), ui.match()))
  }

  fun show(zones: List<ThermalZone>) {
    val shown = zones.take(6)
    view.shown(shown.isNotEmpty())
    rows.removeAllViews()
    for (pair in shown.chunked(2)) {
      val row = ui.row(16f, center = false)
      for (zone in pair) row.addView(zoneCell(zone), ui.linear(0, ui.wrap(), 1f))
      if (pair.size == 1) row.addView(View(ui.context), ui.linear(0, 1, 1f))
      rows.addView(row, ui.linear(ui.match(), ui.wrap()))
    }
  }

  private fun zoneCell(zone: ThermalZone): LinearLayout {
    val tone = ServerText.temperatureTone(zone.peak)
    val valueTone = when (tone) {
      "danger" -> "danger"
      "warning" -> "warning"
      else -> "text"
    }
    return ui.column(4f).apply {
      val head = ui.row(6f)
      head.addView(ui.text(14f, "muted").name().apply { text = zone.name }, ui.linear(0, ui.wrap(), 1f))
      head.addView(ui.text(14f, valueTone, 500, mono = true).apply { text = ServerText.temperature(zone.peak) })
      addView(head, ui.linear(ui.match(), ui.wrap()))
      addView(ThermalBarView(ui, zone.peak), ui.linear(ui.match(), ui.px(6)))
      zone.detail?.let { detail ->
        addView(ui.text(12f, "dim").name().apply { text = detail }, ui.linear(ui.match(), ui.wrap()))
      }
    }
  }
}

private class Swatch(private val ui: Ui, private val token: String) : View(ui.context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)

  override fun onDraw(canvas: Canvas) {
    paint.color = ui.tokens[token]
    canvas.drawCircle(width / 2f, height / 2f, minOf(width, height) / 2f, paint)
  }
}

private class ChartCard(private val ui: Ui, title: String, side: View? = null) {
  val view: LinearLayout = ui.column(8f)
  private val now = ui.text(18f, "text", 500)
  private val legend = ui.row(10f)
  private val chart = LineChartView(ui)
  private val top = ui.text(14f, "dim")
  private val mid = ui.text(14f, "dim")
  private val first = ui.text(14f, "dim")
  private val last = ui.text(14f, "dim")

  init {
    ui.surface(view, "panel", 16f, "border-subtle")
    view.pad(ui, 20f, 16f)
    view.contentDescription = title
    val head = ui.row(12f)
    head.addView(ui.text(18f, "muted", 600).apply { text = title })
    head.addView(now, ui.linear(0, ui.wrap(), 1f))
    head.addView(legend)
    view.addView(head, ui.linear(ui.match(), ui.wrap()))
    val plotColumn = ui.column(6f)
    val plot = ui.row(8f, center = false)
    val axis = ui.column()
    axis.addView(top.apply { gravity = Gravity.END }, ui.linear(ui.px(72), ui.wrap()))
    axis.addView(View(ui.context), ui.linear(0, 0, 1f))
    axis.addView(mid.apply { gravity = Gravity.END }, ui.linear(ui.px(72), ui.wrap()))
    axis.addView(View(ui.context), ui.linear(0, 0, 1f))
    axis.addView(ui.text(14f, "dim").apply { text = "0"; gravity = Gravity.END }, ui.linear(ui.px(72), ui.wrap()))
    plot.addView(axis, ui.linear(ui.px(72), ui.match()))
    plot.addView(chart, ui.linear(0, ui.match(), 1f))
    plotColumn.addView(plot, ui.linear(ui.match(), 0, 1f))
    val times = ui.row()
    times.addView(first, ui.linear(0, ui.wrap(), 1f))
    times.addView(last)
    plotColumn.addView(times, LinearLayout.LayoutParams(ui.match(), ui.wrap()).apply { leftMargin = ui.px(80) })
    if (side != null) {
      val split = ui.row(20f, center = false)
      split.addView(plotColumn, ui.linear(0, ui.match(), 1f))
      split.addView(side, ui.linear(ui.wrap(), ui.match()))
      view.addView(split, ui.linear(ui.match(), 0, 1f))
    } else {
      view.addView(plotColumn, ui.linear(ui.match(), 0, 1f))
    }
  }

  fun show(
    reading: String?,
    lines: List<Triple<String, String, List<Double>>>,
    max: Double,
    format: (Double) -> String,
    at: List<Long>,
    formats: Formats,
    thermal: Boolean = false,
    nowTone: String = "text",
  ) {
    now.say(reading)
    now.setTextColor(ui.tokens[nowTone])
    legend.removeAllViews()
    if (lines.size > 1) for ((name, token, values) in lines) {
      val item = ui.row(5f)
      item.addView(Swatch(ui, token), ui.linear(ui.px(10), ui.px(10)))
      item.addView(ui.text(15f, "muted").apply { text = "$name ${format(values.lastOrNull() ?: 0.0)}" })
      legend.addView(item)
    }
    chart.show(lines.map { it.second to it.third }, max, thermal)
    top.say(format(max))
    mid.say(format(max / 2))
    first.say(at.firstOrNull()?.let(formats::clockWithPeriod))
    last.say(at.lastOrNull()?.let(formats::clockWithPeriod))
  }
}

class ServerDetail(private val ui: Ui, private val store: Store, private val formats: Formats, onBack: () -> Unit) : TabView {
  override val view: LinearLayout = ui.column()
  private val header = DetailHeader(ui, onBack, "Back")
  private val cpu = MeterRow(ui, "CPU")
  private val memory = MeterRow(ui, "Memory")
  private val disk = MeterRow(ui, "Disk")
  private val swap = MeterRow(ui, "Swap")
  private val foot = ui.text(16f, "muted")
  private val cpuChart = ChartCard(ui, "CPU")
  private val memoryChart = ChartCard(ui, "Memory")
  private val networkChart = ChartCard(ui, "Network")
  private val diskChart = ChartCard(ui, "Disk I/O")
  private val thermalZones = ThermalZonesPanel(ui)
  private val tempChart = ChartCard(ui, "Temperature", side = thermalZones.view)
  private val tempRow = ui.row(16f, center = false)
  private val body = ui.row(16f, center = false)
  private val empty = ui.text(18f, "muted", lines = 0)
  private var id: String? = null

  init {
    view.addView(header.view, ui.linear(ui.match(), ui.px(104)))
    body.pad(ui, 32f, 0f, 32f, 24f)
    val now = ui.column(10f)
    ui.surface(now, "panel", 16f, "border-subtle")
    now.pad(ui, 20f)
    now.contentDescription = "Now"
    now.addView(ui.text(18f, "muted", 600).apply { text = "Now" })
    for (meter in listOf(cpu, memory, disk, swap)) now.addView(meter.view, ui.linear(ui.match(), ui.wrap()))
    now.addView(View(ui.context), ui.linear(0, 0, 1f))
    now.addView(foot)
    body.addView(now, ui.linear(ui.px(380), ui.match()))
    val charts = ui.column(16f)
    for (pair in listOf(cpuChart to memoryChart, networkChart to diskChart)) {
      val row = ui.row(16f, center = false)
      row.addView(pair.first.view, ui.linear(0, ui.match(), 1f))
      row.addView(pair.second.view, ui.linear(0, ui.match(), 1f))
      charts.addView(row, ui.linear(ui.match(), 0, 1f))
    }
    tempRow.addView(tempChart.view, ui.linear(0, ui.match(), 1f))
    charts.addView(tempRow, ui.linear(ui.match(), 0, 1f))
    body.addView(charts, ui.linear(0, ui.match(), 1f))
    view.addView(body, ui.linear(ui.match(), 0, 1f))
    empty.text = FrameCopy.SERVER_GONE
    empty.pad(ui, 32f, 0f)
    view.addView(empty, ui.linear(ui.match(), ui.wrap()))
  }

  fun open(id: String) {
    this.id = id
  }

  fun backTo(tab: String) {
    header.back.contentDescription = "Back to $tab"
  }

  override fun render(now: Long) {
    val server = store.servers?.systems?.firstOrNull { it.id == id }
    body.shown(server != null)
    empty.shown(server == null)
    header.title.say(server?.name ?: "Server")
    header.subtitle.say(server?.let { listOfNotNull(ServerText.status(it), it.os).joinToString(" · ") })
    server?.let(::show)
  }

  private fun show(server: Server) {
    cpu.show(server.cpu, listOfNotNull(server.cores?.let { "$it cores" }, server.load?.let { "load ${"%.1f".format(it)}" }).joinToString(" · "))
    memory.show(server.memoryPercent, server.memory?.let(ServerText::usage))
    disk.show(server.diskPercent, server.disk?.let(ServerText::usage))
    val swapped = server.swap?.takeIf { it.total > 0 }
    swap.view.shown(swapped != null)
    swapped?.let { swap.show(it.used / it.total * 100, ServerText.usage(it)) }
    foot.say(ServerText.foot(server))
    val h = server.history
    cpuChart.show(ServerText.percent(server.cpu), listOf(Triple("CPU", "series-first", h.cpu)), 100.0, ServerText::percent, h.at, formats)
    memoryChart.show(
      server.memory?.let(ServerText::usage),
      listOf(Triple("Memory", "series-first", h.memory)),
      server.memory?.total ?: ServerText.niceBytes(h.memory.maxOrNull() ?: 0.0),
      ServerText::bytes,
      h.at,
      formats,
    )
    networkChart.show(
      null,
      listOf(Triple("Received", "series-first", h.recv), Triple("Sent", "series-second", h.sent)),
      ServerText.niceBytes(maxOf(h.recv.maxOrNull() ?: 0.0, h.sent.maxOrNull() ?: 0.0)),
      ServerText::rate,
      h.at,
      formats,
    )
    diskChart.show(
      null,
      listOf(Triple("Read", "series-first", h.read), Triple("Write", "series-second", h.write)),
      ServerText.niceBytes(maxOf(h.read.maxOrNull() ?: 0.0, h.write.maxOrNull() ?: 0.0)),
      ServerText::rate,
      h.at,
      formats,
    )
    val hasTemp = h.temperature.isNotEmpty()
    tempRow.shown(hasTemp)
    if (hasTemp) {
      val current = server.temperature ?: h.temperature.lastOrNull() ?: 0.0
      val tone = when (ServerText.temperatureTone(current)) {
        "danger" -> "danger"
        "warning" -> "warning"
        else -> "text"
      }
      thermalZones.show(ServerText.summarizeTemperatures(server.temperatures).zones)
      tempChart.show(
        ServerText.temperature(current),
        listOf(Triple("Temperature", "series-first", h.temperature)),
        ServerText.temperatureCeiling(h.temperature),
        ServerText::temperature,
        h.at,
        formats,
        thermal = true,
        nowTone = tone,
      )
    }
  }
}
