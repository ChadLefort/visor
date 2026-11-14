package com.visor.frame.ui

import android.animation.ValueAnimator
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import com.visor.frame.Actions
import com.visor.frame.data.Chat
import com.visor.frame.data.ChatMessage
import com.visor.frame.data.Event
import com.visor.frame.data.Phase
import com.visor.frame.data.Store
import com.visor.frame.data.Todo
import com.visor.frame.logic.Formats
import com.visor.frame.logic.Markdown

/**
 * An event's or a to-do's card over the tab, which stays in view behind the scrim's tint: 640 px
 * wide near the top, growing with what it holds, its notes scrolling in place. A tap
 * outside or Close closes it, as going idle does. The web frame's `ItemModal` is the same card.
 */
class ItemModal(
  private val ui: Ui,
  private val store: Store,
  private val formats: Formats,
  private val actions: Actions,
  private val onClose: () -> Unit,
  /** Opens a chat's conversation in place of the card, from a to-do's links. */
  private val onChat: (String) -> Unit = {},
) :
  TabView {
  override val view: FrameLayout = ui.layer()
  private val card = ui.column(20f)
  private val icon = ui.layer()
  private val title = ui.text(26f, "text", 600, lines = 3)
  private val whenText = ui.text(18f, "muted")
  private val pills = ui.row(8f)
  private val pill = ui.text(15f, "accent", 500)
  private val facts = ui.column()
  private val footer = ui.row(12f)
  private val mark = ui.button("Mark done", primary = true, height = 60f, size = 19f)
  private val markAgain = ui.button("Mark not done", height = 60f, size = 19f)
  private var kind: DetailKind? = null
  private var id: String? = null
  // The item as Today last listed it, so the card doesn't empty when an event ends or a ticked
  // to-do leaves the list.
  private var lastEvent: Event? = null
  private var lastTodo: Todo? = null
  // What the owner set here, ahead of Visor.
  private var marked: Boolean? = null
  private var busy = false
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
    ui.surface(icon, "panel-light", 14f)
    head.addView(icon, ui.linear(ui.px(56), ui.px(56)))
    val titles = ui.column(4f)
    titles.pad(ui, 0f, 2f, 0f, 0f)
    titles.addView(title)
    titles.addView(whenText)
    head.addView(titles, ui.linear(0, ui.wrap(), 1f))
    val close = ui.iconButton("close", "Close")
    close.setOnClickListener { onClose() }
    head.addView(close)
    card.addView(head)
    pill.gravity = Gravity.CENTER_VERTICAL
    pill.pad(ui, 14f, 0f)
    pill.compoundDrawablePadding = ui.px(6)
    pills.addView(pill, ui.linear(ui.wrap(), ui.px(34)))
    card.addView(pills)
    card.addView(facts, ui.linear(ui.match(), ui.wrap()))
    for ((button, color) in listOf(mark to "on-accent", markAgain to "text")) {
      ui.bind(button) { button.setCompoundDrawablesWithIntrinsicBounds(IconView.drawable(if (button === mark) "check" else "back", ui.pxf(22f), it[color]), null, null, null) }
      button.compoundDrawablePadding = ui.px(10)
      button.setOnClickListener { toggle() }
      footer.addView(button, ui.linear(0, ui.touch(60f), 1f))
    }
    val dismiss = ui.button("Close", height = 60f, size = 19f)
    dismiss.setOnClickListener { onClose() }
    footer.addView(dismiss, ui.linear(ui.px(168), ui.touch(60f)))
    card.addView(footer, ui.linear(ui.match(), ui.wrap()))
    view.addView(card, ui.frame(ui.px(640), ui.wrap(), Gravity.CENTER_HORIZONTAL or Gravity.TOP).apply { topMargin = ui.px(120) })
    view.shown(false)
  }

  /** Opens the card for an event or a to-do by its id. */
  fun open(kind: DetailKind, id: String) {
    if (this.kind != kind || this.id != id) {
      lastEvent = null
      lastTodo = null
      marked = null
      shown = null
      // It rises 12 px as it fades in, as the confirm dialog does.
      card.alpha = 0f
      card.translationY = ui.pxf(Fades.RISE)
      card.animate().alpha(1f).translationY(0f).setDuration(Fades.DETAIL_MS).onLayer(card).start()
    }
    this.kind = kind
    this.id = id
  }

  private fun toggle() {
    val todo = store.today?.todos?.firstOrNull { it.id == id } ?: lastTodo ?: return
    if (busy) return
    val next = !done(todo)
    busy = true
    marked = next
    render(System.currentTimeMillis())
    actions.setTodo(todo.id, todo.title, next) {
      marked = null
      render(System.currentTimeMillis())
    }
    view.postDelayed({
      busy = false
      render(System.currentTimeMillis())
    }, SETTLE_MS)
  }

  private fun done(todo: Todo) = marked ?: store.today?.todos?.firstOrNull { it.id == todo.id }?.done ?: false

  override fun render(now: Long) {
    when (kind) {
      DetailKind.EVENT -> {
        val event = store.today?.events?.firstOrNull { it.id == id }?.also { lastEvent = it } ?: lastEvent
        if (event == null) return onClose()
        renderEvent(event, now)
      }
      DetailKind.TODO -> {
        val todo = store.today?.todos?.firstOrNull { it.id == id }?.also { lastTodo = it } ?: lastTodo
        if (todo == null) return onClose()
        renderTodo(todo, now)
      }
      else -> Unit
    }
  }

  private fun renderEvent(event: Event, now: Long) {
    head("calendar", event.title, "${formats.dayName(event.start, now)}, ${if (event.allDay) "all day" else formats.span(event.start, event.end)}")
    val end = event.end
    when {
      end != null && end <= now -> pill("Ended", "neutral")
      event.start <= now -> if (event.allDay) pill(null, "neutral") else pill("Now", "accent")
      else -> pill(Formats.until(event.start - now).replaceFirstChar { it.uppercase() }, "accent")
    }
    footer.shown(false)
    facts(event, listOfNotNull(event.location?.let { "Where" to it }, event.calendar?.let { "Calendar" to it }), event.notes)
  }

  private fun renderTodo(todo: Todo, now: Long) {
    val done = done(todo)
    head("list-checks", todo.title, todo.due?.let { formats.fromKey(it) }?.let { "Due ${formats.date(it)}" } ?: "No due date")
    if (done) pill("Done", "accent") else pill(formats.dueIn(todo.due, todo.overdue, now), if (todo.overdue) "warning" else "neutral")
    footer.shown(true)
    mark.shown(!done)
    markAgain.shown(done)
    markAgain.isSelected = done
    for (button in listOf(mark, markAgain)) {
      button.isEnabled = !busy
      button.alpha = if (busy) 0.5f else 1f
    }
    facts(todo, listOfNotNull("List" to "To-dos", if (todo.repeats) "Repeats" to "Comes back once it's done" else null), todo.notes, todo.links)
  }

  private fun head(iconName: String, titleText: String, whenLine: String) {
    if (icon.tag != iconName) {
      icon.removeAllViews()
      icon.tag = iconName
      icon.addView(ui.icon(iconName, 26f, "text"), ui.frame(ui.px(26), ui.px(26), Gravity.CENTER))
    }
    title.say(titleText)
    whenText.say(whenLine)
  }

  /** The status pill: accent for a coming event, warning for a late to-do, else neutral. */
  private fun pill(text: String?, tone: String) {
    pills.shown(text != null)
    pill.say(text)
    val (fill, stroke, color) = when (tone) {
      "accent" -> Triple("accent-soft", null, "accent")
      "warning" -> Triple("warning-soft", "warning-border", "warning")
      else -> Triple("panel-light", "border", "muted")
    }
    val clock = tone == "accent" && text != "Done"
    ui.bind(pill) { t ->
      pill.background = ui.shape(t[fill], 17f, stroke?.let { t[it] })
      pill.setTextColor(t[color])
      pill.setCompoundDrawablesWithIntrinsicBounds(if (clock) IconView.drawable("clock", ui.pxf(16f), t[color]) else null, null, null, null)
    }
  }

  /** Each fact under a divider, its label 96 px wide, then the notes as plain text that scrolls in place. */
  private fun facts(key: Any, rows: List<Pair<String, String>>, notes: String?, links: List<com.visor.frame.data.TodoLink> = emptyList()) {
    if (shown == key) return
    shown = key
    facts.removeAllViews()
    for ((label, value) in rows) {
      val row = ui.row(16f, center = false)
      row.addView(factLabel(label), ui.linear(ui.px(96), ui.wrap()))
      row.addView(ui.text(18f, "text", lines = 0).apply { text = value }, ui.linear(0, ui.wrap(), 1f))
      facts.addView(divided(row))
    }
    if (links.isNotEmpty()) facts.addView(divided(linkRows(links)))
    if (notes.isNullOrBlank()) return
    val block = ui.column(10f)
    block.addView(ui.text(15f, "muted").apply { text = "Notes" })
    val scroll = ScrollView(ui.context).apply { isVerticalScrollBarEnabled = false }
    scroll.addView(ui.text(17f, "text", lines = 0).apply {
      text = notes
      setLineSpacing(0f, 1.5f)
    })
    block.addView(Capped(ui.px(NOTES_MAX)).apply { addView(scroll) }, ui.linear(ui.match(), ui.wrap()))
    facts.addView(divided(block))
  }

  private fun factLabel(label: String) = ui.text(15f, "muted").apply {
    text = label
    setPadding(0, ui.px(2), 0, 0)
  }

  /**
   * A to-do's links, as the web frame's: a chat the frame can show opens its conversation; the
   * rest, web pages by their sites and chats it can't show, are named only.
   */
  private fun linkRows(links: List<com.visor.frame.data.TodoLink>): View {
    val row = ui.row(16f, center = false)
    row.addView(factLabel("Links"), ui.linear(ui.px(96), ui.wrap()))
    val list = ui.column()
    for (link in links) {
      val line = ui.row(12f)
      line.minimumHeight = ui.touch(48f)
      line.addView(ui.icon(if (link.kind == "web") "link" else "messageSquare", 20f, "dim"))
      line.addView(ui.text(18f, "text").name().apply { text = link.label }, ui.linear(0, ui.wrap(), 1f))
      link.chat?.let { chat ->
        line.addView(ui.icon("forward", 20f, "dim"))
        line.isClickable = true
        line.contentDescription = link.label
        ui.surface(line, null, 8f, pressed = "surface-active")
        line.setOnClickListener { onChat(chat) }
      }
      list.addView(line, ui.linear(ui.match(), ui.wrap()))
    }
    row.addView(list, ui.linear(0, ui.wrap(), 1f))
    return row
  }

  /** A frame that grows with what it holds up to `most` pixels, so the notes scroll past it. */
  private inner class Capped(private val most: Int) : FrameLayout(ui.context) {
    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) =
      super.onMeasure(widthMeasureSpec, MeasureSpec.makeMeasureSpec(most, MeasureSpec.AT_MOST))
  }

  private fun divided(content: View): View {
    val row = ui.column()
    row.addView(View(ui.context).also { line -> ui.bind(line) { line.setBackgroundColor(it["border-subtle"]) } }, ui.linear(ui.match(), ui.px(1)))
    content.pad(ui, 0f, 14f, 0f, 14f)
    row.addView(content, ui.linear(ui.match(), ui.wrap()))
    return row
  }

  private companion object {
    const val SETTLE_MS = 600L
    const val NOTES_MAX = 180
  }
}

/**
 * A chat Today lists, read-only: the owner's messages in bubbles on the right, Visor's beside its
 * mark, read again every few seconds while it shows, and in place of a composer a bar that starts
 * a voice satellite listening, whose request goes to this chat.
 */
class ChatDetail(private val ui: Ui, private val store: Store, private val actions: Actions, onBack: () -> Unit) : TabView {
  override val view: FrameLayout = ui.layer()
  private val screen = ui.column()
  private val linkCard = LinkCard(ui)
  // Each message's row, made once from its words (a reply's from its markdown, parsed once): a
  // poll that brings a new message makes its row, and the rest go back as they were.
  private val rows = HashMap<String, Pair<String, View>>()
  private val header = DetailHeader(ui, onBack, "Back to Today")
  private val working = ui.row(8f)
  private val list = ui.column(22f)
  private val scroll = ScrollView(ui.context)
  private val quiet = ui.text(20f, "muted", lines = 0)
  private val bar = ui.row(20f)
  private val barTitle = ui.text(18f, "text", 500)
  private val barText = ui.text(16f, "muted", lines = 2)
  private val talk = ui.button("Talk about it", primary = true, height = 64f, size = 19f)
  private val stop = ui.button("Stop listening", height = 64f, size = 19f)
  private val ring = ui.layer()
  private val lock = ui.icon("lock", 24f, "dim")
  private val main = Handler(Looper.getMainLooper())
  private var key: String? = null
  private var chat: Chat? = null
  private var gone = false
  private var failed = false
  private var reading = false
  private var shown: Any? = null
  // The satellite listening for this chat, and the voice section's `at` when it started.
  private var listening: Pair<String, String?>? = null
  private var listeningSince = 0L
  private var breathing: ValueAnimator? = null
  private val poll = object : Runnable {
    override fun run() {
      val current = key ?: return
      if (!view.isShown || gone) return
      read(current)
      main.postDelayed(this, POLL_MS)
    }
  }

  init {
    view.addView(screen, ui.frame(ui.match(), ui.match()))
    view.addView(linkCard.view, ui.frame(ui.match(), ui.match()))
    screen.addView(header.view, ui.linear(ui.match(), ui.px(104)))
    ui.surface(working, "accent-soft", 18f)
    working.pad(ui, 14f, 0f)
    working.addView(ui.dot("accent"))
    working.addView(ui.text(15f, "accent").apply { text = "Working" })
    header.end.addView(working, ui.linear(ui.wrap(), ui.px(36)))
    val body = ui.column(16f)
    body.pad(ui, 32f, 0f, 32f, 24f)
    scroll.isVerticalScrollBarEnabled = false
    scroll.isFillViewport = true
    list.gravity = Gravity.BOTTOM
    list.pad(ui, 24f, 0f, 24f, 20f)
    scroll.addView(list)
    body.addView(scroll, ui.linear(ui.match(), 0, 1f))
    body.addView(quiet, ui.linear(ui.match(), ui.wrap()))
    body.addView(buildBar(), ui.linear(ui.match(), ui.px(96)))
    screen.addView(body, ui.linear(ui.match(), 0, 1f))
  }

  private fun buildBar(): View {
    bar.pad(ui, 24f, 0f, 16f, 0f)
    val lead = ui.layer()
    lead.addView(lock, ui.frame(ui.wrap(), ui.wrap(), Gravity.CENTER))
    // Sentinel in a ring that breathes while the satellite listens.
    val mark = SentinelView(ui.context, ui.px(40))
    ui.bind(mark) { mark.theme(it) }
    ring.addView(mark, ui.frame(ui.px(40), ui.px(40), Gravity.CENTER))
    ui.bind(ring) { ring.background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setStroke(ui.px(3), it["accent"]) } }
    lead.addView(ring, ui.frame(ui.px(60), ui.px(60), Gravity.CENTER))
    bar.addView(lead, ui.linear(ui.px(60), ui.px(60)))
    val words = ui.column(2f)
    words.addView(barTitle)
    words.addView(barText)
    bar.addView(words, ui.linear(0, ui.wrap(), 1f))
    ui.bind(talk) { talk.setCompoundDrawablesWithIntrinsicBounds(IconView.drawable("mic", ui.pxf(24f), it["on-accent"]), null, null, null) }
    talk.compoundDrawablePadding = ui.px(10)
    talk.setOnClickListener { listen() }
    stop.setOnClickListener { stopListening() }
    bar.addView(talk, ui.linear(ui.wrap(), ui.touch(64f)))
    bar.addView(stop, ui.linear(ui.wrap(), ui.touch(64f)))
    return bar
  }

  /** Shows a chat and reads it at once, then every few seconds while it's on screen. */
  fun open(key: String) {
    if (this.key != key) {
      chat = null
      gone = false
      failed = false
      shown = null
      listening = null
      rows.clear()
    }
    linkCard.close()
    this.key = key
    main.removeCallbacks(poll)
    read(key)
    main.postDelayed(poll, POLL_MS)
  }

  fun backTo(tab: String) {
    header.back.contentDescription = "Back to $tab"
  }

  private fun read(current: String) {
    if (reading) return
    reading = true
    actions.chat(current) { next, status ->
      reading = false
      if (current != key) return@chat
      when {
        next != null -> {
          chat = next
          failed = false
        }
        status == 404 -> gone = true
        else -> failed = true
      }
      render(System.currentTimeMillis())
    }
  }

  private fun listen() {
    val current = key ?: return
    talk.isEnabled = false
    talk.alpha = 0.5f
    actions.listen(current) { satellite ->
      talk.isEnabled = true
      talk.alpha = 1f
      if (satellite == null || current != key) return@listen
      listening = satellite to store.voice?.at
      listeningSince = System.currentTimeMillis()
      render(System.currentTimeMillis())
    }
  }

  private fun stopListening() {
    val current = key ?: return
    listening = null
    render(System.currentTimeMillis())
    actions.stopListening(current)
  }

  override fun render(now: Long) {
    val current = chat
    // Listening ends once Home Assistant's exchange does, or after a minute without one.
    val voice = store.voice
    listening?.let { (_, at) ->
      if ((voice != null && voice.phase == Phase.IDLE && voice.at != at) || now - listeningSince > LISTEN_MS) listening = null
    }
    header.title.say(current?.title ?: "Chat")
    val state = when {
      gone -> "No longer on Today"
      current == null || current.running -> null
      else -> "Waiting on you"
    }
    header.subtitle.say(listOfNotNull(current?.on?.takeIf { !gone }?.let { "On $it" }, state).joinToString(" · "))
    header.subtitle.shown(header.subtitle.text.isNotEmpty())
    working.shown(current?.running == true && !gone)
    renderBar(current != null)
    quiet.say(
      when {
        current != null && current.messages.isEmpty() -> "No messages yet."
        current != null || gone -> null
        failed -> "Visor didn't answer. Trying again."
        else -> "Loading the conversation…"
      },
    )
    quiet.shown(quiet.text.isNotEmpty())
    val messages = current?.messages ?: emptyList()
    val content = messages to (listening != null)
    if (content == shown) return
    shown = content
    list.removeAllViews()
    rows.keys.retainAll(messages.mapTo(HashSet()) { it.id })
    for (message in messages) list.addView(rowOf(message), place(message.fromOwner))
    if (listening != null) list.addView(owner("Listening…", listeningBubble = true), place(true))
    // The latest message in view, as the conversation grows.
    scroll.post { scroll.fullScroll(View.FOCUS_DOWN) }
  }

  private fun renderBar(ready: Boolean) {
    val satellite = listening?.first
    // Voice answers only this Visor's chats, so one on a linked instance is only read here.
    val on = chat?.on
    lock.shown(satellite == null)
    ring.shown(satellite != null)
    talk.shown(satellite == null && !gone && on == null)
    talk.isEnabled = ready
    stop.shown(satellite != null)
    ui.surface(bar, "panel", 18f, if (satellite != null) "accent-border" else "border-subtle")
    when {
      gone -> {
        barTitle.say("No longer on Today")
        barText.say("This chat finished or moved on, so the frame no longer shows it.")
      }
      satellite != null -> {
        barTitle.say("Listening on $satellite")
        barText.say("Say your reply…")
      }
      on != null -> {
        barTitle.say("Read only here")
        barText.say("This chat is on $on. Answer it there.")
      }
      else -> {
        barTitle.say("Read only here")
        barText.say("Talk about it, and the Voice PE listens. What you say goes to this chat.")
      }
    }
    breathe(satellite != null)
  }

  /** The ring breathes while listening; with the system's animations off it holds still. */
  private fun breathe(on: Boolean) {
    if (!on) {
      breathing?.cancel()
      breathing = null
      ring.alpha = 1f
      ring.scaleX = 1f
      ring.scaleY = 1f
      return
    }
    if (breathing != null) return
    breathing = ValueAnimator.ofFloat(0f, 1f).apply {
      duration = BREATH_MS
      repeatCount = ValueAnimator.INFINITE
      repeatMode = ValueAnimator.REVERSE
      addUpdateListener {
        val t = it.animatedValue as Float
        ring.alpha = 0.55f + 0.45f * t
        ring.scaleX = 0.94f + 0.06f * t
        ring.scaleY = ring.scaleX
      }
      start()
    }
  }

  private fun owner(text: String, listeningBubble: Boolean = false): TextView = ui.text(19f, if (listeningBubble) "accent" else "text", lines = 0).apply {
    this.text = text
    maxWidth = ui.px(720)
    setLineSpacing(0f, 1.5f)
    pad(ui, 18f, 14f)
    if (listeningBubble) {
      ui.bind(this) { t ->
        background = GradientDrawable().apply {
          cornerRadius = ui.pxf(18f)
          setStroke(ui.px(2), t["accent-border"], ui.pxf(8f), ui.pxf(6f))
        }
      }
    } else {
      ui.surface(this, "border-subtle", 18f)
    }
  }

  private fun rowOf(message: ChatMessage): View {
    rows[message.id]?.let { (text, row) -> if (text == message.text) return row }
    val row = if (message.fromOwner) owner(message.text) else visor(message.text)
    rows[message.id] = message.text to row
    return row
  }

  private fun visor(text: String): View {
    val row = ui.row(14f, center = false)
    val mark = SentinelView(ui.context, ui.px(36))
    ui.bind(mark) { mark.theme(it) }
    row.addView(mark, ui.linear(ui.px(36), ui.px(36)))
    row.addView(ReplyView(ui, Markdown.parse(text), ::openLink), ui.linear(ui.wrap(), ui.wrap()))
    return row
  }

  /**
   * What a tapped link in a reply does: the frame has no browser and opens nothing, so its address
   * shows on a card. The one place to change it, say to send the link to Visor for the owner's
   * other devices.
   */
  private fun openLink(href: String, words: String) = linkCard.show(href, words)

  // The owner's on the right.
  private fun place(owner: Boolean) = LinearLayout.LayoutParams(ui.wrap(), ui.wrap()).apply {
    gravity = if (owner) Gravity.END else Gravity.START
  }

  private companion object {
    const val POLL_MS = 5000L
    const val LISTEN_MS = 60_000L
    const val BREATH_MS = 1300L
  }
}

/**
 * A link tapped in a chat: its address on a card over the conversation, since the frame has no
 * browser. A tap outside or Close closes it. The web frame's `LinkCard` is the same card.
 */
class LinkCard(private val ui: Ui) {
  val view: FrameLayout = ui.layer()
  private val card = ui.column(20f)
  private val title = ui.text(26f, "text", 600, lines = 3)
  private val address = ui.text(18f, "text", lines = 0)

  init {
    ui.bind(view) { view.setBackgroundColor(it["scrim"]) }
    view.isClickable = true
    view.contentDescription = "Close, outside the card"
    view.setOnClickListener { close() }
    card.isClickable = true
    ui.surface(card, "panel", 20f, "border")
    card.pad(ui, 32f, 28f, 32f, 32f)
    val head = ui.row(16f, center = false)
    val icon = ui.layer()
    ui.surface(icon, "panel-light", 14f)
    icon.addView(ui.icon("link", 26f, "text"), ui.frame(ui.px(26), ui.px(26), Gravity.CENTER))
    head.addView(icon, ui.linear(ui.px(56), ui.px(56)))
    val titles = ui.column(4f)
    titles.pad(ui, 0f, 2f, 0f, 0f)
    titles.addView(title)
    titles.addView(ui.text(18f, "muted", lines = 2).apply { text = "The frame has no browser, so open it on your phone or computer." })
    head.addView(titles, ui.linear(0, ui.wrap(), 1f))
    val close = ui.iconButton("close", "Close")
    close.setOnClickListener { close() }
    head.addView(close)
    card.addView(head)
    val fact = ui.row(16f, center = false)
    fact.addView(ui.text(15f, "muted").apply {
      text = "Address"
      setPadding(0, ui.px(2), 0, 0)
    }, ui.linear(ui.px(96), ui.wrap()))
    fact.addView(address, ui.linear(0, ui.wrap(), 1f))
    val divided = ui.column()
    divided.addView(View(ui.context).also { line -> ui.bind(line) { line.setBackgroundColor(it["border-subtle"]) } }, ui.linear(ui.match(), ui.px(1)))
    fact.pad(ui, 0f, 14f, 0f, 14f)
    divided.addView(fact, ui.linear(ui.match(), ui.wrap()))
    card.addView(divided, ui.linear(ui.match(), ui.wrap()))
    view.addView(card, ui.frame(ui.px(640), ui.wrap(), Gravity.CENTER_HORIZONTAL or Gravity.TOP).apply { topMargin = ui.px(120) })
    view.shown(false)
  }

  /** Shows `href`, titled by the link's words unless they're only the address again. */
  fun show(href: String, words: String) {
    title.say(if (words.isNotBlank() && words != href) words else "Link")
    address.say(href)
    view.shown(true)
    // It rises 12 px as it fades in, as the to-do's card does.
    card.alpha = 0f
    card.translationY = ui.pxf(Fades.RISE)
    card.animate().alpha(1f).translationY(0f).setDuration(Fades.DETAIL_MS).onLayer(card).start()
  }

  fun close() = view.shown(false)
}

/**
 * Today's, Weather's and the servers' details: the chat, the weather and a server's hour as
 * screens, events and to-dos as a card.
 */
class TodayScreens(ui: Ui, store: Store, formats: Formats, actions: Actions, onChat: (String) -> Unit = {}, onBack: () -> Unit) {
  private val chat = ChatDetail(ui, store, actions, onBack)
  private val weather = WeatherDetail(ui, store, formats, onBack)
  private val server = ServerDetail(ui, store, formats, onBack)
  val modal = ItemModal(ui, store, formats, actions, onBack, onChat)

  /** The full screens, in place of the tab. */
  val screens: List<TabView> = listOf(chat, weather, server)

  fun of(kind: DetailKind?): TabView? = when (kind) {
    DetailKind.CHAT -> chat
    DetailKind.WEATHER -> weather
    DetailKind.SERVER -> server
    DetailKind.EVENT, DetailKind.TODO -> modal
    else -> null
  }

  /** Shows the one `detail` names, if it's one of these, its way back naming `tab`. */
  fun show(detail: Detail?, tab: String) {
    for (screen in screens) screen.view.shown(screen === of(detail?.kind))
    modal.view.shown(isModal(detail?.kind))
    when (detail?.kind) {
      DetailKind.CHAT -> chat.apply { backTo(tab) }.open(detail.id)
      DetailKind.WEATHER -> weather.backTo(tab)
      DetailKind.SERVER -> server.apply { backTo(tab) }.open(detail.id)
      DetailKind.EVENT, DetailKind.TODO -> modal.open(detail.kind, detail.id)
      else -> Unit
    }
  }

  companion object {
    /** An event's or a to-do's card lies over the tab rather than in its place. */
    fun isModal(kind: DetailKind?) = kind == DetailKind.EVENT || kind == DetailKind.TODO
  }
}
