package com.visor.frame.ui

import android.content.Context
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import com.visor.frame.R
import com.visor.frame.logic.WeatherText
import com.visor.frame.theme.Tokens

/** What a view does with the theme's colors, run when it's made and whenever Visor's theme changes. */
typealias ThemeBinding = (Tokens) -> Unit

/**
 * The frame's view toolkit: its fonts, sizes in the canvas's pixels (one dp, the frame being 160
 * dpi), and views whose colors come from the theme's tokens. Each themed view keeps its binding in
 * a tag, so [applyTheme] repaints a whole tree in one walk when the theme changes.
 */
class Ui(
  val context: Context,
  val scale: Float = 1f,
  private val palette: Palette = Palette(),
  // The fonts, loaded once for every scaled copy.
  private val faces: HashMap<String, Typeface> = HashMap(),
) {
  /** The theme's colors, shared by every scaled copy of the toolkit. */
  class Palette {
    var tokens: Tokens = Tokens.DEFAULT
  }

  val tokens: Tokens get() = palette.tokens

  private val density = context.resources.displayMetrics.density

  /**
   * The same toolkit at another scale, for the owner's layout: sizes are multiplied as views are
   * made, never a bitmap scaled, so text stays crisp.
   */
  fun scaled(scale: Float) = if (scale == this.scale) this else Ui(context, scale, palette, faces)

  fun px(dp: Float): Int = (dp * density * scale + 0.5f).toInt()
  fun px(dp: Int): Int = px(dp.toFloat())
  fun pxf(dp: Float): Float = dp * density * scale

  /** A touch target's size: scaled, but never under 48 px. */
  fun touch(dp: Float): Int = maxOf(px(dp), (MIN_TOUCH * density + 0.5f).toInt())

  /** A text size in dp: scaled, but body text (16 px and up) never under 16 px. */
  fun textSize(size: Float): Float = maxOf(size * scale, minOf(size, BODY_MIN))

  /** Roboto at 300, 400, 500 or 600, or JetBrains Mono at 400 or 500, cut to Latin at build time. */
  fun font(weight: Int = 400, mono: Boolean = false): Typeface {
    val name = if (mono) "jetbrains-mono-${if (weight >= 500) 500 else 400}" else "roboto-${weight.coerceIn(300, 600) / 100 * 100}"
    return faces.getOrPut(name) {
      try {
        Typeface.createFromAsset(context.assets, "fonts/$name.ttf")
      } catch (e: RuntimeException) {
        if (mono) Typeface.MONOSPACE else Typeface.DEFAULT
      }
    }
  }

  /** Binds a view to the theme: runs `binding` now and again on every theme change. */
  fun <V : View> bind(view: V, binding: (Tokens) -> Unit): V {
    val previous = view.getTag(R.id.theme_binding)
    @Suppress("UNCHECKED_CAST")
    val combined: ThemeBinding = if (previous is Function1<*, *>) {
      val first = previous as ThemeBinding
      { t -> first(t); binding(t) }
    } else binding
    view.setTag(R.id.theme_binding, combined)
    binding(tokens)
    return view
  }

  /** Repaints every bound view under `root` in the new theme. */
  fun applyTheme(root: View, next: Tokens) {
    palette.tokens = next
    walk(root)
  }

  /**
   * Children first, then their parent: a tile or a screen binds at its root and sets its children's
   * colors as it renders (a lock's warning, a lit bulb), which a child's own base binding run
   * afterwards would undo.
   */
  private fun walk(view: View) {
    if (view is ViewGroup) for (i in 0 until view.childCount) walk(view.getChildAt(i))
    @Suppress("UNCHECKED_CAST")
    (view.getTag(R.id.theme_binding) as? ThemeBinding)?.invoke(tokens)
  }

  /** Text in the frame's font at `size` canvas pixels, colored by a token. */
  fun text(size: Float, color: String = "text", weight: Int = 400, mono: Boolean = false, lines: Int = 1): TextView =
    TextView(context).apply {
      setTextSize(TypedValue.COMPLEX_UNIT_DIP, textSize(size))
      typeface = font(weight, mono)
      includeFontPadding = false
      if (lines > 0) {
        maxLines = lines
        ellipsize = TextUtils.TruncateAt.END
      }
      bind(this) { setTextColor(it[color]) }
    }

  /** A flat rounded fill, with an optional 1 px border, both from tokens. No gradients, no shadow. */
  fun shape(fill: Int, radius: Float, stroke: Int? = null, strokeWidth: Float = 1f) = GradientDrawable().apply {
    setColor(fill)
    cornerRadius = pxf(radius)
    if (stroke != null) setStroke(px(strokeWidth), stroke)
  }

  /**
   * Gives a view the background `make` draws, made again only when `colors`, what it's made from,
   * changed: a card bound every minute keeps its drawable, and a new theme's colors make a new one.
   */
  inline fun ground(view: View, colors: Any, make: () -> Drawable) {
    if (view.getTag(R.id.ground) == colors) return
    view.setTag(R.id.ground, colors)
    view.background = make()
  }

  /**
   * A background from tokens. A `pressed` token fills it while a finger is down, at once and with
   * no ripple: the touch's feedback costs one redraw.
   */
  fun <V : View> surface(view: V, fill: String?, radius: Float, stroke: String? = null, pressed: String? = null): V =
    bind(view) { t ->
      val base = shape(fill?.let { t[it] } ?: 0, radius, stroke?.let { t[it] })
      view.background = if (pressed == null) base else StateListDrawable().apply {
        addState(intArrayOf(android.R.attr.state_pressed), shape(t[pressed], radius, stroke?.let { t[it] }))
        addState(intArrayOf(), base)
      }
    }

  fun row(gap: Float = 0f, center: Boolean = true) = LinearLayout(context).apply {
    orientation = LinearLayout.HORIZONTAL
    if (center) gravity = Gravity.CENTER_VERTICAL
    if (gap > 0) showDividers = LinearLayout.SHOW_DIVIDER_MIDDLE.also { dividerDrawable = gapDrawable(gap) }
  }

  fun column(gap: Float = 0f) = LinearLayout(context).apply {
    orientation = LinearLayout.VERTICAL
    if (gap > 0) showDividers = LinearLayout.SHOW_DIVIDER_MIDDLE.also { dividerDrawable = gapDrawable(gap) }
  }

  /** An empty divider that spaces a LinearLayout's children like CSS's `gap`. */
  private fun gapDrawable(gap: Float) = GradientDrawable().apply { setSize(px(gap), px(gap)) }

  fun layer() = FrameLayout(context)

  fun icon(name: String, size: Float = 24f, color: String = "muted", stroke: Float = 2f) =
    IconView(context, name, pxf(size), stroke).also { view -> bind(view) { view.color = it[color] } }

  /**
   * A weather condition's icon in its colors (sunny yellow, rain cyan, clouds muted, partly cloudy
   * two-tone), each lifted to read at 3:1 on `surface`, following the theme.
   */
  fun weatherIcon(condition: String, size: Float, surface: String, stroke: Float = 2f): IconView =
    IconView(context, WeatherText.icon(condition), pxf(size), stroke).also { view ->
      view.contentDescription = WeatherText.label(condition)
      view.setTag(R.id.weather_condition, condition)
      bind(view) { paintWeather(view, it, surface) }
    }

  /** Points a weather icon at another condition, in that condition's colors. */
  fun weather(view: IconView, condition: String, surface: String) {
    view.name = WeatherText.icon(condition)
    view.contentDescription = WeatherText.label(condition)
    view.setTag(R.id.weather_condition, condition)
    paintWeather(view, tokens, surface)
  }

  private fun paintWeather(view: IconView, t: Tokens, surface: String) {
    val condition = view.getTag(R.id.weather_condition) as? String ?: return
    val (main, second) = WeatherText.tones(condition)
    val ground = t[surface]
    view.color = Tokens.readableOn(main, ground, t["text"])
    view.secondColor = second?.let { Tokens.readableOn(it, ground, t["text"]) }
  }

  fun wrap() = ViewGroup.LayoutParams.WRAP_CONTENT
  fun match() = ViewGroup.LayoutParams.MATCH_PARENT

  fun linear(width: Int, height: Int, weight: Float = 0f) = LinearLayout.LayoutParams(width, height, weight)

  fun frame(width: Int, height: Int, gravity: Int = Gravity.NO_GRAVITY) = FrameLayout.LayoutParams(width, height, gravity)

  companion object {
    private const val MIN_TOUCH = 48f
    private const val BODY_MIN = 16f
  }
}

/** Pads a view by canvas pixels: all sides, or horizontal and vertical. */
fun View.pad(ui: Ui, all: Float) = setPadding(ui.px(all), ui.px(all), ui.px(all), ui.px(all))

fun View.pad(ui: Ui, horizontal: Float, vertical: Float) =
  setPadding(ui.px(horizontal), ui.px(vertical), ui.px(horizontal), ui.px(vertical))

fun View.pad(ui: Ui, left: Float, top: Float, right: Float, bottom: Float) =
  setPadding(ui.px(left), ui.px(top), ui.px(right), ui.px(bottom))

/**
 * Shows or hides a view, laid out or not. One a [FitColumn] left out for want of room is shown
 * with a new layout, which Android skips going from invisible to visible, so the column decides
 * again.
 */
fun View.shown(visible: Boolean) {
  val next = if (visible) View.VISIBLE else View.GONE
  if (visibility == next) return
  if (visibility == View.INVISIBLE) requestLayout()
  visibility = next
}

/** Sets text only when it changed, so an unchanged section relays nothing out. */
fun TextView.say(value: CharSequence?) {
  val next = value ?: ""
  if (text.toString() != next.toString()) text = next
}
