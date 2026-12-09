package com.visor.frame.ui

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.TextPaint
import android.text.TextUtils
import android.text.style.ForegroundColorSpan
import android.view.Gravity
import android.view.MotionEvent
import android.view.SoundEffectConstants
import android.view.View
import android.view.ViewConfiguration
import com.visor.frame.generated.FrameCopy
import com.visor.frame.logic.Agenda
import com.visor.frame.logic.Formats

fun Ui.emptyState(icon: String, title: String, detail: String): View {
  val column = column(4f).apply { gravity = Gravity.CENTER_HORIZONTAL }
  val mark = layer()
  bind(mark) { mark.background = shape(it["accent-soft"], 999f) }
  mark.addView(icon(icon, 28f, "accent"), frame(px(28), px(28), Gravity.CENTER))
  column.addView(mark, linear(px(56), px(56)).apply { bottomMargin = px(8) })
  column.addView(text(20f, "text", 600, lines = 0).apply {
    text = title
    gravity = Gravity.CENTER
  })
  column.addView(text(17f, "muted", lines = 0).apply {
    text = detail
    gravity = Gravity.CENTER
  })
  return column
}

class NextUpCard(private val deps: CardDeps, private val idle: Boolean = false) : CardView {
  private val ui = deps.ui
  private val frame = Card(ui, "Next up", "calendar")
  private val pill = ui.text(16f, "accent", 600)
  private val event = ui.column(6f)
  private val title = ui.text(44f, "text", 600).name()
  private val time = ui.text(20f, "muted")
  private val then = ui.text(18f, "text").name()
  private val empty = ui.emptyState("calendarCheck", FrameCopy.FREE_TODAY, FrameCopy.NOTHING_ELSE_TODAY)
  private val line = DayLineView(
    ui.context,
    ui,
    if (idle) "bg-solid" else "panel",
    if (idle) null else { id -> deps.onScreen(Screen(detail = Detail(DetailKind.EVENT, id))) },
  )
  private var owner: String? = null
  private var next: String? = null
  private var following: String? = null
  private var thenFits = true
  private val eventView: View
  private var timeFits = true
  override val view: View get() = frame.view

  init {
    if (idle) deps.overPhoto(frame.view)
    frame.view.pad(ui, 28f, 22f, 28f, 16f)
    frame.heading?.addView(View(ui.context), ui.linear(0, 0, 1f))
    frame.heading?.addView(pill)
    pill.gravity = Gravity.CENTER_VERTICAL
    pill.compoundDrawablePadding = ui.px(8)
    pill.pad(ui, 14f, 6f)
    ui.bind(pill) {
      pill.background = ui.shape(it["accent-soft"], 999f)
      pill.setCompoundDrawablesWithIntrinsicBounds(IconView.drawable("clock", ui.pxf(16f), it["accent"]), null, null, null)
    }
    title.letterSpacing = -0.01f
    event.gravity = Gravity.CENTER_VERTICAL
    val shown = ui.column(6f)
    shown.addView(title)
    shown.addView(time)
    if (!idle) {
      ui.surface(shown, null, 12f, pressed = "surface-active")
      shown.isClickable = true
      shown.setOnClickListener { next?.let { deps.onScreen(Screen(detail = Detail(DetailKind.EVENT, it))) } }
    }
    event.addView(shown, ui.linear(ui.match(), ui.wrap()))
    then.gravity = Gravity.CENTER_VERTICAL
    then.minHeight = ui.touch(48f)
    if (!idle) {
      ui.surface(then, null, 12f, pressed = "surface-active")
      then.setOnClickListener { following?.let { deps.onScreen(Screen(detail = Detail(DetailKind.EVENT, it))) } }
    }
    event.addView(then, ui.linear(ui.match(), ui.wrap()))
    frame.view.addView(event, ui.linear(ui.match(), 0, 1f))
    val center = ui.layer()
    center.addView(empty, ui.frame(ui.match(), ui.wrap(), Gravity.CENTER))
    frame.view.addView(center, ui.linear(ui.match(), 0, 1f))
    frame.view.addView(line, ui.linear(ui.match(), ui.px(78)))
    empty.tag = center
    eventView = shown
  }

  override fun fit(width: Int, height: Int) {
    val inner = width - frame.view.paddingLeft - frame.view.paddingRight
    // Under the title row, less the day's line and the card's 4 px gaps around the event.
    val room = height - frame.view.paddingTop - frame.view.paddingBottom - (frame.heading?.naturalHeight(inner) ?: 0) - ui.px(78 + 8)
    val gap = ui.px(6)
    val timeTall = time.lineHeight() + gap
    val thenTall = ui.touch(48f) + gap
    thenFits = room >= ui.textPx(32f) * LINE + timeTall + thenTall
    timeFits = room >= ui.textPx(20f) * LINE + timeTall
    val left = room - (if (timeFits) timeTall else 0) - (if (thenFits) thenTall else 0)
    title.sizePx((left / LINE).coerceIn(ui.textPx(20f), ui.textPx(44f)))
    bind(System.currentTimeMillis())
  }

  override fun retitle(title: String?, icon: String?) {
    owner = title
    frame.retitle(title, icon)
  }

  override fun bind(now: Long) {
    val events = deps.store.today?.events ?: emptyList()
    val weather = deps.store.weather
    val (upcoming, after, allDay) = Agenda.nextUp(events, now)
    next = upcoming?.id
    if (idle) view.shown(upcoming != null)
    frame.title?.text = owner ?: if (upcoming != null) "Next up" else "Today"
    event.shown(upcoming != null)
    (empty.tag as View).shown(upcoming == null)
    pill.shown(upcoming != null)
    if (upcoming != null) {
      pill.say(if (upcoming.start > now) "In ${Formats.lasted(upcoming.start - now)}" else "On now")
      title.say(upcoming.title)
      time.say(listOfNotNull(deps.formats.span(upcoming.start, upcoming.end), upcoming.calendar).joinToString(" · "))
      val muted = ui.tokens["muted"]
      then.text = when {
        after != null -> words(muted, "Then", " ${after.title} ", "at ${deps.formats.clockWithPeriod(after.start)}")
        allDay.isNotEmpty() -> words(muted, "All day", " ${allDay.joinToString(", ") { it.title }}", "")
        else -> ""
      }
      then.shown(thenFits && then.text.isNotEmpty())
      then.isClickable = after != null && !idle
      then.contentDescription = after?.title
      following = after?.id
      time.shown(timeFits)
      eventView.contentDescription = upcoming.title
    }
    line.set(Agenda.dayLine(events, now, weather?.sunrise, weather?.sunset, deps.formats))
  }

  private fun words(muted: Int, before: String, middle: String, after: String): CharSequence {
    val text = SpannableStringBuilder(before).append(middle).append(after)
    text.setSpan(ForegroundColorSpan(muted), 0, before.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
    text.setSpan(ForegroundColorSpan(muted), before.length + middle.length, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
    return text
  }
}

class DayLineView(
  context: Context,
  private val ui: Ui,
  private val ring: String = "panel",
  private val onOpen: ((String) -> Unit)? = null,
) : View(context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val label = TextPaint(Paint.ANTI_ALIAS_FLAG)
  private val rect = RectF()
  private val track = Path()
  private val slop = ViewConfiguration.get(context).scaledTouchSlop
  private var line: Agenda.DayLine? = null
  private var moon: android.graphics.drawable.Drawable? = null
  private var moonColor = 0
  private var titles: Array<CharSequence?> = emptyArray()
  private var titlesLine: Agenda.DayLine? = null
  private var titlesWidth = 0f
  private var pressedId: String? = null
  private var downX = 0f
  private var downY = 0f

  fun set(value: Agenda.DayLine) {
    if (value == line) return
    line = value
    if (pressedId != null && value.blocks.none { it.id == pressedId }) pressedId = null
    contentDescription = "The rest of today" + if (value.blocks.isEmpty()) ", nothing on" else ": " + value.blocks.joinToString(", ") { it.title }
    invalidate()
  }

  private fun hit(x: Float, y: Float): String? {
    val current = line ?: return null
    val touch = ui.touch(48f).toFloat()
    return Agenda.hitBlock(current.blocks, x, y, width.toFloat(), touch, touch)
  }

  private fun setPressedBlock(id: String?) {
    if (pressedId == id) return
    pressedId = id
    invalidate()
  }

  override fun performClick(): Boolean {
    super.performClick()
    return true
  }

  override fun onTouchEvent(event: MotionEvent): Boolean {
    val open = onOpen ?: return false
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        val target = hit(event.x, event.y) ?: return false
        downX = event.x
        downY = event.y
        setPressedBlock(target)
        return true
      }
      MotionEvent.ACTION_MOVE -> {
        val target = pressedId ?: return false
        if (kotlin.math.abs(event.x - downX) > slop || kotlin.math.abs(event.y - downY) > slop || hit(event.x, event.y) != target) {
          setPressedBlock(null)
        }
        return pressedId != null
      }
      MotionEvent.ACTION_UP -> {
        val target = pressedId ?: return false
        setPressedBlock(null)
        if (hit(event.x, event.y) == target) {
          playSoundEffect(SoundEffectConstants.CLICK)
          performClick()
          open(target)
        }
        return true
      }
      MotionEvent.ACTION_CANCEL -> {
        setPressedBlock(null)
        return false
      }
    }
    return false
  }

  override fun onDraw(canvas: Canvas) {
    val line = line ?: return
    val t = ui.tokens
    val w = width.toFloat()
    drawTrack(canvas, line, w)
    drawBlocks(canvas, line, w)
    line.dusk?.let { at ->
      val size = ui.pxf(16f)
      val icon = moon?.takeIf { moonColor == t["dim"] } ?: IconView.drawable("moon", size, t["dim"])
      moon = icon
      moonColor = t["dim"]
      icon.setBounds((at * w - size / 2).toInt(), ui.px(8), (at * w + size / 2).toInt(), ui.px(8) + size.toInt())
      icon.draw(canvas)
    }
    val x = line.now * w
    paint.style = Paint.Style.FILL
    paint.color = t["accent"]
    canvas.drawRect(x - ui.pxf(1f), 0f, x + ui.pxf(1f), ui.pxf(50f), paint)
    paint.color = t[ring]
    canvas.drawCircle(x, ui.pxf(42f), ui.pxf(8f), paint)
    paint.color = t["accent"]
    canvas.drawCircle(x, ui.pxf(42f), ui.pxf(5f), paint)
    label.textSize = ui.textPx(14f)
    label.typeface = ui.font(400)
    label.color = t["dim"]
    label.textAlign = Paint.Align.CENTER
    for ((at, text) in line.hours) canvas.drawText(text, at * w, ui.pxf(56f) - label.ascent(), label)
  }

  private fun drawTrack(canvas: Canvas, line: Agenda.DayLine, w: Float) {
    val t = ui.tokens
    rect.set(0f, ui.pxf(38f), w, ui.pxf(46f))
    track.reset()
    track.addRoundRect(rect, ui.pxf(4f), ui.pxf(4f), Path.Direction.CW)
    canvas.save()
    canvas.clipPath(track)
    paint.style = Paint.Style.FILL
    paint.color = t["border-strong"]
    canvas.drawRect(rect, paint)
    paint.color = t["panel-light"]
    for (night in line.nights) canvas.drawRect(night.from * w, rect.top, night.to * w, rect.bottom, paint)
    canvas.restore()
  }

  private fun drawBlocks(canvas: Canvas, line: Agenda.DayLine, w: Float) {
    val t = ui.tokens
    val radius = ui.pxf(8f)
    label.textSize = ui.textPx(14f)
    label.typeface = ui.font(500)
    label.color = t["text"]
    label.textAlign = Paint.Align.LEFT
    if (titlesLine !== line || titlesWidth != w) {
      titles = arrayOfNulls(line.blocks.size)
      titlesLine = line
      titlesWidth = w
    }
    for ((index, block) in line.blocks.withIndex()) {
      val pressed = block.id == pressedId
      rect.set(block.from * w, 0f, block.to * w, ui.pxf(30f))
      paint.style = Paint.Style.FILL
      paint.color = t[if (pressed) "surface-active" else "info-soft"]
      canvas.drawRoundRect(rect, radius, radius, paint)
      paint.style = Paint.Style.STROKE
      paint.strokeWidth = ui.pxf(1f)
      paint.color = t[if (pressed) "accent-border" else "info-border"]
      rect.inset(ui.pxf(0.5f), ui.pxf(0.5f))
      canvas.drawRoundRect(rect, radius, radius, paint)
      if (block.to - block.from < 0.04f) continue
      val room = rect.width() - ui.pxf(14f)
      val title = titles[index] ?: TextUtils.ellipsize(block.title, label, room, TextUtils.TruncateAt.END).also { titles[index] = it }
      canvas.drawText(title, 0, title.length, rect.left + ui.pxf(7f), ui.pxf(15f) - (label.ascent() + label.descent()) / 2, label)
    }
  }
}
