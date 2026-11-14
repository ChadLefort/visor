package com.visor.frame.ui

import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import com.visor.frame.data.Forecast
import com.visor.frame.data.ForecastDay
import com.visor.frame.data.ForecastHour
import com.visor.frame.data.Store
import com.visor.frame.data.WeatherNow
import com.visor.frame.logic.Formats
import com.visor.frame.logic.WeatherText

/**
 * The full weather a weather card opens, as the web frame lays it out: now and the readings Home
 * Assistant gives in a 380 px column at the left, the next twelve hours and the week at the right.
 */
class WeatherDetail(private val ui: Ui, private val store: Store, private val formats: Formats, onBack: () -> Unit) : TabView {
  override val view: LinearLayout = ui.column()
  private val header = DetailHeader(ui, onBack, "Back to Weather")
  private val nowCard = ui.column()
  private val nowIcon = ui.weatherIcon("cloudy", 40f, "panel")
  private val temp = ui.text(96f, "text", 300)
  private val condition = ui.text(22f, "text")
  private val feels = ui.text(17f, "muted")
  private val range = ui.text(17f, "muted")
  private val tiles = ui.column(12f)
  private val hoursTitle = ui.text(18f, "muted", 600)
  private val hours = ui.row()
  private val sun = ui.row(24f)
  private val days = ui.column()
  private val empty = ui.text(18f, "muted", lines = 0)
  private val body = ui.row(16f, center = false)
  private var shown: Any? = null

  init {
    view.addView(header.view, ui.linear(ui.match(), ui.px(104)))
    header.title.text = "Weather"
    body.pad(ui, 32f, 0f, 32f, 24f)
    val left = ui.column(16f)
    left.addView(buildNow(), ui.linear(ui.match(), ui.px(PANEL)))
    left.addView(tiles, ui.linear(ui.match(), 0, 1f))
    body.addView(left, ui.linear(ui.px(380), ui.match()))
    val right = ui.column(16f)
    right.addView(buildHours(), ui.linear(ui.match(), ui.px(PANEL)))
    right.addView(buildDays(), ui.linear(ui.match(), 0, 1f))
    body.addView(right, ui.linear(0, ui.match(), 1f))
    view.addView(body, ui.linear(ui.match(), 0, 1f))
    empty.text = "No weather yet. It shows here once Home Assistant has a weather entity."
    empty.pad(ui, 32f, 0f)
    view.addView(empty, ui.linear(ui.match(), ui.wrap()))
  }

  private fun buildNow(): View {
    ui.surface(nowCard, "panel", 16f, "border-subtle")
    nowCard.pad(ui, 28f, 24f, 28f, 24f)
    val head = ui.row()
    head.addView(ui.text(18f, "muted", 600).apply { text = "Now" }, ui.linear(0, ui.wrap(), 1f))
    head.addView(nowIcon)
    nowCard.addView(head)
    nowCard.addView(View(ui.context), ui.linear(0, 0, 1f))
    temp.letterSpacing = -0.04f
    temp.contentDescription = "Temperature now"
    nowCard.addView(temp)
    nowCard.addView(condition, LinearLayout.LayoutParams(ui.wrap(), ui.wrap()).apply { topMargin = ui.px(8) })
    nowCard.addView(View(ui.context), ui.linear(0, 0, 1f))
    val foot = ui.row()
    foot.addView(feels, ui.linear(0, ui.wrap(), 1f))
    foot.addView(range)
    nowCard.addView(foot)
    return nowCard
  }

  private fun buildHours(): View {
    val card = ui.column()
    ui.surface(card, "panel", 16f, "border-subtle")
    card.pad(ui, 24f, 22f, 24f, 22f)
    card.addView(hoursTitle)
    card.addView(hours, LinearLayout.LayoutParams(ui.match(), ui.wrap()).apply { topMargin = ui.px(26) })
    card.addView(View(ui.context), ui.linear(0, 0, 1f))
    card.addView(sun)
    return card
  }

  private fun buildDays(): View {
    val card = ui.column()
    ui.surface(card, "panel", 16f, "border-subtle")
    card.pad(ui, 24f, 20f, 24f, 16f)
    card.addView(ui.text(18f, "muted", 600).apply { text = "Next 7 days" }, LinearLayout.LayoutParams(ui.wrap(), ui.wrap()).apply { bottomMargin = ui.px(8) })
    card.addView(days, ui.linear(ui.match(), ui.wrap()))
    return card
  }

  fun backTo(tab: String) {
    header.back.contentDescription = "Back to $tab"
  }

  override fun render(now: Long) {
    val forecast = store.weather?.takeIf { it.now != null || it.hourly.isNotEmpty() || it.daily.isNotEmpty() }
    body.shown(forecast != null)
    empty.shown(forecast == null)
    val current = forecast?.now
    header.subtitle.say(current?.let { listOfNotNull(WeatherText.label(it.condition), it.high?.let { h -> "high ${Formats.degrees(h)}" }, it.low?.let { l -> "low ${Formats.degrees(l)}" }).joinToString(", ") })
    if (forecast == null) return
    val key = listOf(forecast, formats.hour(now), ui.tokens)
    if (key == shown) return
    shown = key
    renderNow(current)
    renderTiles(current)
    renderHours(forecast, forecast.hourly.filter { it.at + HOUR > now }.take(HOURS))
    renderDays(forecast.daily, now)
  }

  private fun renderNow(current: WeatherNow?) {
    nowCard.shown(current != null)
    current ?: return
    ui.weather(nowIcon, current.condition, "panel")
    temp.say(Formats.degrees(current.temperature))
    condition.say(WeatherText.label(current.condition))
    feels.say(current.apparent?.let { "Feels like ${Formats.degrees(it)}" })
    range.say(WeatherText.range(current.high, current.low))
  }

  /** Two to a row, three rows, each only when Home Assistant reports it. */
  private fun renderTiles(current: WeatherNow?) {
    tiles.removeAllViews()
    for (part in WeatherText.details(current).take(6).chunked(2)) {
      val row = ui.row(12f, center = false)
      for ((icon, label, value) in part) row.addView(tile(icon, label, value), ui.linear(0, ui.match(), 1f))
      if (part.size < 2) row.addView(View(ui.context), ui.linear(0, 0, 1f))
      tiles.addView(row, ui.linear(ui.match(), 0, 1f))
    }
    repeat(3 - tiles.childCount) { tiles.addView(View(ui.context), ui.linear(ui.match(), 0, 1f)) }
  }

  private fun tile(icon: String, label: String, value: String): View {
    val tile = ui.column()
    ui.surface(tile, "panel-dark", 14f)
    tile.pad(ui, 16f, 14f)
    val top = ui.row(8f)
    top.addView(ui.icon(icon, 18f, "muted"))
    top.addView(ui.text(15f, "muted").apply { text = label })
    tile.addView(top)
    tile.addView(View(ui.context), ui.linear(0, 0, 1f))
    tile.addView(ui.text(24f, "text", 500).apply { text = value })
    tile.contentDescription = "$label $value"
    return tile
  }

  private fun renderHours(forecast: Forecast, list: List<ForecastHour>) {
    hoursTitle.say("Next ${if (list.isEmpty()) HOURS else list.size} hours")
    hours.removeAllViews()
    list.forEachIndexed { index, hour ->
      val column = ui.column(10f).apply { gravity = Gravity.CENTER_HORIZONTAL }
      column.addView(ui.text(15f, if (index == 0) "text" else "muted", if (index == 0) 500 else 400).apply {
        text = if (index == 0) "Now" else formats.hour(hour.at)
      })
      column.addView(ui.weatherIcon(hour.condition, 28f, "panel"))
      column.addView(ui.text(20f, "text", 500).apply { text = Formats.degrees(hour.temperature) })
      val chance = hour.precipitation
      column.addView(ui.text(14f, if ((chance ?: 0.0) >= 10) "cyan" else "dim").apply { text = chance?.let(WeatherText::percent) ?: "" })
      hours.addView(column, ui.linear(0, ui.wrap(), 1f))
    }
    sun.removeAllViews()
    forecast.sunrise?.let { sun.addView(ui.text(15f, "muted").apply { text = "Sunrise ${formats.clockWithPeriod(it)}" }) }
    forecast.sunset?.let { sun.addView(ui.text(15f, "muted").apply { text = "Sunset ${formats.clockWithPeriod(it)}" }) }
    sun.shown(sun.childCount > 0)
  }

  /** Each day: name, sky, rain chance, low, its range on one bar for the week (one neutral fill), high. */
  private fun renderDays(list: List<ForecastDay>, now: Long) {
    days.removeAllViews()
    val week = WeatherText.weekRange(list) ?: return
    val today = formats.dateKey(now)
    for (day in list) {
      val row = ui.row(16f)
      row.addView(ui.text(18f).apply { text = if (day.date == today) "Today" else formats.fromKey(day.date)?.let(formats::shortWeekday) ?: day.date }, ui.linear(ui.px(64), ui.wrap()))
      row.addView(ui.weatherIcon(day.condition, 26f, "panel"), ui.linear(ui.px(26), ui.px(26)))
      val chance = day.precipitation
      row.addView(ui.text(15f, if ((chance ?: 0.0) >= 10) "cyan" else "dim").apply {
        text = chance?.let(WeatherText::percent) ?: ""
        gravity = Gravity.END
      }, ui.linear(ui.px(44), ui.wrap()))
      row.addView(ui.text(18f, "muted").apply {
        text = day.low?.let(Formats::degrees) ?: ""
        gravity = Gravity.END
      }, ui.linear(ui.px(40), ui.wrap()))
      val bar = BarView(ui.context, ui.pxf(8f))
      ui.bind(bar) { t ->
        bar.track = t["border-subtle"]
        bar.fill = t["muted"]
        bar.dot = t["text"]
        bar.dotRing = t["panel"]
        bar.invalidate()
      }
      bar.set(WeatherText.share(day.low ?: day.high, week), WeatherText.share(day.high, week))
      row.addView(bar, ui.linear(0, ui.px(20), 1f))
      row.addView(ui.text(18f, "text", 500).apply { text = Formats.degrees(day.high) }, ui.linear(ui.px(40), ui.wrap()))
      row.contentDescription = WeatherText.label(day.condition)
      days.addView(row, ui.linear(ui.match(), ui.px(40)))
    }
  }

  private companion object {
    const val HOURS = 12
    const val HOUR = 3_600_000L
    /** The top row's cards: now, and the next hours. */
    const val PANEL = 296
  }
}
