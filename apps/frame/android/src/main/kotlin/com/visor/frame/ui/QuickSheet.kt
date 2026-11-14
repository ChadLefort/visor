package com.visor.frame.ui

import android.annotation.SuppressLint
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.view.MotionEvent
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import com.visor.frame.Actions
import com.visor.frame.data.Brightness
import com.visor.frame.data.Connection
import com.visor.frame.data.Key
import com.visor.frame.data.PhotoChoices
import com.visor.frame.data.PhotoSource
import com.visor.frame.data.Store
import com.visor.frame.generated.FrameLayoutContract
import com.visor.frame.logic.Formats
import com.visor.frame.logic.Quick

/** What the quick controls ask of the frame around them. */
interface QuickHost {
  /** Visor's address, as "cake.lan:8443". */
  val visorHost: String

  /** The app's version, as Android has it, or null. */
  val appVersion: String?

  /** Shows the night clock now, until a touch. */
  fun nightNow()

  /** Connects again and builds the screens anew. */
  fun reload()
}

/**
 * A large brightness slider across its column: a 60 px track filled to its level, following the
 * finger from where it lands as [StepTouch] has a light's, with no steps to snap to. While a
 * finger holds it nothing scrolls or swipes. [onMove] hears each level and [onRelease] the end.
 */
@SuppressLint("ClickableViewAccessibility")
class QuickSlider(private val ui: Ui, private val range: IntRange, label: String, private val onMove: (Int) -> Unit, private val onRelease: () -> Unit) : View(ui.context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val rect = RectF()

  /** The level shown, in the slider's range. */
  var value = range.first
    private set

  private val touch = StepTouch(this, ui, { Quick.share(value, range) }, { raw ->
    value = Quick.along(raw, range)
    invalidate()
    onMove(value)
  }, onRelease).apply { steps = emptyList() }

  init {
    isClickable = true
    contentDescription = label
    ui.bind(this) { invalidate() }
  }

  fun set(level: Int) {
    if (level == value) return
    value = level
    invalidate()
  }

  override fun setEnabled(enabled: Boolean) {
    super.setEnabled(enabled)
    alpha = if (enabled) 1f else 0.55f
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) =
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), ui.touch(60f))

  override fun onTouchEvent(event: MotionEvent): Boolean = isEnabled && touch.touch(event, event.x, width.toFloat())

  override fun onDraw(canvas: Canvas) {
    val t = ui.tokens
    val radius = ui.pxf(16f)
    val share = Quick.share(value, range) / 100f
    rect.set(0f, 0f, width.toFloat(), height.toFloat())
    paint.color = t["panel-dark"]
    canvas.drawRoundRect(rect, radius, radius, paint)
    canvas.save()
    canvas.clipRect(0f, 0f, width * share, height.toFloat())
    paint.color = t[if (isEnabled) "accent-border" else "border-strong"]
    canvas.drawRoundRect(rect, radius, radius, paint)
    canvas.restore()
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = ui.pxf(1f).coerceAtLeast(1f)
    paint.color = t["border-subtle"]
    canvas.drawRoundRect(rect, radius, radius, paint)
    paint.style = Paint.Style.FILL
    val thumb = ui.pxf(6f)
    val x = (width - thumb) * share
    rect.set(x, height * 0.18f, x + thumb, height * 0.82f)
    paint.color = t[if (isEnabled) "text" else "dim"]
    canvas.drawRoundRect(rect, thumb / 2, thumb / 2, paint)
  }
}

/**
 * The quick controls over the tab, under the header, with the tab tinted behind them: the screen's
 * brightness by day and at night, Stay awake and the night clock now on the left; where the photos
 * come from, their order, the pause and this frame on the right. As the web frame's, `quick/`.
 */
class QuickSheet(private val ui: Ui, private val store: Store, private val formats: Formats, private val actions: Actions, private val host: QuickHost) {
  val view: FrameLayout = ui.layer()
  private val panel = ui.column(18f)
  private val dayValue = ui.text(19f)
  private val nightValue = ui.text(19f)
  private val day = QuickSlider(ui, FrameLayoutContract.BRIGHTNESS_DAY, "Brightness", { store.set(Key.PREVIEW, it); dayValue.say("$it%") }) { releaseDay() }
  private var nightDragged: Int? = null
  private val night = QuickSlider(ui, FrameLayoutContract.BRIGHTNESS_NIGHT, "Brightness at night", { level ->
    nightDragged = level
    nightValue.say("$level%")
  }) { releaseNight() }
  private val own = SwitchView(ui.context, ui)
  private val awake = BigButton(ui, "eye")
  private val nightNow = BigButton(ui, "moon")
  private val sources = ui.column(8f)
  private val scroll = ScrollView(ui.context)
  private val message = ui.text(18f, "muted", lines = 0)
  private var order = Segments(ui, FrameLayoutContract.PHOTO_ORDERS, false) {}
  private val photoRow = ui.row(12f)
  private val pause = SwitchView(ui.context, ui)
  private val info = ui.text(17f)
  private val infoNote = ui.text(15f, "muted")
  private val infoDot = View(ui.context)
  private var choices: PhotoChoices? = null
  private var failed = false
  private var asked = 0

  // Choices on their way to Visor, and whether one of them was refused.
  private var posting = 0
  private var refused = false

  val shown: Boolean get() = view.isShown

  /** Hears the sheet close, for the header's button. */
  var onClose: () -> Unit = {}

  init {
    ui.bind(dayValue) { dayValue.setTextColor(it[if (store.brightness.day == null) "muted" else "text"]) }
    ui.bind(infoDot) { paintDot(it) }
    val scrim = View(ui.context)
    ui.bind(scrim) { scrim.setBackgroundColor(it["scrim"]) }
    scrim.setOnClickListener { close() }
    view.addView(scrim, ui.frame(ui.match(), ui.match()).apply { topMargin = ui.px(HEADER) })
    ui.surface(panel, "panel", 22f, "border")
    panel.isClickable = true
    panel.pad(ui, 28f, 18f, 28f, 24f)
    panel.addView(head(), ui.linear(ui.match(), ui.wrap()))
    val columns = ui.row(36f, center = false)
    columns.addView(screen(), ui.linear(0, ui.match(), 1f))
    columns.addView(photos(), ui.linear(0, ui.match(), 1f))
    panel.addView(columns, ui.linear(ui.match(), 0, 1f))
    view.addView(panel, ui.frame(ui.match(), ui.match()).apply {
      setMargins(ui.px(24), ui.px(HEADER + 8), ui.px(24), ui.px(20))
    })
    view.shown(false)
  }

  private fun head() = ui.row().apply {
    addView(ui.text(24f, "text", 500).apply { text = "Quick controls" }, ui.linear(0, ui.wrap(), 1f))
    addView(ui.iconButton("close", "Close quick controls").apply { setOnClickListener { close() } })
  }

  private fun heading(words: String) = ui.text(15f, "dim", 500).apply {
    text = words.uppercase()
    letterSpacing = 0.04f
  }

  private fun labelRow(label: String, value: TextView) = ui.row().apply {
    addView(ui.text(19f, "text", 500).apply { text = label }, ui.linear(0, ui.wrap(), 1f))
    addView(value)
  }

  /** A switch with its words beside it, the whole row a target. */
  private fun switchRow(switch: SwitchView, words: String, onToggle: () -> Unit) = ui.row(16f).apply {
    switch.contentDescription = words
    switch.setOnClickListener { onToggle() }
    addView(switch)
    addView(ui.text(18f).apply { text = words })
    setOnClickListener { onToggle() }
  }

  private fun screen() = ui.column(14f).apply {
    addView(heading("Screen"))
    addView(labelRow("Brightness", dayValue), ui.linear(ui.match(), ui.wrap()))
    addView(day, ui.linear(ui.match(), ui.wrap()))
    addView(switchRow(own, "Use the frame's own brightness") { toggleOwn() }, ui.linear(ui.match(), ui.wrap()))
    addView(labelRow("At night", nightValue), ui.linear(ui.match(), ui.wrap()))
    addView(night, ui.linear(ui.match(), ui.wrap()))
    addView(View(ui.context), ui.linear(ui.match(), 0, 1f))
    val buttons = ui.row(12f)
    awake.view.setOnClickListener {
      val now = System.currentTimeMillis()
      store.set(Key.AWAKE, if (Quick.awake(store.awake, now)) null else now + Quick.AWAKE_MS)
    }
    nightNow.view.setOnClickListener { host.nightNow() }
    nightNow.set("Night clock now", "Until you touch it", false)
    buttons.addView(awake.view, ui.linear(0, ui.wrap(), 1f))
    buttons.addView(nightNow.view, ui.linear(0, ui.wrap(), 1f))
    addView(buttons, ui.linear(ui.match(), ui.wrap()))
  }

  private fun photos() = ui.column(14f).apply {
    addView(heading("Photos"))
    val list = ui.layer()
    scroll.isVerticalScrollBarEnabled = true
    scroll.addView(sources, ui.frame(ui.match(), ui.wrap()))
    sources.setPadding(0, 0, ui.px(10), 0)
    list.addView(scroll, ui.frame(ui.match(), ui.match()))
    list.addView(message, ui.frame(ui.match(), ui.wrap()))
    addView(list, ui.linear(ui.match(), 0, 1f))
    // At a large scale the pause goes under the order, as the web's row wraps.
    if (ui.scale > 1f) photoRow.orientation = LinearLayout.VERTICAL
    photoRow.addView(order.view)
    photoRow.addView(View(ui.context), ui.linear(0, 1, 1f))
    photoRow.addView(switchRow(pause, "Pause slideshow") { store.set(Key.PAUSED, !store.paused) })
    addView(photoRow, ui.linear(ui.match(), ui.wrap()))
    addView(infoCard(), ui.linear(ui.match(), ui.wrap()))
  }

  private fun infoCard() = ui.row(16f).apply {
    ui.surface(this, "panel-dark", 16f, "border-subtle")
    pad(ui, 18f, 14f)
    contentDescription = "This frame"
    addView(infoDot, ui.linear(ui.px(12), ui.px(12)))
    val words = ui.column(3f)
    words.addView(info)
    words.addView(infoNote)
    addView(words, ui.linear(0, ui.wrap(), 1f))
    addView(ui.button("Reload").apply { setOnClickListener { host.reload() } })
  }

  fun open() {
    if (view.isShown) return
    view.shown(true)
    choices = null
    failed = false
    renderSources()
    val ticket = ++asked
    actions.photoChoices { loaded ->
      if (ticket != asked) return@photoChoices
      choices = loaded
      failed = loaded == null
      renderSources()
    }
    render(System.currentTimeMillis())
  }

  fun close() {
    if (!view.isShown) return
    asked++
    view.shown(false)
    store.set(Key.PREVIEW, null)
    onClose()
  }

  /** Draws the sheet from the store: brightness, Stay awake, the pause and this frame. */
  fun render(now: Long) {
    if (!view.isShown) return
    val brightness = store.brightness
    val ownOn = brightness.day == null
    own.set(ownOn)
    day.isEnabled = !ownOn
    val shownDay = store.preview ?: brightness.day ?: FrameLayoutContract.BRIGHTNESS_DAY_START
    day.set(shownDay)
    dayValue.say(if (ownOn) "Frame’s own" else "$shownDay%")
    dayValue.setTextColor(ui.tokens[if (ownOn) "muted" else "text"])
    val nightLevel = nightDragged ?: brightness.night
    night.set(nightLevel)
    nightValue.say("$nightLevel%")
    val until = store.awake?.takeIf { Quick.awake(it, now) }
    awake.set(
      until?.let { "Awake until ${formats.clock(it)}" } ?: "Stay awake",
      if (until != null) "Tap to end it now" else "For an hour, no photos or night",
      until != null,
    )
    pause.set(store.paused)
    renderInfo(now)
  }

  private fun renderInfo(now: Long) {
    val connection = store.connection
    val live = connection is Connection.Live
    info.say(
      when (connection) {
        is Connection.Live -> "Connected to Visor on ${host.visorHost}"
        is Connection.Connecting -> "Connecting to Visor on ${host.visorHost}"
        else -> "Not connected to Visor on ${host.visorHost}"
      },
    )
    // A live stream hears Visor at least every 25 s; a lost one says when it last did.
    val since = (connection as? Connection.Offline)?.since
    val heard = if (live) "Updated just now" else since?.let { "Updated ${Formats.ago(now - it)}" }
    infoNote.say(listOfNotNull(host.appVersion?.let { "App $it" }, heard).joinToString(" · "))
    paintDot(ui.tokens)
  }

  private fun paintDot(t: com.visor.frame.theme.Tokens) {
    infoDot.background = ui.shape(t[if (store.connection is Connection.Live) "accent" else "warning"], 6f)
  }

  private fun releaseDay() {
    val level = store.preview ?: return
    store.set(Key.PREVIEW, null)
    actions.brightness(Brightness(level, store.brightness.night))
  }

  private fun releaseNight() {
    val level = nightDragged ?: return
    nightDragged = null
    actions.brightness(store.brightness.copy(night = level))
  }

  private fun toggleOwn() {
    val brightness = store.brightness
    actions.brightness(Brightness(if (brightness.day == null) FrameLayoutContract.BRIGHTNESS_DAY_START else null, brightness.night))
  }

  /** The list of sources and the order, from Visor's choices, or why there are none. */
  private fun renderSources() {
    val current = choices
    sources.removeAllViews()
    val connected = current?.connected == true
    scroll.shown(connected)
    order.view.shown(connected)
    message.say(
      when {
        failed -> "Couldn’t reach Visor for the albums. Try again in a moment."
        current?.connected == false -> "Connect Immich in Visor’s Connectors to choose its photos here."
        else -> null
      },
    )
    if (current == null || !current.connected) return
    sourceRow(FrameLayoutContract.RECENT_PHOTOS_NAME, "Your last ${FrameLayoutContract.RECENT_PHOTOS}", PhotoSource.RECENT, current)
    for (album in current.albums) sourceRow(album.name, Quick.photoCount(album.count), PhotoSource(album.id), current)
    renderOrder(current.order)
  }

  private fun sourceRow(name: String, note: String, source: PhotoSource, current: PhotoChoices) {
    val on = current.source == source
    val row = ui.row(12f).apply {
      pad(ui, 18f, 0f)
      minimumHeight = ui.touch(52f)
      isClickable = true
      isSelected = on
      contentDescription = "$name, $note"
      ui.surface(this, if (on) "accent-soft" else "panel-light", 12f, if (on) "accent-border" else "border-subtle", "surface-active")
      addView(ui.text(18f, if (on) "accent" else "text").apply { text = name }, ui.linear(0, ui.wrap(), 1f))
      addView(ui.text(15f, "muted").apply { text = note })
      setOnClickListener { if (!on) choose(source, null) }
    }
    sources.addView(row, ui.linear(ui.match(), ui.touch(52f)))
  }

  private fun renderOrder(chosen: String) {
    val index = photoRow.indexOfChild(order.view)
    photoRow.removeView(order.view)
    order = Segments(ui, FrameLayoutContract.PHOTO_ORDERS, false) { id -> if (id != choices?.order) choose(null, id) }
    // Narrower than the header's tabs, so the order and the pause share a row.
    for (i in 0 until order.view.childCount) order.view.getChildAt(i).pad(ui, 14f, 0f)
    order.view.contentDescription = "Order"
    order.choose(chosen)
    photoRow.addView(order.view, index)
  }

  /**
   * Takes a choice here at once. Once Visor refuses one, the choices are read again when no other
   * choice is on its way, rather than guessing what to go back to.
   */
  private fun choose(source: PhotoSource?, order: String?) {
    val before = choices ?: return
    choices = before.copy(source = source ?: before.source, order = order ?: before.order)
    renderSources()
    posting++
    actions.choosePhotos(source, order) { ok ->
      posting--
      if (!ok) refused = true
      if (posting > 0 || !refused) return@choosePhotos
      refused = false
      val ticket = asked
      actions.photoChoices { loaded ->
        // A choice made since, or the sheet closed, wins; a refused one reads again itself.
        if (ticket != asked || posting > 0) return@photoChoices
        choices = loaded
        failed = loaded == null
        renderSources()
      }
    }
  }

  companion object {
    /** The header's row, which the sheet sits under. */
    private const val HEADER = 80f
  }
}

/** A large button with its icon, its name and a line under it, lit while `on`. */
class BigButton(private val ui: Ui, icon: String) {
  val view: LinearLayout = ui.row(14f)
  private val glyph = IconView(ui.context, icon, ui.pxf(28f))
  private val title = ui.text(18f, "text", 500)
  private val note = ui.text(15f, "muted", lines = 2)
  private var on = false

  init {
    ui.bind(view) { paint(it) }
    view.isClickable = true
    view.minimumHeight = ui.touch(84f)
    view.pad(ui, 16f, 12f)
    view.addView(glyph, ui.linear(ui.px(28), ui.px(28)))
    val words = ui.column(3f)
    words.addView(title)
    words.addView(note)
    view.addView(words, ui.linear(0, ui.wrap(), 1f))
  }

  fun set(title: String, note: String, on: Boolean) {
    this.title.say(title)
    this.note.say(note)
    view.contentDescription = title
    if (this.on == on) return
    this.on = on
    view.isSelected = on
    paint(ui.tokens)
  }

  private fun paint(t: com.visor.frame.theme.Tokens) {
    glyph.color = t[if (on) "accent" else "muted"]
    val base = ui.shape(t[if (on) "accent-soft" else "panel-light"], 16f, t[if (on) "accent-border" else "border"])
    view.background = android.graphics.drawable.StateListDrawable().apply {
      addState(intArrayOf(android.R.attr.state_pressed), ui.shape(t["surface-active"], 16f, t["border"]))
      addState(intArrayOf(), base)
    }
  }
}

/** Where the sheet's frame info says Visor is: its host and port, from the paired origin. */
fun visorHostOf(origin: String?): String = origin?.substringAfter("://")?.trimEnd('/') ?: "no Visor yet"
