package com.visor.frame.ui

import android.content.Context
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.TextView
import com.visor.frame.R
import kotlin.math.max

// How cards fit the size they get: every card lays out from its pixel size, so nothing in it
// overlaps or is cut off, and only names may end in "…".

/** A line of text's height for its size, in the frame's fonts without their padding. */
const val LINE = 1.18f

/** How much of the width a big number fills, leaving its last pixels for rounding. */
const val FILL = 0.94f

/** Marks text as a name (a device, an event, a card's title): the only text a card may cut short. */
fun <T : TextView> T.name(): T = apply { setTag(R.id.name_text, true) }

val TextView.isName: Boolean get() = getTag(R.id.name_text) == true

/** Marks a row's part as one that steps aside when the row is narrow; the highest priority goes first. */
fun <T : View> T.optional(priority: Int = 1): T = apply { setTag(R.id.optional, priority) }

/** Sets the text size in screen pixels, only when it changed. */
fun TextView.sizePx(size: Float) {
  if (textSize != size) setTextSize(TypedValue.COMPLEX_UNIT_PX, size)
}

/** How wide `value` is on one line in this view's font and size, padding included. */
fun TextView.widthOf(value: CharSequence): Float = paint.measureText(value.toString()) + paddingLeft + paddingRight

/** One line's height in this view's font and size, padding included. */
fun TextView.lineHeight(): Int = paint.getFontMetricsInt(null) + paddingTop + paddingBottom

/** The first of `options` that fits on one line in `width`, or null when none does. */
fun TextView.firstFitting(options: List<String>, width: Int): String? = options.firstOrNull { widthOf(it) <= width }

/** The pixel size for text of `size` dp at the toolkit's scale, body text never under 16 px. */
fun Ui.textPx(size: Float): Float = textSize(size) * context.resources.displayMetrics.density

/** A column's children's natural heights, measured at `width`, for a card deciding what fits. */
fun View.naturalHeight(width: Int): Int {
  measure(
    View.MeasureSpec.makeMeasureSpec(max(0, width), View.MeasureSpec.EXACTLY),
    View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED),
  )
  return measuredHeight
}

/** A view's natural width on one line. */
fun View.naturalWidth(): Int {
  measure(View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED), View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED))
  return measuredWidth
}

/**
 * A row whose optional parts ([optional]) step aside, highest priority first, when it can't fit
 * them beside the room its weighted part (a name) needs, `nameMin` wide. The name takes the rest.
 */
class FitRow(context: Context, private val ui: Ui, gap: Float, private val nameMin: Float = 64f) : LinearLayout(context) {
  private val gapPx = ui.px(gap)

  init {
    orientation = HORIZONTAL
    gravity = Gravity.CENTER_VERTICAL
    if (gap > 0) {
      showDividers = SHOW_DIVIDER_MIDDLE
      dividerDrawable = android.graphics.drawable.GradientDrawable().apply { setSize(gapPx, gapPx) }
    }
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    if (MeasureSpec.getMode(widthMeasureSpec) != MeasureSpec.UNSPECIFIED) {
      val width = MeasureSpec.getSize(widthMeasureSpec)
      val parts = (0 until childCount).map(::getChildAt).filter { it.getTag(R.id.optional) is Int }
      // Decided first and set once: a part shown and hidden again in the same pass asks for
      // another layout of the whole screen.
      val aside = HashSet<View>()
      for (part in parts.sortedByDescending { it.getTag(R.id.optional) as Int }) {
        if (natural(parts, aside) <= width) break
        aside += part
      }
      for (part in parts) part.shown(part !in aside)
    }
    super.onMeasure(widthMeasureSpec, heightMeasureSpec)
  }

  /** The row's width with every part but those `aside` at its own size and the name at its least. */
  private fun natural(parts: List<View>, aside: Set<View>): Int {
    var total = paddingLeft + paddingRight
    var shown = 0
    for (i in 0 until childCount) {
      val child = getChildAt(i)
      if (if (child in parts) child in aside else child.visibility == GONE) continue
      shown++
      val params = child.layoutParams as LayoutParams
      total += params.leftMargin + params.rightMargin + when {
        params.weight > 0 -> ui.px(nameMin)
        params.width > 0 -> params.width
        else -> child.naturalWidth()
      }
    }
    return total + gapPx * max(0, shown - 1)
  }
}

/** Children left to right, wrapping onto the next line when one doesn't fit, each centred in its line: a need's buttons. */
class FlowRow(context: Context, ui: Ui, gap: Float) : ViewGroup(context) {
  private val gapPx = ui.px(gap)
  private var places = IntArray(0)

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    val width = MeasureSpec.getSize(widthMeasureSpec)
    val inner = width - paddingLeft - paddingRight
    places = IntArray(childCount * 2)
    var x = 0
    var y = 0
    var line = 0
    var first = 0
    // Centres the line that ends before child `until` on its tallest child.
    fun close(until: Int) {
      for (j in first until until) {
        val child = getChildAt(j)
        if (child.visibility != GONE) places[j * 2 + 1] = y + (line - child.measuredHeight) / 2
      }
    }
    for (i in 0 until childCount) {
      val child = getChildAt(i)
      if (child.visibility == GONE) continue
      child.measure(MeasureSpec.makeMeasureSpec(inner, MeasureSpec.AT_MOST), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED))
      if (x > 0 && x + child.measuredWidth > inner) {
        close(i)
        y += line + gapPx
        x = 0
        line = 0
        first = i
      }
      places[i * 2] = x
      x += child.measuredWidth + gapPx
      line = max(line, child.measuredHeight)
    }
    close(childCount)
    setMeasuredDimension(width, resolveSize(y + line + paddingTop + paddingBottom, heightMeasureSpec))
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    for (i in 0 until childCount) {
      val child = getChildAt(i)
      if (child.visibility == GONE) continue
      val x = paddingLeft + places[i * 2]
      val y = paddingTop + places[i * 2 + 1]
      child.layout(x, y, x + child.measuredWidth, y + child.measuredHeight)
    }
  }
}
