package com.visor.frame.ui

import android.animation.TimeAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.text.SpannableString
import android.text.Spanned
import android.text.style.ForegroundColorSpan
import android.text.style.ReplacementSpan
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import com.visor.frame.data.Phase
import com.visor.frame.data.Voice
import com.visor.frame.logic.Motion
import com.visor.frame.logic.Panel
import com.visor.frame.theme.Tokens

/** The voice meter: fifteen pixel bars that follow the voice, still at an eighth when quiet. */
class BarsView(context: Context, private val ui: Ui) : View(context) {
  private val paint = Paint()
  private val heights = FloatArray(Motion.BARS) { 0.125f }
  var color = 0

  fun set(phase: Phase, t: Long, reduced: Boolean) {
    var changed = false
    for (i in heights.indices) {
      val next = Motion.bar(i, phase, t, reduced)
      if (next != heights[i]) {
        heights[i] = next
        changed = true
      }
    }
    if (changed) invalidate()
  }

  override fun onDraw(canvas: Canvas) {
    paint.color = color
    val bar = ui.pxf(10f)
    val gap = ui.pxf(5f)
    val total = Motion.BARS * bar + (Motion.BARS - 1) * gap
    var x = (width - total) / 2
    for (h in heights) {
      val height = this.height * h
      val top = (this.height - height) / 2
      canvas.drawRect(x, top, x + bar, top + height, paint)
      x += bar + gap
    }
  }
}

/** The thinking spinner: an open ring in the accent, turning. */
class SpinnerView(context: Context, private val ui: Ui) : View(context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeCap = Paint.Cap.ROUND
    strokeWidth = 2.5f
  }
  private val arc = AndroidPathSink().also { SvgPath.draw("M21 12a9 9 0 1 1-6.219-8.56", it) }.path
  var turn = 0f
    set(value) {
      if (field == value) return
      field = value
      invalidate()
    }

  override fun onDraw(canvas: Canvas) {
    paint.color = ui.tokens["accent"]
    val scale = width / 24f
    canvas.save()
    canvas.rotate(turn, width / 2f, height / 2f)
    canvas.scale(scale, scale)
    canvas.drawPath(arc, paint)
    canvas.restore()
  }
}

/** The listening caret, drawn inline after what was heard, on or off without relaying the text. */
class CaretSpan(private val ui: Ui) : ReplacementSpan() {
  var visible = true
  private val rect = RectF()

  override fun getSize(paint: Paint, text: CharSequence?, start: Int, end: Int, fm: Paint.FontMetricsInt?) = ui.px(7)

  override fun draw(canvas: Canvas, text: CharSequence?, start: Int, end: Int, x: Float, top: Int, y: Int, bottom: Int, paint: Paint) {
    if (!visible) return
    val color = paint.color
    paint.color = ui.tokens["accent"]
    rect.set(x + ui.pxf(4f), y - paint.textSize * 0.85f, x + ui.pxf(7f), y + paint.textSize * 0.15f)
    canvas.drawRect(rect, paint)
    paint.color = color
  }
}

/**
 * Sentinel with what the satellite heard and what Visor said: full screen over the dashboard, or
 * docked over the photos (and the night clock, staying dark there in any theme). Its one loop runs
 * only during a phase, and samples [Motion]: the pupil steps a mark pixel at a time, the halo's
 * opacity follows, the bars meter the voice, and a reply's words come up one after another.
 */
class VoiceScreen(private val ui: Ui, private val onClose: () -> Unit, private val reduced: () -> Boolean, panel: () -> Panel) {
  val view: FrameLayout = ui.layer()
  private val full = Layout(ui, true, panel)
  private val docked = Layout(ui, false, panel)
  private var voice: Voice? = null
  private var isFull = false
  private var night = false
  private var start = 0L
  private val loop = TimeAnimator().apply { setTimeListener { _, _, _ -> frame() } }

  init {
    view.clipChildren = false
    view.addView(full.view, ui.frame(ui.match(), ui.match()))
    view.addView(docked.view, ui.frame(ui.match(), ui.wrap(), Gravity.BOTTOM).apply {
      leftMargin = ui.px(160)
      rightMargin = ui.px(160)
      bottomMargin = ui.px(40)
    })
    full.close.setOnClickListener { onClose() }
    docked.close.setOnClickListener { onClose() }
    view.shown(false)
  }

  val showing get() = view.visibility == View.VISIBLE

  /** The docked panel over the photos, whose photo the idle screen blurs as its cards'; none at night. */
  val overPhotos: View? get() = docked.view.takeIf { showing && !isFull && !night }

  /** Puts a voice up, or takes it down with null. `since` is when its phase began. */
  fun show(voice: Voice?, full: Boolean, night: Boolean, since: Long) {
    val was = showing
    view.shown(voice != null)
    if (voice == null) {
      this.voice = null
      loop.cancel()
      return
    }
    val changed = voice != this.voice || full != isFull || night != this.night
    this.night = night
    this.voice = voice
    isFull = full
    start = since
    this.full.view.shown(full)
    docked.view.shown(!full)
    val layout = if (full) this.full else docked
    if (changed) layout.render(voice, night && !full)
    if (!was && !full) dock()
    frame()
    if (Motion.moving(voice.phase, reduced())) {
      if (!loop.isStarted) loop.start()
    } else loop.cancel()
  }

  /** Stops the loop, as when the frame leaves the screen; [show] starts it again. */
  fun stop() = loop.cancel()

  /** Draws the voice again in the current theme. */
  fun repaint() {
    val current = voice ?: return
    (if (isFull) full else docked).render(current, night && !isFull)
  }

  /** The docked panel slides up 24 px and fades in, once. */
  private fun dock() {
    docked.view.alpha = 0f
    docked.view.translationY = ui.pxf(24f)
    docked.view.animate().alpha(1f).translationY(0f).setDuration(260).start()
  }

  private fun frame() {
    val current = voice ?: return
    val t = System.currentTimeMillis() - start
    val motionless = reduced()
    (if (isFull) full else docked).frame(current.phase, t, motionless)
    if (!Motion.moving(current.phase, motionless)) loop.cancel()
  }

  private class Layout(private val ui: Ui, private val full: Boolean, private val panel: () -> Panel) {
    val view: FrameLayout = ui.layer()
    val close: View
    private val mark = SentinelView(ui.context, ui.px(if (full) 320 else 128), halo = true)
    private val bars = BarsView(ui.context, ui)
    private val words = ui.column(16f)
    private val said = ui.text(if (full) 34f else 28f, "text", lines = 0)
    private val heard = ui.text(if (full) 26f else 22f, "muted", lines = 0)
    private val status = ui.row(10f)
    private val spinner = SpinnerView(ui.context, ui)
    private val statusText = ui.text(18f, "muted")
    private val caret = CaretSpan(ui)
    private var phase = Phase.IDLE
    private var reply: List<IntRange> = emptyList()
    private var shownWords = FloatArray(0)
    private var night = false

    init {
      view.clipChildren = false
      said.setLineSpacing(0f, 1.25f)
      heard.setLineSpacing(0f, 1.25f)
      status.addView(spinner, ui.linear(ui.px(20), ui.px(20)))
      statusText.text = "Thinking"
      status.addView(statusText)
      words.addView(heard)
      words.addView(said)
      words.addView(status)
      ui.bind(mark) { mark.theme(it) }
      if (full) buildFull() else buildDocked()
      close = (if (full) ui.iconButton("close", "Close") else ui.row().apply {
        gravity = Gravity.CENTER
        isClickable = true
        contentDescription = "Close"
        addView(ui.icon("close", 24f, "muted"))
      })
      if (full) view.addView(close, ui.frame(ui.px(56), ui.px(56)).apply { leftMargin = ui.px(32); topMargin = ui.px(32) })
      else view.addView(close, ui.frame(ui.px(48), ui.px(48), Gravity.END or Gravity.TOP).apply { topMargin = ui.px(8); rightMargin = ui.px(8) })
    }

    private fun buildFull() {
      ui.bind(view) { view.setBackgroundColor(it["bg"]) }
      view.isClickable = true
      val column = ui.column().apply {
        gravity = Gravity.CENTER_HORIZONTAL
        clipChildren = false
        pad(ui, 140f, 104f, 140f, 0f)
      }
      column.clipToPadding = false
      column.addView(mark, LinearLayout.LayoutParams(mark.measuredSize(), mark.measuredSize()).apply { setMargins(-mark.glow, -mark.glow, -mark.glow, -mark.glow) })
      column.addView(bars, LinearLayout.LayoutParams(ui.match(), ui.px(40)).apply { topMargin = ui.px(32) })
      words.gravity = Gravity.CENTER_HORIZONTAL
      status.gravity = Gravity.CENTER
      said.gravity = Gravity.CENTER
      heard.gravity = Gravity.CENTER
      column.addView(words, LinearLayout.LayoutParams(ui.match(), ui.wrap()).apply { topMargin = ui.px(32) })
      view.addView(column, ui.frame(ui.match(), ui.match()))
    }

    private fun buildDocked() {
      view.isClickable = true
      view.minimumHeight = ui.px(160)
      val row = ui.row(24f).apply {
        clipChildren = false
        pad(ui, 16f, 16f, 72f, 16f)
        minimumHeight = ui.px(160)
      }
      row.clipToPadding = false
      row.addView(mark, LinearLayout.LayoutParams(mark.measuredSize(), mark.measuredSize()).apply { setMargins(-mark.glow, -mark.glow, -mark.glow, -mark.glow) })
      row.addView(words, ui.linear(0, ui.wrap(), 1f))
      view.addView(row, ui.frame(ui.match(), ui.wrap()))
    }

    fun render(voice: Voice, night: Boolean) {
      this.night = night
      phase = voice.phase
      val t = ui.tokens
      // Over the photos, the idle cards' panel at the owner's opacity; the night's own dark one.
      if (!full) view.background = ui.shape(if (night) t["night-panel"] else Tokens.withAlpha(t["bg-solid"], panel().alpha), OVER_PHOTO_RADIUS)
      val text = t[if (night) "night-text" else "text"]
      val quiet = t[if (night) "night-text" else "muted"]
      said.setTextColor(text)
      heard.setTextColor(quiet)
      statusText.setTextColor(quiet)
      bars.color = t[when (phase) {
        Phase.LISTENING -> "muted"
        Phase.SPEAKING -> "accent"
        else -> "border-strong"
      }]
      view.contentDescription = listOfNotNull(LABELS[phase], voice.satellite).joinToString(", ")
      heard.shown(phase == Phase.THINKING && voice.heard != null)
      heard.say(voice.heard)
      status.shown(phase == Phase.THINKING)
      reply = emptyList()
      when (phase) {
        Phase.LISTENING -> said.text = SpannableString("${voice.heard ?: ""} ").apply {
          setSpan(caret, length - 1, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
        Phase.SPEAKING -> speak(voice.reply ?: "")
        else -> said.text = voice.reply ?: ""
      }
      said.shown(phase == Phase.LISTENING || (phase != Phase.THINKING && said.text.isNotBlank()))
      said.contentDescription = if (phase == Phase.SPEAKING) voice.reply else null
    }

    /** A reply under forty words comes up a word at a time; a longer one shows whole. */
    private fun speak(text: String) {
      val ranges = Regex("\\S+").findAll(text).map { it.range }.toList()
      reply = if (ranges.size > REVEAL_WORDS) emptyList() else ranges
      shownWords = FloatArray(reply.size) { -1f }
      said.text = text
    }

    fun frame(phase: Phase, t: Long, reduced: Boolean) {
      val (x, y) = Motion.pupil(phase, t, reduced)
      mark.pose(x, y, Motion.halo(phase, t, reduced))
      if (full) bars.set(phase, t, reduced)
      if (phase == Phase.LISTENING) {
        val on = Motion.caret(t, reduced)
        if (on != caret.visible) {
          caret.visible = on
          said.invalidate()
        }
      }
      if (phase == Phase.THINKING) spinner.turn = Motion.spin(t, reduced)
      if (phase == Phase.SPEAKING && reply.isNotEmpty()) reveal(t, reduced)
    }

    /** Fades each word of the reply in, in eighths, so the text redraws a few times a word at most. */
    private fun reveal(t: Long, reduced: Boolean) {
      var changed = false
      val alphas = FloatArray(reply.size) { i -> (Motion.word(i, t, reduced) * 8).toInt() / 8f }
      for (i in alphas.indices) if (alphas[i] != shownWords[i]) changed = true
      if (!changed) return
      shownWords = alphas
      val base = ui.tokens[if (night) "night-text" else "text"]
      val text = SpannableString(said.text.toString())
      reply.forEachIndexed { i, range ->
        text.setSpan(ForegroundColorSpan(Tokens.withAlpha(base, alphas[i].toDouble())), range.first, range.last + 1, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
      }
      said.text = text
    }
  }

  companion object {
    /** Past this many words a reply shows whole, rather than revealing dozens of words. */
    private const val REVEAL_WORDS = 40

    private val LABELS = mapOf(
      Phase.IDLE to "Visor answered",
      Phase.LISTENING to "Visor is listening",
      Phase.THINKING to "Visor is thinking",
      Phase.SPEAKING to "Visor is speaking",
    )
  }
}
