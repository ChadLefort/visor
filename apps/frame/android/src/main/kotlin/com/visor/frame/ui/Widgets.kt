package com.visor.frame.ui

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import com.visor.frame.theme.Tokens

/** A panel card with a muted title, like the web page's `.card`. */
class Card(private val ui: Ui, title: String?, icon: String? = null) {
  val view: LinearLayout = ui.column(4f)
  val title: TextView? = title?.let { ui.text(18f, "muted", 600).name() }
  val heading: LinearLayout? = title?.let { ui.row(10f) }
  private var icon: IconView? = null

  init {
    ui.surface(view, "panel", 16f, "border-subtle")
    view.pad(ui, 20f)
    if (heading != null && this.title != null) {
      icon?.let(::addIcon)
      this.title.text = title
      heading.addView(this.title)
      heading.setPadding(0, 0, 0, ui.px(8))
      view.addView(heading)
    }
  }

  private fun addIcon(name: String) {
    val view = ui.icon(name, 18f)
    icon = view
    heading?.addView(view, 0, ui.linear(ui.px(18), ui.px(18)))
  }

  /** The owner's title and icon for the card, over the kind's. */
  fun retitle(title: String?, icon: String?) {
    title?.let { this.title?.text = it }
    if (icon != null) this.icon?.let { it.name = icon } ?: addIcon(icon)
  }
}

/** A 48 px button: bordered on the panel, or filled with the accent for the primary one. */
fun Ui.button(label: String, primary: Boolean = false, height: Float = 48f, size: Float = 16f): TextView =
  text(size, if (primary) "on-accent" else "text", if (primary) 600 else 500, lines = 0).apply {
    text = label
    gravity = Gravity.CENTER
    minHeight = touch(height)
    minimumHeight = touch(height)
    pad(this@button, 20f, 0f)
    isClickable = true
    contentDescription = label
    if (primary) surface(this, "accent", 8f, "accent", "accent-hover") else surface(this, "panel-light", 8f, "border", "surface-active")
  }

/** A 56 px square icon button, for the header's way back and the voice screen's close. */
fun Ui.iconButton(icon: String, label: String, size: Float = 56f): LinearLayout = row().apply {
  gravity = Gravity.CENTER
  isClickable = true
  contentDescription = label
  surface(this, "panel", 8f, "border", "surface-active")
  addView(icon(icon, 24f, "muted"))
  layoutParams = linear(touch(size), touch(size))
}

/** A small round marker: a need's warning dot, a running job's accent dot. */
fun Ui.dot(color: String, size: Float = 10f): View = View(context).also { dot ->
  bind(dot) { dot.background = shape(it[color], size / 2) }
  dot.layoutParams = linear(px(size), px(size))
}

/**
 * The segmented control: Today, Home and Weather in the header, a thermostat's modes in its panel.
 * The chosen one sits on `panel-light` with an accent ring and accent text.
 */
class Segments(private val ui: Ui, private val labels: List<Pair<String, String>>, stretch: Boolean, private val icons: Map<String, String> = emptyMap(), onPick: (String) -> Unit) {
  val view: LinearLayout = ui.row(2f)
  private val items = LinkedHashMap<String, TextView>()
  private var chosen: String? = null

  init {
    ui.surface(view, "panel-dark", 12f, "border-subtle")
    view.pad(ui, 4f)
    for ((id, label) in labels) {
      val item = ui.text(17f, "muted", 500).apply {
        text = label
        gravity = Gravity.CENTER
        minHeight = ui.touch(48f)
        pad(ui, 22f, 0f)
        isClickable = true
        contentDescription = label
        setOnClickListener { onPick(id) }
      }
      items[id] = item
      view.addView(item, if (stretch) ui.linear(0, ui.touch(48f), 1f) else ui.linear(ui.wrap(), ui.touch(48f)))
    }
    ui.bind(view) { paint(it) }
  }

  /** Chooses one: only it and the one chosen before are painted again. */
  fun choose(id: String?) {
    if (chosen == id) return
    val before = chosen
    chosen = id
    for ((key, item) in items) if (key == before || key == id) paint(key, item, ui.tokens)
  }

  private fun paint(t: Tokens) {
    for ((id, item) in items) paint(id, item, t)
  }

  private fun paint(id: String, item: TextView, t: Tokens) {
    val on = id == chosen
    item.isSelected = on
    item.setTextColor(if (on) t["accent"] else t["muted"])
    // A tab's icon beside its name, in the name's color.
    icons[id]?.let { item.setCompoundDrawablesWithIntrinsicBounds(IconView.drawable(it, ui.pxf(20f), if (on) t["accent"] else t["muted"]), null, null, null) }
    item.compoundDrawablePadding = ui.px(8)
    item.background = if (on) ui.shape(t["panel-light"], 8f, t["accent-border"]) else null
  }
}

/**
 * An on and off switch, 64 by 48: a pill track, accent when on, and a thumb that slides there in
 * 120 ms (at once with reduced motion, through the system's animator scale).
 */
class SwitchView(context: Context, private val ui: Ui) : View(context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val rect = RectF()
  private var position = 0f
  private var animator: ValueAnimator? = null

  var on = false
    private set

  /** Draws the track this far from the top, as a small card's control row starts, else centred. */
  var top: Float? = null

  init {
    isClickable = true
    minimumWidth = ui.px(64)
    minimumHeight = ui.touch(48f)
    ui.bind(this) { invalidate() }
  }

  fun set(value: Boolean, animate: Boolean = true) {
    if (value == on && animator == null) return
    on = value
    isSelected = value
    animator?.cancel()
    val to = if (value) 1f else 0f
    if (!animate || !isAttachedToWindow) {
      position = to
      animator = null
      invalidate()
      return
    }
    animator = ValueAnimator.ofFloat(position, to).apply {
      duration = 120
      addUpdateListener {
        position = it.animatedValue as Float
        invalidate()
      }
      addListener(object : android.animation.AnimatorListenerAdapter() {
        override fun onAnimationEnd(animation: android.animation.Animator) {
          animator = null
        }
      })
      start()
    }
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) =
    setMeasuredDimension(ui.px(64), maxOf(minOf(ui.touch(48f), MeasureSpec.getSize(heightMeasureSpec).takeIf { it > 0 } ?: ui.touch(48f)), (48 * resources.displayMetrics.density).toInt()))

  override fun onDraw(canvas: Canvas) {
    val t = ui.tokens
    val top = this.top ?: ((height - ui.pxf(36f)) / 2)
    rect.set(0f, top, width.toFloat(), top + ui.pxf(36f))
    val radius = ui.pxf(18f)
    paint.style = Paint.Style.FILL
    paint.color = if (on) t["accent"] else t["panel-light"]
    canvas.drawRoundRect(rect, radius, radius, paint)
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = ui.pxf(1f)
    paint.color = if (on) t["accent"] else t["border-strong"]
    canvas.drawRoundRect(rect, radius, radius, paint)
    paint.style = Paint.Style.FILL
    paint.color = if (on) t["on-accent"] else t["dim"]
    val cx = ui.pxf(4f + 14f) + position * ui.pxf(28f)
    canvas.drawCircle(cx, top + ui.pxf(18f), ui.pxf(14f), paint)
  }
}
