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
import com.visor.frame.calendar.CalendarItem
import com.visor.frame.calendar.CalendarLogic
import com.visor.frame.data.Chat
import com.visor.frame.data.ChatMessage
import com.visor.frame.data.Event
import com.visor.frame.data.LinkedInstance
import com.visor.frame.data.Phase
import com.visor.frame.data.Store
import com.visor.frame.data.Todo
import com.visor.frame.generated.CalendarKind
import com.visor.frame.logic.Formats
import com.visor.frame.logic.Markdown
import com.visor.frame.logic.Qr
import com.visor.frame.logic.QrCode

class ItemModal(
  private val ui: Ui,
  private val store: Store,
  private val formats: Formats,
  private val actions: Actions,
  private val onClose: () -> Unit,
  private val onChat: (String) -> Unit = {},
) :
  TabView {
  private val modal = ModalFrame(ui, centered = false) { onClose() }
  override val view: FrameLayout = modal.view
  private val card = modal.card
  private val pills = ui.row(8f)
  private val pill = ui.text(15f, "accent", 500)
  private val facts = ui.column()
  private val footer = ui.row(12f)
  private val mark = ui.button("Mark done", primary = true, height = 60f, size = 19f)
  private val markAgain = ui.button("Mark not done", height = 60f, size = 19f)
  private val openChat = ui.button("Open conversation", primary = true, height = 60f, size = 19f)
  private var kind: DetailKind? = null
  private var id: String? = null
  // The item as Today last listed it, so the card doesn't empty when an event ends or a ticked
  // to-do leaves the list.
  private var lastEvent: Event? = null
  private var lastTodo: Todo? = null
  private var calendarItem: CalendarItem? = null
  private var onCalendarTodo: ((String, Boolean) -> Unit)? = null
  private var marked: Boolean? = null
  private var busy = false
  private var shown: Any? = null

  init {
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
    openChat.setOnClickListener { calendarItem?.chat?.takeIf { it.readable }?.let { onChat(it.key) } }
    openChat.shown(false)
    footer.addView(openChat, ui.linear(0, ui.touch(60f), 1f))
    val dismiss = ui.button("Close", height = 60f, size = 19f)
    dismiss.setOnClickListener { onClose() }
    footer.addView(dismiss, ui.linear(ui.px(168), ui.touch(60f)))
    card.addView(footer, ui.linear(ui.match(), ui.wrap()))
  }

  fun open(kind: DetailKind, id: String) {
    if (this.kind != kind || this.id != id) {
      lastEvent = null
      lastTodo = null
      calendarItem = null
      onCalendarTodo = null
      marked = null
      shown = null
      modal.rise()
    }
    this.kind = kind
    this.id = id
  }

  fun openCalendar(item: CalendarItem, onTodo: (String, Boolean) -> Unit) {
    calendarItem = item
    onCalendarTodo = onTodo
    lastEvent = null
    lastTodo = item.todo?.let { Todo(it.id, item.title, it.due, it.overdue, it.done, it.notes, it.repeats, it.links) }
    marked = null
    shown = null
    kind = DetailKind.CALENDAR_ITEM
    id = item.todo?.id ?: item.id
    modal.rise()
  }

  private fun toggle() {
    val todo = store.today?.todos?.firstOrNull { it.id == id } ?: lastTodo ?: return
    if (busy) return
    val next = !done(todo)
    busy = true
    marked = next
    onCalendarTodo?.invoke(todo.id, next)
    render(System.currentTimeMillis())
    actions.setTodo(todo.id, todo.title, next) {
      marked = null
      onCalendarTodo?.invoke(todo.id, !next)
      render(System.currentTimeMillis())
    }
    view.postDelayed({
      busy = false
      render(System.currentTimeMillis())
    }, SETTLE_MS)
  }

  private fun done(todo: Todo) = marked ?: store.today?.todos?.firstOrNull { it.id == todo.id }?.done ?: todo.done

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
      DetailKind.CALENDAR_ITEM -> {
        val item = calendarItem ?: return onClose()
        renderCalendarItem(item, now)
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
    openChat.shown(false)
    facts(event, listOfNotNull(event.location?.let { "Where" to it }, event.calendar?.let { "Calendar" to it }), event.notes)
  }

  private fun renderCalendarItem(item: CalendarItem, now: Long) {
    when {
      item.isEvent -> {
        val dayAt = formats.fromKey(item.day) ?: item.start ?: now
        val start = item.start ?: dayAt
        val dayText = formats.dayName(if (item.allDay || item.continues) dayAt else start, now)
        val whenLine = when {
          item.allDay -> "$dayText, all day"
          item.continues -> "$dayText, continues"
          else -> "$dayText, ${formats.span(start, item.end)}"
        }
        head(CalendarLogic.iconName(item), item.title, whenLine, item.color)
        val end = item.end
        when {
          end != null && end <= now -> pill("Ended", "neutral")
          item.start != null && item.start <= now -> if (item.allDay) pill(null, "neutral") else pill("Now", "accent")
          item.start != null -> pill(Formats.until(item.start - now).replaceFirstChar { it.uppercase() }, "accent")
          else -> pill(null, "neutral")
        }
        footer.shown(false)
        openChat.shown(false)
        val rows = listOfNotNull(
          item.location?.let { "Where" to it },
          item.calendar?.let { "Calendar" to it },
          item.reminderLabel?.let { "Reminder" to it },
        )
        facts(item, rows, item.notes)
      }
      item.kind == CalendarKind.TODO -> {
        val todo = store.today?.todos?.firstOrNull { it.id == item.todo?.id } ?: lastTodo ?: return onClose()
        renderTodo(todo, now, item.color)
      }
      item.kind == CalendarKind.SNOOZED -> {
        val wake = item.start ?: now
        head("alarmClock", item.title, "Wakes ${formats.dayName(wake, now)}, ${formats.clockWithPeriod(wake)}", item.color)
        if (wake > now) pill("Wakes ${Formats.until(wake - now)}", "accent") else pill("Ready", "neutral")
        val readable = item.chat?.readable == true
        footer.shown(readable)
        mark.shown(false)
        markAgain.shown(false)
        openChat.shown(readable)
        val rows = listOfNotNull(
          "Status" to "Snoozed conversation",
          item.chat?.ref?.let { "Ticket" to it },
        )
        facts(item, rows, if (readable) null else "Open Visor to reply or unsnooze.")
      }
      item.kind == CalendarKind.RUN -> {
        val cron = item.cron
        val start = item.start ?: now
        val subtitle = cron?.runsLabel ?: "${formats.dayName(start, now)}, ${formats.clockWithPeriod(start)}"
        head("clock", item.title, subtitle, item.color)
        if (start > now) pill(Formats.until(start - now).replaceFirstChar { it.uppercase() }, "accent") else pill(null, "neutral")
        footer.shown(false)
        openChat.shown(false)
        val rows = listOfNotNull(
          cron?.schedule?.let { "Schedule" to it },
          cron?.timeZone?.let { "Time zone" to it },
          cron?.nextRun?.let { "Next run" to "${formats.dayName(it, now)}, ${formats.clockWithPeriod(it)}" },
        )
        val timesText = cron?.runTimes?.takeIf { it.isNotEmpty() }?.joinToString("  ·  ") { formats.clockWithPeriod(it) }
        facts(item, rows, timesText, notesLabel = "Run times")
      }
    }
  }

  private fun renderTodo(todo: Todo, now: Long, tint: Int? = null) {
    val done = done(todo)
    head("list-checks", todo.title, todo.due?.let { formats.fromKey(it) }?.let { "Due ${formats.date(it)}" } ?: "No due date", tint)
    if (done) pill("Done", "accent") else pill(formats.dueIn(todo.due, todo.overdue, now), if (todo.overdue) "warning" else "neutral")
    footer.shown(true)
    openChat.shown(false)
    mark.shown(!done)
    markAgain.shown(done)
    markAgain.isSelected = done
    for (button in listOf(mark, markAgain)) {
      button.isEnabled = !busy
      button.alpha = if (busy) 0.5f else 1f
    }
    facts(todo, listOfNotNull("List" to "To-dos", if (todo.repeats) "Repeats" to "Comes back once it's done" else null), todo.notes, todo.links)
  }

  private fun head(iconName: String, titleText: String, whenLine: String, tint: Int? = null) {
    modal.icon(iconName, tint)
    modal.title.say(titleText)
    modal.subtitle.say(whenLine)
  }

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

  private fun facts(
    key: Any,
    rows: List<Pair<String, String>>,
    notes: String?,
    links: List<com.visor.frame.data.TodoLink> = emptyList(),
    notesLabel: String = "Notes",
  ) {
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
    block.addView(ui.text(15f, "muted").apply { text = notesLabel })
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

class ChatDetail(private val ui: Ui, private val store: Store, private val actions: Actions, onBack: () -> Unit) : TabView {
  override val view: FrameLayout = ui.layer()
  private val screen = ui.column()
  private val linkCard = LinkCard(ui)
  // Each message's row, made once from its words (a reply's from its markdown, parsed once): a
  // poll that brings a new message makes its row, and the rest go back as they were.
  private val rows = HashMap<String, Pair<ChatMessage, View>>()
  private val header = DetailHeader(ui, onBack, "Back to Today")
  private val on = ui.layer()
  private var onShown: LinkedInstance? = null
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
    header.view.addView(on, 1)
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
    val mark = MascotView(ui.context, ui.px(40))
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
    val badge = current?.instance?.takeIf { !gone }
    if (badge != onShown) {
      onShown = badge
      on.removeAllViews()
      badge?.let { on.addView(ui.instanceBadge(it)) }
    }
    on.shown(badge != null)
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
    if (listening != null) list.addView(listeningBubble(), place(true))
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

  private fun owner(text: String): View = ui.layer().apply {
    pad(ui, 18f, 14f)
    ui.surface(this, "border-subtle", 18f)
    addView(ReplyView(ui, Markdown.parse(text), "bg", ui.px(OWNER_WIDTH), ::openLink), ui.frame(ui.wrap(), ui.wrap()))
  }

  private fun listeningBubble(): TextView = ui.text(19f, "accent", lines = 0).apply {
    text = "Listening…"
    setLineSpacing(0f, 1.5f)
    pad(ui, 18f, 14f)
    ui.bind(this) { t ->
      background = GradientDrawable().apply {
        cornerRadius = ui.pxf(18f)
        setStroke(ui.px(2), t["accent-border"], ui.pxf(8f), ui.pxf(6f))
      }
    }
  }

  private fun rowOf(message: ChatMessage): View {
    rows[message.id]?.let { (shown, row) -> if (shown == message) return row }
    val instance = message.instance
    val row = when {
      message.fromOwner -> owner(message.text)
      instance != null -> report(message.text, instance)
      else -> visor(message.text)
    }
    rows[message.id] = message to row
    return row
  }

  private fun report(text: String, instance: LinkedInstance): View {
    val row = ui.row(14f, center = false)
    row.addView(ui.instanceBadge(instance), ui.linear(ui.px(36), ui.px(36)))
    val words = ui.column(4f)
    words.addView(ui.text(16f, "text", 600).apply { this.text = instance.name }, ui.linear(ui.wrap(), ui.wrap()))
    words.addView(ReplyView(ui, Markdown.parse(text), onLink = ::openLink), ui.linear(ui.wrap(), ui.wrap()))
    row.addView(words, ui.linear(ui.wrap(), ui.wrap()))
    return row
  }

  private fun visor(text: String): View {
    val row = ui.row(14f, center = false)
    val mark = MascotView(ui.context, ui.px(36))
    ui.bind(mark) { mark.theme(it) }
    row.addView(mark, ui.linear(ui.px(36), ui.px(36)))
    row.addView(ReplyView(ui, Markdown.parse(text), onLink = ::openLink), ui.linear(ui.wrap(), ui.wrap()))
    return row
  }

  private fun openLink(href: String, words: String) = linkCard.show(href, words)

  private fun place(owner: Boolean) = LinearLayout.LayoutParams(ui.wrap(), ui.wrap()).apply {
    gravity = if (owner) Gravity.END else Gravity.START
  }

  private companion object {
    const val POLL_MS = 5000L
    const val LISTEN_MS = 60_000L
    const val BREATH_MS = 1300L
    const val OWNER_WIDTH = 720 - 2 * 18
  }
}

class LinkCard(private val ui: Ui) {
  private val modal = ModalFrame(ui, centered = true, subtitleLines = 2) { close() }
  val view: FrameLayout get() = modal.view
  private val image = QrView(ui)
  private val address = ui.text(18f, "muted", lines = 3)
  private val main = Handler(Looper.getMainLooper())
  private var href: String? = null
  private var kept: Pair<String, QrCode?>? = null

  init {
    modal.icon("link")
    modal.subtitle.text = "The frame has no browser: scan the code with your phone."
    image.contentDescription = "QR code of the address"
    address.gravity = Gravity.CENTER_HORIZONTAL
    val body = ui.column(14f)
    body.gravity = Gravity.CENTER_HORIZONTAL
    body.addView(image, ui.linear(ui.wrap(), ui.wrap()))
    body.addView(address, ui.linear(ui.match(), ui.wrap()))
    modal.card.addView(body, ui.linear(ui.match(), ui.wrap()))
    val dismiss = ui.button("Close", height = 60f, size = 19f)
    dismiss.setOnClickListener { close() }
    modal.card.addView(dismiss, ui.linear(ui.match(), ui.touch(60f)))
  }

  fun show(href: String, words: String) {
    this.href = href
    val title = if (words.isNotBlank() && words != href) words else "Link"
    modal.title.say(if (title.length > TITLE_MAX) title.take(TITLE_MAX - 1) + "…" else title)
    address.say(href)
    val known = kept?.takeIf { it.first == href }
    image.code = known?.second
    image.shown(known == null || known.second != null)
    view.shown(true)
    modal.rise()
    if (known == null) encode(href)
  }

  // A long address's code takes a moment on the frame: never on the main thread.
  private fun encode(text: String) {
    Thread {
      val code = Qr.encode(text)
      main.post {
        kept = text to code
        if (href != text) return@post
        image.code = code
        image.shown(code != null)
      }
    }.start()
  }

  fun close() {
    href = null
    view.shown(false)
  }

  private companion object {
    const val TITLE_MAX = 90
  }
}

class TodayScreens(ui: Ui, store: Store, formats: Formats, actions: Actions, onChat: (String) -> Unit = {}, onBack: () -> Unit) {
  private val chat = ChatDetail(ui, store, actions, onBack)
  private val weather = WeatherDetail(ui, store, formats, onBack)
  private val server = ServerDetail(ui, store, formats, onBack)
  val modal = ItemModal(ui, store, formats, actions, onBack, onChat)

  val screens: List<TabView> = listOf(chat, weather, server)

  fun of(kind: DetailKind?): TabView? = when (kind) {
    DetailKind.CHAT -> chat
    DetailKind.WEATHER -> weather
    DetailKind.SERVER -> server
    DetailKind.EVENT, DetailKind.TODO, DetailKind.CALENDAR_ITEM -> modal
    else -> null
  }

  fun show(detail: Detail?, tab: String) {
    for (screen in screens) screen.view.shown(screen === of(detail?.kind))
    modal.view.shown(isModal(detail?.kind))
    when (detail?.kind) {
      DetailKind.CHAT -> chat.apply { backTo(tab) }.open(detail.id)
      DetailKind.WEATHER -> weather.backTo(tab)
      DetailKind.SERVER -> server.apply { backTo(tab) }.open(detail.id)
      DetailKind.EVENT, DetailKind.TODO -> modal.open(detail.kind, detail.id)
      DetailKind.CALENDAR_ITEM -> Unit
      else -> Unit
    }
  }

  companion object {
    fun isModal(kind: DetailKind?) = kind == DetailKind.EVENT || kind == DetailKind.TODO || kind == DetailKind.CALENDAR_ITEM
  }
}
