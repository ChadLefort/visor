package com.visor.frame.ui

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Matrix
import android.graphics.Path
import android.graphics.RectF
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import com.visor.frame.data.Card as LayoutCard
import com.visor.frame.data.WeatherNow
import com.visor.frame.generated.FrameWeather
import com.visor.frame.logic.CardSizes
import com.visor.frame.logic.Formats
import com.visor.frame.logic.WeatherText
import com.visor.frame.theme.Tokens

/**
 * The sky behind the weather's big temperature, from `FRAME_BACKDROP_ART`: its color across the
 * view, rounded at the card's top corners (and its bottom ones when it's the whole card), and its
 * flat shapes scaled to the view's height and kept to its right, clear of the words on it.
 * The paths are made when the backdrop or the size changes and drawn as they are; nothing moves.
 * Over the photos its card paints the sky instead, as see-through as the owner's panels, and this
 * draws only the shapes (`paintSky` false).
 */
class BackdropView(
  context: Context,
  private val radius: Float,
  private val roundBottom: Boolean = false,
  private val paintSky: Boolean = true,
) : View(context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    strokeCap = Paint.Cap.ROUND
    strokeJoin = Paint.Join.ROUND
  }
  private val sky = Path()
  private var art: FrameWeather.Art? = null
  private var key: String? = null
  private var shapes: List<Pair<Path, FrameWeather.Shape>> = emptyList()
  private var scale = 1f

  /** How much of the view's left the shapes keep clear of: the words on the sky and a margin. */
  var clear = 0f
    set(value) {
      if (field == value) return
      field = value
      build()
      invalidate()
    }

  /** The sky's color, once a backdrop is set. */
  val skyColor: Int? get() = art?.sky

  fun set(backdrop: String) {
    if (backdrop == key) return
    key = backdrop
    art = FrameWeather.ART[backdrop] ?: FrameWeather.ART.getValue("cloudy")
    contentDescription = backdrop
    build()
    invalidate()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) = build()

  private val bottom get() = if (roundBottom) radius else 0f

  private fun build() {
    val art = art ?: return
    if (width == 0 || height == 0) return
    sky.reset()
    sky.addRoundRect(RectF(0f, 0f, width.toFloat(), height.toFloat()), floatArrayOf(radius, radius, radius, radius, bottom, bottom, bottom, bottom), Path.Direction.CW)
    // As tall as the sky, unless that would reach the temperature: the shapes start about 86 in on the board's box.
    scale = minOf(height / FrameWeather.HEIGHT, (width - clear).coerceAtLeast(0f) / (FrameWeather.WIDTH - ART_LEFT))
    val place = Matrix().apply {
      setScale(scale, scale)
      postTranslate(width - FrameWeather.WIDTH * scale, 0f)
    }
    shapes = art.shapes.map { shape -> AndroidPathSink().also { SvgPath.draw(shape.d, it) }.path.apply { transform(place) } to shape }
  }

  override fun onDraw(canvas: Canvas) {
    val art = art ?: return
    if (paintSky) {
      paint.style = Paint.Style.FILL
      paint.color = art.sky
      canvas.drawPath(sky, paint)
    }
    canvas.save()
    canvas.clipPath(sky)
    for ((path, shape) in shapes) {
      shape.fill?.let {
        paint.style = Paint.Style.FILL
        paint.color = it
        canvas.drawPath(path, paint)
      }
      shape.stroke?.let {
        paint.style = Paint.Style.STROKE
        paint.color = it
        paint.strokeWidth = shape.strokeWidth * scale
        canvas.drawPath(path, paint)
      }
    }
    canvas.restore()
  }

  private companion object {
    /** Where the board's shapes begin on its 296 px wide box, ground aside. */
    const val ART_LEFT = 86f
  }
}

/**
 * The weather now, at the brief's three sizes. Small, its colored icon and the temperature. Medium
 * and large, on the condition's sky ([BackdropView]) as the full weather's Now card lays it out:
 * the Now label, the temperature and condition, rain to come, then what it feels like and the
 * day's range. A medium card is all sky; a large one gives the sky 45% and its readings the rest,
 * two to a row when it's wide enough, hairlines between the rows and no box around each.
 */
class WeatherNowCard(private val deps: CardDeps, card: LayoutCard, private val idle: Boolean) : CardView {
  private val ui = deps.ui
  private val size = CardSizes.weatherNow(card.w, card.h)
  private val small = size == CardSizes.WeatherNow.SMALL
  private val large = size == CardSizes.WeatherNow.LARGE
  private val surface = if (idle) "bg-solid" else "panel"
  private val panel = ui.column()
  private val top = ui.row(10f)
  private val icon = ui.weatherIcon("cloudy", 40f, surface)
  private val temp = ui.text(if (small) 40f else 96f, "text", 300)
  private val sky = ui.layer()
  private val backdrop = BackdropView(ui.context, ui.pxf(if (idle) OVER_PHOTO_RADIUS else 16f), roundBottom = !large, paintSky = !idle)
  private val words = ui.column()
  private val label = ui.text(18f, "text", 600)
  private val condition = ui.text(22f, "text", lines = 0)
  private val rain = ui.text(18f, "text", lines = 0)
  private val foot = ui.row()
  private val feels = ui.text(17f, "text")
  private val range = ui.text(17f, "text")
  private val readings = ui.column()
  private val empty = ui.text(17f, "muted", lines = 0)
  private var current: WeatherNow? = null
  private var shown: Any? = null
  private var width = 0
  private var height = 0
  override val view: View get() = panel

  init {
    // Over the photos the sky is the panel; under a large card's sky the readings sit on its ground.
    if (!idle) ui.surface(panel, "panel", 16f, "border-subtle") else if (small) deps.overPhoto(panel)
    temp.letterSpacing = -4f / 144f
    temp.contentDescription = "Temperature now"
    if (small) {
      panel.pad(ui, 18f)
      top.addView(icon)
      top.addView(temp)
      panel.addView(top)
    } else {
      // On the sky the words are the board's light ones, whatever the theme: every sky is dark.
      for ((text, color) in listOf(label to SKY_MUTED, temp to SKY_TEXT, condition to SKY_TEXT, rain to SKY_RAIN, feels to SKY_MUTED, range to SKY_MUTED)) {
        text.setTag(com.visor.frame.R.id.theme_binding, null)
        text.setTextColor(color)
      }
      label.text = "Now"
      sky.addView(backdrop, ui.frame(ui.match(), ui.match()))
      words.addView(label)
      words.addView(View(ui.context), ui.linear(0, 0, 1f))
      words.addView(temp)
      words.addView(condition, LinearLayout.LayoutParams(ui.wrap(), ui.wrap()).apply { topMargin = ui.px(6) })
      words.addView(rain, LinearLayout.LayoutParams(ui.wrap(), ui.wrap()).apply { topMargin = ui.px(2) })
      words.addView(View(ui.context), ui.linear(0, 0, 1f))
      foot.addView(feels)
      foot.addView(range)
      words.addView(foot)
      sky.addView(words, ui.frame(ui.match(), ui.match()))
      panel.addView(sky, if (large) ui.linear(ui.match(), 0) else ui.linear(ui.match(), 0, 1f))
      if (large) panel.addView(readings, ui.linear(ui.match(), 0, 1f))
      if (large && idle) {
        val r = ui.pxf(OVER_PHOTO_RADIUS)
        ui.bind(readings) {
          readings.background = android.graphics.drawable.GradientDrawable().apply {
            setColor(Tokens.withAlpha(it["bg-solid"], deps.panel.alpha))
            cornerRadii = floatArrayOf(0f, 0f, 0f, 0f, r, r, r, r)
          }
        }
      }
    }
    empty.text = "Home Assistant hasn't sent the weather yet."
    empty.pad(ui, if (small) 0f else 20f)
    panel.addView(empty)
    if (!idle) deps.opensWeather(panel)
  }

  override fun fit(width: Int, height: Int) {
    this.width = width
    this.height = height
    bind(System.currentTimeMillis())
  }

  override fun bind(now: Long) {
    val forecast = deps.store.weather
    val current = forecast?.now ?: deps.store.today?.weather?.let {
      WeatherNow(it.temperature, it.unit, it.condition, it.high, it.low, null, null, null, null, null, null)
    }
    this.current = current
    empty.shown(current == null)
    top.shown(current != null)
    sky.shown(current != null)
    readings.shown(current != null)
    view.shown(current != null || !idle)
    if (current == null) return
    ui.weather(icon, current.condition, surface)
    temp.say(Formats.degrees(current.temperature))
    if (small) {
      if (width > 0) sizeSmall()
      return
    }
    backdrop.set(WeatherText.backdrop(current.condition, WeatherText.night(forecast, now)))
    if (idle) paintIdleSky()
    condition.say(WeatherText.label(current.condition))
    val today = forecast?.daily?.firstOrNull()
    feels.say(current.apparent?.let { "Feels like ${Formats.degrees(it)}" })
    range.say(WeatherText.range(current.high ?: today?.high, current.low ?: today?.low))
    // 20 px between the two, none when the range stands alone.
    range.layoutParams = (range.layoutParams as LinearLayout.LayoutParams).apply { marginStart = if (current.apparent != null) ui.px(20) else 0 }
    rain.say(forecast?.let { WeatherText.rainHint(it.hourly, now, deps.formats) })
    if (width > 0) sizeSky()
  }

  /** Over the photos, the sky as the ground of its words, as see-through as the owner's panels. */
  private fun paintIdleSky() {
    val color = backdrop.skyColor ?: return
    val r = ui.pxf(OVER_PHOTO_RADIUS)
    val bottom = if (large) 0f else r
    sky.background = android.graphics.drawable.GradientDrawable().apply {
      setColor(Tokens.withAlpha(color, deps.panel.alpha))
      cornerRadii = floatArrayOf(r, r, r, r, bottom, bottom, bottom, bottom)
    }
  }

  /** Small: the temperature as big as the card allows, 28 to 72 px, its icon 0.85 of it. */
  private fun sizeSmall() {
    val inner = width - panel.paddingLeft - panel.paddingRight
    val room = height - panel.paddingTop - panel.paddingBottom
    val gap = (top.dividerDrawable?.intrinsicWidth ?: 0).toFloat()
    val perText = temp.widthOf(temp.text) / temp.textSize / FILL
    val size = minOf(room / LINE, (inner - gap) / (0.85f + perText)).coerceIn(ui.textPx(28f), ui.textPx(72f))
    temp.sizePx(size)
    icon.size = size * 0.85f
  }

  /**
   * Medium and large: the sky is the whole card, or 45% of a large one. On it the condition and the
   * foot always show; the Now label and the rain hint when a 72 px temperature still fits with
   * them; and the temperature as much of the sky's left half as the rest allows, 28 to 144 px.
   */
  private fun sizeSky() {
    val band = if (large) (height * 0.45f).toInt() else height
    if (large) sky.layoutParams = (sky.layoutParams as LinearLayout.LayoutParams).apply { this.height = band }
    val pad = (minOf(width, height) * 0.06f).coerceIn(ui.pxf(16f), ui.pxf(32f)).toInt()
    words.setPadding(pad, pad, pad, pad)
    val least = ui.textPx(72f) * LINE
    var room = (band - 2 * pad - condition.lineHeight() - ui.px(6) - feels.lineHeight() - ui.px(8)).toFloat()
    val labelRoom = label.lineHeight() + ui.px(8)
    val labelFits = room - labelRoom >= least
    label.shown(labelFits)
    if (labelFits) room -= labelRoom
    val rainRoom = rain.lineHeight() + ui.px(2)
    if (rain.text.isNotEmpty() && room - rainRoom >= least) room -= rainRoom else rain.shown(false)
    val perText = temp.widthOf(temp.text) / temp.textSize / FILL
    temp.sizePx(minOf(room / LINE, width * 0.5f / perText).coerceIn(ui.textPx(28f), ui.textPx(144f)))
    // The shapes keep to the sky's top right, clear of the temperature and condition; the foot sits under them.
    backdrop.clear = pad + maxOf(temp.widthOf(temp.text), condition.widthOf(condition.text)) + ui.px(16)
    if (large) renderReadings(height - band - pad, pad)
  }

  /** As many rows of readings as fit at 72 px, two to a row from 360 px across, at most six. */
  private fun renderReadings(room: Int, pad: Int) {
    val current = current ?: return
    val perRow = if (width - 2 * pad >= ui.px(360)) 2 else 1
    val list = WeatherText.details(current).take(minOf(6, (room / ui.px(72)).coerceAtLeast(0) * perRow))
    val key = listOf(list, perRow, pad, ui.tokens)
    if (key == shown) return
    shown = key
    readings.removeAllViews()
    readings.setPadding(pad, 0, pad, pad / 2)
    list.chunked(perRow).forEachIndexed { index, part ->
      val row = ui.row(24f, center = false)
      for ((icon, label, value) in part) row.addView(reading(icon, label, value, ruled = index > 0), ui.linear(0, ui.match(), 1f))
      if (part.size < perRow) row.addView(View(ui.context), ui.linear(0, 0, 1f))
      readings.addView(row, ui.linear(ui.match(), 0, 1f))
    }
  }

  /** One reading: its icon and what it is over its value, under a hairline past the first row. */
  private fun reading(icon: String, label: String, value: String, ruled: Boolean): View {
    val cell = ui.column()
    if (ruled) cell.addView(View(ui.context).also { line -> ui.bind(line) { line.setBackgroundColor(it["border-subtle"]) } }, ui.linear(ui.match(), ui.px(1)))
    cell.addView(View(ui.context), ui.linear(0, 0, 1f))
    val top = ui.row(8f)
    top.addView(ui.icon(icon, 18f, "muted"))
    top.addView(ui.text(15f, "muted").apply { text = label })
    cell.addView(top)
    cell.addView(ui.text(24f, "text", 500).apply { text = value }, LinearLayout.LayoutParams(ui.match(), ui.wrap()).apply { topMargin = ui.px(4) })
    cell.addView(View(ui.context), ui.linear(0, 0, 1f))
    cell.contentDescription = "$label $value"
    return cell
  }

  private companion object {
    /** The board's words on a sky: the temperature and condition, the rest, and rain. */
    const val SKY_TEXT = 0xfff4f5f7.toInt()
    const val SKY_MUTED = 0xffe2e5ea.toInt()
    const val SKY_RAIN = 0xff9cdcfd.toInt()
  }
}

/** A weather card's whole face opens the full weather, coming back to the card's tab. */
internal fun CardDeps.opensWeather(view: View) {
  view.isClickable = true
  view.setOnClickListener { onScreen(Screen(detail = Detail(DetailKind.WEATHER, "now"))) }
}

/**
 * The next hours, one a column up to twelve: its time, sky, temperature and chance of rain, as the
 * full weather lays them out, midway between the title and sunrise and sunset. The temperatures
 * always show; the icons, times, rain chances and the sun's line follow as room allows, and a card
 * too short for them all tightens first.
 */
class HourlyCard(private val deps: CardDeps, card: LayoutCard, cell: Int) : CardView {
  private val ui = deps.ui
  private val hours = CardSizes.hours(card.w, cell)
  private val frame = Card(ui, "Next $hours hours")
  private val columns = ui.row(0f, center = false)
  private val sun = ui.row(24f)
  private var parts = Parts()
  private var shown: Any? = null
  // Measures lines of text for fitting, at each size in turn, rather than a new view for each.
  private val probe = ui.text(15f)
  override val view: View get() = frame.view

  /** What fits under the title besides the temperatures, and whether they're tightened. */
  private data class Parts(
    val icons: Boolean = true,
    val times: Boolean = true,
    val chances: Boolean = true,
    val sun: Boolean = true,
    val stacked: Boolean = false,
    val compact: Boolean = false,
  )

  override fun retitle(title: String?, icon: String?) = frame.retitle(title, icon)

  init {
    frame.view.pad(ui, 20f, 18f, 20f, 16f)
    frame.view.addView(View(ui.context), ui.linear(0, 0, 1f))
    frame.view.addView(columns, ui.linear(ui.match(), ui.wrap()))
    frame.view.addView(View(ui.context), ui.linear(0, 0, 1f))
    frame.view.addView(sun, ui.linear(ui.match(), ui.wrap()))
    deps.opensWeather(frame.view)
  }

  /**
   * The temperatures always fit; then the icons, the times, the rain chances and the sun's line, as
   * room allows. A card too short for the times over them tightens to 24 px icons and 17 px
   * temperatures 4 px apart, as two rows high does on the web frame. Sunrise goes over sunset when
   * they don't fit side by side.
   */
  override fun fit(width: Int, height: Int) {
    val inner = width - frame.view.paddingLeft - frame.view.paddingRight
    // Under the title, less the card's 4 px gaps around the two spacers and the columns.
    val free = height - frame.view.paddingTop - frame.view.paddingBottom - (frame.heading?.naturalHeight(inner) ?: 0) - ui.px(16)
    fun line(size: Float) = probe.apply { sizePx(ui.textPx(size)) }.lineHeight().toFloat()
    val time = line(15f)
    val compact = free < ui.px(28 + 8 + 8) + line(20f) + time
    val gap = ui.px(if (compact) 4 else 8)
    var room = free - line(if (compact) 17f else 20f)
    fun fits(tall: Float) = (room >= tall).also { if (it) room -= tall }
    val icons = fits(ui.px(if (compact) 24 else 28) + gap.toFloat())
    val times = fits(time + gap)
    val chances = fits(line(14f) + gap)
    val stacked = probe.apply { sizePx(ui.textPx(15f)) }.widthOf("Sunrise 12:00 AM") * 2 + ui.px(24) > inner
    val sunFits = fits(line(15f) * (if (stacked) 2 else 1) + ui.px(12))
    parts = Parts(icons, times, chances, sunFits, stacked, compact)
    bind(System.currentTimeMillis())
  }

  override fun bind(now: Long) {
    val forecast = deps.store.weather
    val list = forecast?.let { WeatherText.nextHours(it, now) }?.take(hours) ?: emptyList()
    val chances = parts.chances && list.any { it.precipitation != null }
    val key = listOf(list, parts, forecast?.sunrise, forecast?.sunset, ui.tokens)
    if (key == shown) return
    shown = key
    columns.removeAllViews()
    list.forEachIndexed { index, hour ->
      val column = ui.column(if (parts.compact) 4f else 8f).apply { gravity = Gravity.CENTER_HORIZONTAL }
      if (parts.times) column.addView(ui.text(15f, if (index == 0) "text" else "muted", if (index == 0) 500 else 400).apply {
        text = if (index == 0) "Now" else deps.formats.hour(hour.at)
      })
      if (parts.icons) column.addView(ui.weatherIcon(hour.condition, if (parts.compact) 24f else 28f, "panel"))
      column.addView(ui.text(if (parts.compact) 17f else 20f, "text", 500).apply { text = Formats.degrees(hour.temperature) })
      if (chances) {
        val chance = hour.precipitation
        column.addView(ui.text(14f, if ((chance ?: 0.0) >= 10) "cyan" else "dim", mono = true).apply { text = chance?.let(WeatherText::percent) ?: "" })
      }
      columns.addView(column, ui.linear(0, ui.wrap(), 1f))
    }
    sun.removeAllViews()
    sun.orientation = if (parts.stacked) LinearLayout.VERTICAL else LinearLayout.HORIZONTAL
    if (parts.sun) {
      forecast?.sunrise?.let { sun.addView(ui.text(15f, "muted").apply { text = "Sunrise ${deps.formats.clockWithPeriod(it)}" }) }
      forecast?.sunset?.let { sun.addView(ui.text(15f, "muted").apply { text = "Sunset ${deps.formats.clockWithPeriod(it)}" }) }
    }
    sun.shown(sun.childCount > 0)
  }
}

/** The week, its rows sharing the card's height: day, icon, rain, low, the week's range bar with now on today, high. */
class DailyCard(private val deps: CardDeps) : CardView {
  private val ui = deps.ui
  private val frame = Card(ui, "7 days")

  override fun retitle(title: String?, icon: String?) = frame.retitle(title, icon)

  private val days = FitColumn(ui.context, ui, 0f, spread = true)
  override val view: View get() = frame.view
  // Measures the columns' widths, so they line up down the week.
  private val measure = ui.text(18f, "text", 500)
  private var shown: Any? = null

  init {
    frame.view.pad(ui, 20f, 16f, 20f, 8f)
    frame.view.addView(days, ui.linear(ui.match(), 0, 1f))
    deps.opensWeather(frame.view)
  }

  override fun bind(now: Long) {
    val list = deps.store.weather?.daily
    val todayKey = deps.formats.dateKey(now)
    val current = deps.store.weather?.now?.temperature ?: deps.store.today?.weather?.temperature
    val names = list?.map { day -> if (day.date == todayKey) "Today" else deps.formats.fromKey(day.date)?.let(deps.formats::shortWeekday) ?: day.date }
    val key = listOf(list, todayKey, current, names, ui.tokens)
    if (key == shown) return
    shown = key
    days.removeAllViews()
    if (list == null || names == null) return
    val range = WeatherText.weekRange(list) ?: return
    // The columns line up down the week: each as wide as its widest entry.
    val nameWidth = names.maxOf { measure.widthOf(it) }.toInt() + 1
    val degrees = list.flatMap { listOfNotNull(it.low, it.high) }.maxOfOrNull { measure.widthOf(Formats.degrees(it)) }?.toInt()?.plus(1) ?: 0
    list.forEachIndexed { index, day ->
      if (index > 0) days.addView(View(ui.context).also { line -> ui.bind(line) { line.setBackgroundColor(it["border-subtle"]) } }, ui.linear(ui.match(), ui.px(1)))
      val isToday = day.date == todayKey
      val row = FitRow(ui.context, ui, 12f, nameMin = 40f)
      row.minimumHeight = ui.px(36)
      val name = names[index]
      row.addView(ui.text(18f, "text", if (isToday) 500 else 400).apply { text = name }, ui.linear(nameWidth, ui.wrap()))
      row.addView(ui.weatherIcon(day.condition, 26f, "panel"), ui.linear(ui.px(36), ui.px(26)))
      val chance = day.precipitation
      row.addView(ui.text(14f, if ((chance ?: 0.0) >= 10) "cyan" else "dim", mono = true).optional(3).apply {
        text = chance?.let(WeatherText::percent) ?: ""
      }, ui.linear(ui.px(44), ui.wrap()))
      row.addView(ui.text(18f, "muted").optional(2).apply {
        text = day.low?.let(Formats::degrees) ?: ""
        gravity = Gravity.END
      }, ui.linear(degrees, ui.wrap()))
      val bar = BarView(ui.context, ui.pxf(8f))
      ui.bind(bar) { t ->
        bar.track = t["border-subtle"]
        bar.fill = t["muted"]
        bar.dot = t["text"]
        bar.dotRing = t["panel"]
        bar.invalidate()
      }
      bar.set(WeatherText.share(day.low ?: day.high, range), WeatherText.share(day.high, range), if (isToday && current != null) WeatherText.share(current, range) else null)
      row.addView(bar.optional(1), ui.linear(0, ui.px(20), 1f))
      row.addView(ui.text(18f, "text", 500).apply {
        text = Formats.degrees(day.high)
        gravity = Gravity.END
      }, ui.linear(degrees, ui.wrap()))
      row.contentDescription = "$name, ${WeatherText.label(day.condition)}"
      days.addView(row, ui.linear(ui.match(), 0, 1f).apply { height = 0 })
    }
  }
}
