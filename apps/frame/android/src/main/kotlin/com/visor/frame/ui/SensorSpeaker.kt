package com.visor.frame.ui

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import com.visor.frame.Actions
import com.visor.frame.data.Entity
import com.visor.frame.data.EntityKind
import com.visor.frame.data.HomeCall
import com.visor.frame.data.QueueItem
import com.visor.frame.data.Series
import com.visor.frame.data.Store
import com.visor.frame.logic.Formats
import com.visor.frame.logic.SensorRange
import com.visor.frame.logic.SensorText
import com.visor.frame.logic.SensorView
import com.visor.frame.logic.Speakers
import com.visor.frame.theme.Tokens
import kotlin.math.roundToInt

/**
 * A sensor's readings over its range on a grid of round values: the line over a flat area in the
 * sensor's color, the low and high marked, a dot at now, the values down the left and the times
 * along the foot.
 */
class SensorChart(context: Context, private val ui: Ui, private val formats: Formats) : View(context) {
  private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeJoin = Paint.Join.ROUND
    strokeCap = Paint.Cap.ROUND
  }
  private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
  private val label = Paint(Paint.ANTI_ALIAS_FLAG).apply { typeface = ui.font(400, mono = true) }
  private val path = Path()
  private val area = Path()
  private var points: List<Pair<Long, Double>> = emptyList()
  private var range = SensorRange.DAY
  private var unit: String? = null
  private var now = 0L
  var color = "accent"

  init {
    ui.bind(this) { invalidate() }
  }

  fun set(points: List<Pair<Long, Double>>, range: SensorRange, unit: String?, now: Long, color: String) {
    if (points == this.points && range == this.range && unit == this.unit && now == this.now && color == this.color) return
    this.points = points
    this.range = range
    this.unit = unit
    this.now = now
    this.color = color
    invalidate()
  }

  override fun onDraw(canvas: Canvas) {
    if (points.size < 2) return
    val t = ui.tokens
    val domain = SensorView.domain(points, range, now)
    // The plot inside the panel's padding, the values left of it and the times under it.
    val plot = RectF(ui.pxf(72f), ui.pxf(24f), width - ui.pxf(40f), height - ui.pxf(48f))
    label.textSize = ui.pxf(ui.textSize(13f) / ui.scale)
    label.color = t["dim"]
    fill.color = t["border-subtle"]
    label.textAlign = Paint.Align.RIGHT
    for (tick in domain.ticks) {
      val y = plot.top + SensorView.at(domain.start to tick, domain).second * plot.height()
      canvas.drawRect(plot.left, y, plot.right, y + ui.pxf(1f), fill)
      canvas.drawText(SensorText.value(tick, unit), plot.left - ui.pxf(14f), y + label.textSize / 3, label)
    }
    val drawn = points.map { point ->
      val (x, y) = SensorView.at(point, domain)
      (plot.left + x * plot.width()) to (plot.top + y * plot.height())
    }
    path.reset()
    path.moveTo(drawn[0].first, drawn[0].second)
    SensorText.monotone(drawn).forEachIndexed { i, (a, b) -> path.cubicTo(a.first, a.second, b.first, b.second, drawn[i + 1].first, drawn[i + 1].second) }
    area.set(path)
    area.lineTo(drawn.last().first, plot.bottom)
    area.lineTo(drawn.first().first, plot.bottom)
    area.close()
    val tone = t[color]
    fill.color = Tokens.withAlpha(tone, 0.2)
    canvas.drawPath(area, fill)
    line.color = tone
    line.strokeWidth = ui.pxf(2f)
    canvas.drawPath(path, line)
    fill.color = t["text"]
    for (extreme in listOf(drawn[points.indices.minBy { points[it].second }], drawn[points.indices.maxBy { points[it].second }]))
      canvas.drawCircle(extreme.first, extreme.second, ui.pxf(5f), fill)
    val last = drawn.last()
    fill.color = t["bg"]
    canvas.drawCircle(last.first, last.second, ui.pxf(9f), fill)
    fill.color = tone
    canvas.drawCircle(last.first, last.second, ui.pxf(6f), fill)
    val marks = SensorView.marks(domain, range, formats)
    for ((index, mark) in marks.withIndex()) {
      label.textAlign = if (index == marks.lastIndex) Paint.Align.RIGHT else Paint.Align.CENTER
      canvas.drawText(mark.second, plot.left + mark.first * plot.width(), plot.bottom + ui.pxf(30f), label)
    }
  }
}

/**
 * A sensor: the big reading with today's low, high and average, the range picked of 24 hours, 7
 * days or 30 days over its graph, and the room's other readings under it, each opening its screen.
 */
class SensorDetail(
  private val ui: Ui,
  private val store: Store,
  private val actions: Actions,
  private val formats: Formats,
  onBack: () -> Unit,
  private val onOpen: (Detail) -> Unit,
) : TabView {
  override val view: LinearLayout = ui.column(20f)
  private val header = DetailHeader(ui, onBack)
  private val reading = ui.text(110f, "text", 200)
  private val stats = ui.row(40f, center = false)
  private val ranges = Segments(ui, SensorRange.entries.map { it.name to it.label }, true) { pick(SensorRange.valueOf(it)) }
  private val panel = FrameLayout(ui.context)
  private val chart = SensorChart(ui.context, ui, formats)
  private val note = ui.column(12f).apply { gravity = Gravity.CENTER }
  private val noteText = ui.text(18f, "muted")
  private val retry = ui.button("Try again")
  private val related = ui.row(12f)
  private var id: String? = null
  private var range = SensorRange.DAY
  /** The 7 or 30 days fetched for the sensor, by `id`, range and attempt; null while they load. */
  private var fetched: Pair<String, Series?>? = null
  private var failed: String? = null
  private var relatedShown: Any? = null

  init {
    view.addView(header.view, ui.linear(ui.match(), ui.px(104)))
    val summary = ui.row(40f, center = false).apply { gravity = Gravity.BOTTOM }
    summary.pad(ui, 32f, 0f)
    summary.addView(reading)
    summary.addView(stats, ui.linear(0, ui.wrap(), 1f))
    summary.addView(ranges.view, ui.linear(ui.px(360), ui.wrap()).apply { bottomMargin = ui.px(8) })
    view.addView(summary, ui.linear(ui.match(), ui.wrap()))
    ui.surface(panel, "panel", 16f, "border-subtle")
    panel.addView(chart, ui.frame(ui.match(), ui.match()))
    note.addView(noteText)
    note.addView(retry, ui.linear(ui.wrap(), ui.wrap()))
    retry.setOnClickListener { fetch(again = true) }
    panel.addView(note, ui.frame(ui.match(), ui.match()))
    view.addView(panel, ui.linear(ui.match(), 0, 1f).apply { leftMargin = ui.px(32); rightMargin = ui.px(32) })
    related.pad(ui, 32f, 0f, 32f, 24f)
    view.addView(related, ui.linear(ui.match(), ui.wrap()))
  }

  fun open(id: String) {
    if (this.id != id) {
      range = SensorRange.DAY
      fetched = null
      failed = null
      relatedShown = null
    }
    this.id = id
  }

  private fun entity(): Entity? = store.home?.entities?.firstOrNull { it.id == id }

  private fun key() = "$id\n${range.name}"

  private fun pick(next: SensorRange) {
    range = next
    fetch(again = false)
    render(System.currentTimeMillis())
  }

  // The 7 or 30 days from Visor, once each time they're picked; a failure says so in place.
  private fun fetch(again: Boolean) {
    val days = range.days ?: return
    val sensor = id ?: return
    val key = key()
    if (!again && fetched?.first == key) return
    fetched = null
    failed = null
    actions.sensorRange(sensor, days) { series ->
      if (key() != key) return@sensorRange
      if (series == null) failed = key else fetched = key to series
      render(System.currentTimeMillis())
    }
    render(System.currentTimeMillis())
  }

  /** The readings over the range, or null while they load or after they failed. */
  private fun series(): Series? = if (range == SensorRange.DAY) store.history[id] else fetched?.takeIf { it.first == key() }?.second

  override fun render(now: Long) {
    val entity = entity()
    val area = store.home?.areas?.firstOrNull { it.id == entity?.area }
    header.title.say(entity?.let { it.shortName ?: it.name } ?: "Sensor")
    header.subtitle.say(if (entity == null) "No longer pinned" else area?.name)
    for (part in listOf(reading, stats, ranges.view, panel, related)) part.shown(entity != null)
    if (entity == null) return
    val series = series()
    val unit = entity.unit ?: series?.unit
    val color = SensorText.color(unit)
    reading.say(SensorText.number(entity.state)?.let { SensorText.value(it, unit) } ?: com.visor.frame.logic.Entities.stateText(entity, entity.state))
    ranges.choose(range.name)
    renderStats(series?.points ?: emptyList(), unit, now)
    val points = series?.points ?: emptyList()
    // The minute, so Now moves on as the stats' today does.
    chart.set(points, range, unit, now - now % 60_000, color)
    chart.shown(points.size >= 2)
    val loading = range != SensorRange.DAY && failed != key() && fetched?.first != key()
    note.shown(points.size < 2)
    noteText.say(
      when {
        loading -> "Loading ${range.label}"
        failed == key() -> "Couldn't load ${range.label}."
        else -> "No readings yet"
      },
    )
    retry.shown(failed == key())
    renderRelated(entity)
  }

  private fun renderStats(points: List<Pair<Long, Double>>, unit: String?, now: Long) {
    stats.removeAllViews()
    for (stat in SensorView.stats(points, range, now, formats) ?: emptyList()) {
      val column = ui.column()
      column.pad(ui, 0f, 0f, 0f, 12f)
      column.addView(ui.text(14f, "dim").apply { text = stat.label })
      column.addView(ui.text(26f).apply { text = SensorText.value(stat.value, unit) })
      column.addView(ui.text(13f, "dim", mono = true).apply { text = stat.note })
      column.contentDescription = "${stat.label} ${SensorText.value(stat.value, unit)}, ${stat.note}"
      stats.addView(column)
    }
  }

  private fun renderRelated(entity: Entity) {
    val others = store.home?.entities?.filter {
      it.id != entity.id && entity.area != null && it.area == entity.area &&
        (it.kind == EntityKind.CLIMATE || (it.kind == EntityKind.SENSOR && SensorText.number(it.state) != null))
    } ?: emptyList()
    val outside = store.today?.weather
    val key = listOf(others, outside?.temperature, ui.tokens)
    if (key == relatedShown) return
    relatedShown = key
    related.removeAllViews()
    related.shown(others.isNotEmpty() || outside != null)
    for (other in others) {
      val climate = other.kind == EntityKind.CLIMATE
      val value = if (climate) other.current?.let(Formats::degrees) else SensorText.number(other.state)?.let { SensorText.value(it, other.unit) }
      val glyph = when {
        climate -> "thermometer"
        other.unit == "%" -> "droplets"
        other.unit?.startsWith("°") == true -> "thermometer"
        else -> "gauge"
      }
      val chip = chip(glyph, SensorText.color(if (climate) "°" else other.unit), listOfNotNull(other.shortName ?: other.name, value).joinToString(" "), true)
      chip.setOnClickListener { onOpen(Detail(if (climate) DetailKind.CLIMATE else DetailKind.SENSOR, other.id)) }
      related.addView(chip, ui.linear(ui.wrap(), ui.touch(48f)))
    }
    outside?.let { related.addView(chip("thermometer", "yellow", "Outside ${Formats.degrees(it.temperature)}", false), ui.linear(ui.wrap(), ui.touch(48f))) }
  }

  private fun chip(glyph: String, tone: String, label: String, button: Boolean): LinearLayout = ui.row(8f).apply {
    pad(ui, 16f, 0f)
    if (button) {
      isClickable = true
      ui.surface(this, "panel-light", 12f, "border", "surface-active")
    }
    contentDescription = label
    addView(ui.icon(glyph, 20f, tone))
    addView(ui.text(15f, if (button) "text" else "muted", 500).apply { text = label })
  }
}

/**
 * A bar a finger drags along, the track's place or the volume: the fill follows at once, [onMove]
 * hears it while the finger moves and [onRelease] where it was let go.
 */
class TrackBar(context: Context, private val ui: Ui, private val thick: Float, private val tone: String) : View(context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val rect = RectF()
  var max = 100.0
  var value = 0.0
    private set
  var onMove: (Double) -> Unit = {}
  var onRelease: (Double) -> Unit = {}

  init {
    isClickable = true
    ui.bind(this) { invalidate() }
  }

  fun set(next: Double) {
    if (next == value) return
    value = next
    invalidate()
  }

  private fun at(x: Float) = ((x / width.coerceAtLeast(1)).coerceIn(0f, 1f) * max).roundToInt().toDouble()

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(event: MotionEvent): Boolean {
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        parent?.requestDisallowInterceptTouchEvent(true)
        set(at(event.x))
        onMove(value)
      }
      MotionEvent.ACTION_MOVE -> {
        set(at(event.x))
        onMove(value)
      }
      MotionEvent.ACTION_UP -> {
        set(at(event.x))
        onRelease(value)
      }
      MotionEvent.ACTION_CANCEL -> onRelease(value)
    }
    return true
  }

  override fun onDraw(canvas: Canvas) {
    val t = ui.tokens
    val bar = ui.pxf(thick)
    val top = (height - bar) / 2
    val share = if (max > 0) (value / max).toFloat().coerceIn(0f, 1f) else 0f
    rect.set(0f, top, width.toFloat(), top + bar)
    paint.color = t["panel-dark"]
    canvas.drawRoundRect(rect, bar / 2, bar / 2, paint)
    rect.right = width * share
    paint.color = t[tone]
    if (rect.right > 0) canvas.drawRoundRect(rect, bar / 2, bar / 2, paint)
  }
}

/** A speaker: its artwork and track, the transport, and the queue, volume and which speakers play. */
class MediaDetail(private val ui: Ui, private val store: Store, private val actions: Actions, onBack: () -> Unit) : TabView {
  override val view: LinearLayout = ui.column()
  private val header = DetailHeader(ui, onBack)
  private val art = ImageView(ui.context).apply { scaleType = ImageView.ScaleType.CENTER_CROP }
  private val artIcon = ui.icon("speaker", 96f, "dim", 1.5f)
  private val title = ui.text(30f, "text", 600)
  private val artist = ui.text(20f, "muted")
  private val progress = ui.column(12f)
  private val position = TrackBar(ui.context, ui, 8f, "text")
  private val elapsed = ui.text(13f, "dim", mono = true)
  private val length = ui.text(13f, "dim", mono = true)
  private val shuffle = mode("shuffle", "Shuffle")
  private val previous = ui.round("previous", "Previous", size = 80f, iconSize = 32f)
  private val play = ui.round("play", "Play", primary = true, size = 112f, iconSize = 44f)
  private val next = ui.round("next", "Next", size = 80f, iconSize = 32f)
  private val repeat = mode("repeat", "Repeat")
  private val volumeRow = ui.row(16f)
  private val volume = TrackBar(ui.context, ui, 22f, "purple")
  private val volumeText = ui.text(13f, "dim", mono = true).apply { gravity = Gravity.END }
  private val playOn = ui.section("Play on")
  private val speakers = ui.row(12f)
  private val queue = ui.column(4f)
  private val queueList = ui.column()
  private val main = Handler(Looper.getMainLooper())
  private val tick = Runnable { render(System.currentTimeMillis()) }
  private val volumes = Throttle<Int> { setVolume(it) }
  private var id: String? = null
  private var dragging: Double? = null
  private var volumeDragging: Int? = null
  private var seek: Triple<Double, Long, Long?>? = null
  private var artKey: String? = null
  private var queueKey: String? = null
  private var items: List<QueueItem> = emptyList()
  private var speakersShown: Any? = null

  init {
    view.addView(header.view, ui.linear(ui.match(), ui.px(104)))
    val body = ui.row(64f, center = false)
    body.pad(ui, 56f, 16f, 32f, 24f)
    val now = ui.column(24f)
    val cover = FrameLayout(ui.context)
    ui.surface(cover, "panel-dark", 20f)
    cover.clipToOutline = true
    cover.addView(artIcon, ui.frame(ui.wrap(), ui.wrap(), Gravity.CENTER))
    cover.addView(art, ui.frame(ui.match(), ui.match()))
    now.addView(cover, ui.linear(ui.px(440), ui.px(440)))
    val words = ui.column(4f)
    words.addView(title)
    words.addView(artist)
    now.addView(words, ui.linear(ui.px(440), ui.wrap()))
    body.addView(now, ui.linear(ui.px(440), ui.match()))
    val side = ui.column(40f)
    side.pad(ui, 0f, 12f, 0f, 0f)
    progress.addView(position, ui.linear(ui.match(), ui.touch(48f)))
    val times = ui.row()
    times.addView(elapsed, ui.linear(0, ui.wrap(), 1f))
    times.addView(length)
    progress.addView(times, ui.linear(ui.match(), ui.wrap()))
    side.addView(progress, ui.linear(ui.match(), ui.wrap()))
    val transport = ui.row(28f).apply { gravity = Gravity.CENTER }
    for (button in listOf(shuffle, previous, play, next, repeat)) transport.addView(button)
    side.addView(transport, ui.linear(ui.match(), ui.wrap()))
    volumeRow.addView(ui.icon("volume", 28f, "muted"))
    volumeRow.addView(volume, ui.linear(0, ui.touch(48f), 1f))
    volumeRow.addView(volumeText, ui.linear(ui.px(44), ui.wrap()))
    side.addView(volumeRow, ui.linear(ui.match(), ui.wrap()))
    playOn.addView(speakers)
    side.addView(playOn, ui.linear(ui.match(), ui.wrap()))
    ui.surface(queue, "panel", 16f, "border-subtle")
    queue.pad(ui, 20f, 16f)
    queue.addView(ui.text(14f, "dim").apply { text = "Up next" })
    queue.addView(queueList, ui.linear(ui.match(), ui.wrap()))
    side.addView(queue, ui.linear(ui.match(), ui.wrap()))
    body.addView(ScrollView(ui.context).apply {
      isVerticalScrollBarEnabled = false
      addView(side)
    }, ui.linear(0, ui.match(), 1f))
    view.addView(body, ui.linear(ui.match(), 0, 1f))
    previous.setOnClickListener { call(HomeCall(id ?: return@setOnClickListener, "media_previous_track")) }
    next.setOnClickListener { call(HomeCall(id ?: return@setOnClickListener, "media_next_track")) }
    play.setOnClickListener { togglePlay() }
    shuffle.setOnClickListener { entity()?.let { call(HomeCall(it.id, "shuffle_set", shuffle = it.shuffle != true)) } }
    repeat.setOnClickListener { entity()?.let { call(HomeCall(it.id, "repeat_set", mode = Speakers.nextRepeat(it.repeat))) } }
    position.onMove = { dragging = it }
    position.onRelease = { to -> seekTo(to) }
    volume.onMove = {
      volumeDragging = it.toInt()
      volumes.push(it.toInt())
      volumeText.say(it.toInt().toString())
    }
    volume.onRelease = {
      // A drag already sent where it went.
      if (it.toInt() != volumeDragging) volumes.push(it.toInt())
      volumes.flush()
      volumeDragging = null
    }
  }

  private fun mode(icon: String, label: String): LinearLayout = ui.row().apply {
    gravity = Gravity.CENTER
    isClickable = true
    contentDescription = label
    ui.surface(this, null, 12f, null, "surface-active")
    addView(IconView(ui.context, icon, ui.pxf(28f)))
    layoutParams = ui.linear(ui.touch(64f), ui.touch(64f))
  }

  fun open(id: String) {
    if (this.id != id) {
      dragging = null
      seek = null
      artKey = null
      queueKey = null
      items = emptyList()
      speakersShown = null
      art.setImageBitmap(null)
    }
    this.id = id
  }

  private fun entity(): Entity? = store.home?.entities?.firstOrNull { it.id == id }

  private fun call(call: HomeCall, optimistic: String? = null, done: (Boolean) -> Unit = {}) {
    val entity = entity() ?: return
    actions.home(call, entity.name, optimistic, optimistic?.let { entity.state }, done)
  }

  private fun togglePlay() {
    val entity = entity() ?: return
    val playing = actions.pending.state(entity.id, entity.state, System.currentTimeMillis()) == "playing"
    call(HomeCall(entity.id, "media_play_pause"), if (playing) "paused" else "playing")
  }

  private fun seekTo(to: Double) {
    val entity = entity() ?: return
    dragging = null
    seek = Triple(to, System.currentTimeMillis(), entity.mediaPositionAt)
    call(HomeCall(entity.id, "media_seek", position = to)) { ok -> if (!ok) seek = null }
    render(System.currentTimeMillis())
  }

  private fun setVolume(level: Int) {
    val entity = entity() ?: return
    val key = "${entity.id}#volume"
    val mark = actions.pending.holdNumber(key, level.toDouble(), entity.volume, System.currentTimeMillis())
    call(HomeCall(entity.id, "volume_set", volume = level)) { ok -> if (!ok) actions.pending.drop(key, mark) }
  }

  override fun render(now: Long) {
    main.removeCallbacks(tick)
    val entity = entity()
    val area = store.home?.areas?.firstOrNull { it.id == entity?.area }
    header.title.say(entity?.let { it.shortName ?: it.name } ?: "Speaker")
    val state = entity?.let { actions.pending.state(it.id, it.state, now) } ?: ""
    header.subtitle.say(if (entity == null) "No longer pinned" else Speakers.line(area?.name, entity, state))
    view.getChildAt(1).shown(entity != null)
    if (entity == null) return
    val playing = state == "playing"
    title.say(entity.mediaTitle ?: if (playing) "Playing" else "Nothing playing")
    val byline = listOfNotNull(entity.mediaArtist, entity.mediaAlbum).joinToString(", ")
    artist.say(byline)
    artist.shown(byline.isNotEmpty())
    renderArt(entity)
    renderProgress(entity, state, now)
    (play.getChildAt(0) as? IconView)?.name = if (playing) "pause" else "play"
    play.contentDescription = if (playing) "Pause" else "Play"
    shuffle.shown(Speakers.can(entity, "shuffle"))
    paintMode(shuffle, entity.shuffle == true)
    repeat.shown(Speakers.can(entity, "repeat"))
    val repeating = entity.repeat ?: "off"
    (repeat.getChildAt(0) as? IconView)?.name = if (repeating == "one") "repeatOne" else "repeat"
    repeat.contentDescription = "Repeat $repeating"
    paintMode(repeat, repeating != "off")
    val level = volumeDragging ?: actions.pending.number("${entity.id}#volume", entity.volume, now, untilMatch = true)?.roundToInt()
    volumeRow.shown(Speakers.can(entity, "volume") && level != null)
    level?.let {
      volume.set(it.toDouble())
      volumeText.say(it.toString())
    }
    renderSpeakers(entity)
    followQueue(entity)
    // Each second while it plays on screen; the frame never ticks while idle.
    if (playing && entity.mediaDuration != null && view.isShown) main.postDelayed(tick, 1000)
  }

  private fun paintMode(button: LinearLayout, on: Boolean) {
    (button.getChildAt(0) as? IconView)?.color = ui.tokens[if (on) "accent" else "dim"]
    button.isSelected = on
  }

  private fun renderProgress(entity: Entity, state: String, now: Long) {
    val duration = entity.mediaDuration
    progress.shown(duration != null)
    if (duration == null) return
    // A seek shows at once until Home Assistant reports where it went.
    val held = seek?.takeIf { it.third == entity.mediaPositionAt }
    val at = dragging ?: held?.let { it.first + if (state == "playing") (now - it.second) / 1000.0 else 0.0 } ?: Speakers.position(entity, state, now) ?: 0.0
    position.max = kotlin.math.floor(duration)
    position.set(minOf(at, duration))
    position.isEnabled = Speakers.can(entity, "seek")
    position.contentDescription = "Position"
    elapsed.say(Speakers.time(at))
    length.say(Speakers.time(duration))
  }

  // Its artwork from Visor once per version; without one, or until it comes, the speaker's glyph.
  private fun renderArt(entity: Entity) {
    val version = entity.mediaArt
    val key = version?.let { "${entity.id}\n$it" }
    if (key == artKey) return
    artKey = key
    art.setImageBitmap(null)
    artIcon.shown(true)
    if (version == null) return
    actions.mediaArt(entity.id, version, ui.px(440)) { bitmap: Bitmap? ->
      if (artKey != key || bitmap == null) return@mediaArt
      art.setImageBitmap(bitmap)
      artIcon.shown(false)
    }
  }

  private fun renderSpeakers(entity: Entity) {
    val list = Speakers.playOn(entity, store.home?.entities ?: emptyList())
    val key = listOf(list.map { it.first.id to it.second }, list.map { it.first.shortName ?: it.first.name }, ui.tokens)
    if (key == speakersShown) return
    speakersShown = key
    playOn.shown(list.size >= 2)
    speakers.removeAllViews()
    for ((speaker, on) in list) {
      val chip = ui.row(8f).apply {
        pad(ui, 18f, 0f)
        isClickable = speaker.id != entity.id
        isSelected = on
        val name = speaker.shortName ?: speaker.name
        contentDescription = name
        ui.surface(this, if (on) "accent" else "panel-light", 12f, if (on) "accent" else "border", if (on) "accent-hover" else "surface-active")
        addView(ui.icon("speaker", 20f, if (on) "on-accent" else "text"))
        addView(ui.text(15f, if (on) "on-accent" else "text", 500).apply { text = name })
      }
      if (speaker.id != entity.id) chip.setOnClickListener { call(Speakers.groupCall(entity, speaker, on)) }
      speakers.addView(chip, ui.linear(ui.wrap(), ui.touch(52f)))
    }
  }

  // What plays next, asked again with each new track; left out when the speaker doesn't say.
  private fun followQueue(entity: Entity) {
    val key = "${entity.id}\n${entity.mediaTitle ?: ""}"
    if (key != queueKey) {
      queueKey = key
      items = emptyList()
      actions.mediaQueue(entity.id) { next ->
        if (queueKey != key) return@mediaQueue
        items = next
        renderQueue()
      }
    }
    renderQueue()
  }

  private fun renderQueue() {
    queue.shown(items.isNotEmpty())
    if (queueList.tag == items) return
    queueList.tag = items
    queueList.removeAllViews()
    items.forEachIndexed { index, item ->
      if (index > 0) queueList.addView(View(ui.context).also { ui.surface(it, "border-subtle", 0f) }, ui.linear(ui.match(), ui.px(1)))
      val row = ui.row(12f)
      row.pad(ui, 0f, 8f)
      val words = ui.column()
      words.addView(ui.text(15f).apply { text = item.title })
      item.artist?.let { words.addView(ui.text(14f, "dim").apply { text = it }) }
      row.addView(words, ui.linear(0, ui.wrap(), 1f))
      item.duration?.let { row.addView(ui.text(13f, "dim", mono = true).apply { text = Speakers.time(it) }) }
      queueList.addView(row, ui.linear(ui.match(), ui.wrap()))
    }
  }
}
