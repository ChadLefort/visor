package com.visor.frame.ui

import android.content.Context
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import com.visor.frame.data.Card
import com.visor.frame.data.Grid
import com.visor.frame.logic.Centering

/**
 * A screen's cards at their places on the 16 by 10 grid: each card's view is laid out over its
 * cells, less half the gap on each side, so neighbours sit 16 px apart and the outer cards 16 px
 * from the edge. `firstRow` is the grid row the view's top stands for (1 under a tab's header);
 * `shift` moves them all as one, by whole or half cells, as a centered tab draws its page.
 */
class CardGrid(
  context: Context,
  private val ui: Ui,
  private val firstRow: Int,
  private val rows: Int,
  private val shift: Centering.Offset = Centering.NONE,
) : ViewGroup(context) {
  private val gap get() = ui.pxf(16f)

  private fun card(child: View) = child.getTag(com.visor.frame.R.id.grid_card) as? Card

  fun add(view: CardView, card: Card) {
    view.view.setTag(com.visor.frame.R.id.grid_card, card)
    view.view.setTag(com.visor.frame.R.id.card_view, view)
    addView(view.view)
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    val width = MeasureSpec.getSize(widthMeasureSpec)
    val height = MeasureSpec.getSize(heightMeasureSpec)
    val cellW = (width - gap) / Grid.COLUMNS
    val cellH = (height - gap) / rows
    for (i in 0 until childCount) {
      val child = getChildAt(i)
      val card = card(child) ?: continue
      val w = (cellW * card.w - gap).toInt().coerceAtLeast(0)
      val h = (cellH * card.h - gap).toInt().coerceAtLeast(0)
      fit(child, w, h)
      child.measure(MeasureSpec.makeMeasureSpec(w, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(h, MeasureSpec.EXACTLY))
    }
    setMeasuredDimension(width, height)
  }

  /** Tells a card its size in pixels, once per size, before it's measured: it lays out from that. */
  private fun fit(child: View, width: Int, height: Int) {
    val size = width.toLong() shl 32 or height.toLong()
    if (child.getTag(com.visor.frame.R.id.card_size) == size) return
    child.setTag(com.visor.frame.R.id.card_size, size)
    (child.getTag(com.visor.frame.R.id.card_view) as? CardView)?.fit(width, height)
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    val cellW = (width - gap) / Grid.COLUMNS
    val cellH = (height - gap) / rows
    for (i in 0 until childCount) {
      val child = getChildAt(i)
      val card = card(child) ?: continue
      val x = (gap + cellW * (card.x + shift.x)).toInt()
      val y = (gap + cellH * (card.y - firstRow + shift.y)).toInt()
      child.layout(x, y, x + child.measuredWidth, y + child.measuredHeight)
    }
  }
}

/**
 * A column that shows as many of its rows as fit whole, so a list card shows what it has room for
 * and never half a row; the rest are hidden, not squeezed. With `spread`, rows that all fit share
 * the room left over between those with a weight, as a week's days fill their card.
 */
class FitColumn(context: Context, ui: Ui, gap: Float, private val spread: Boolean = false) : LinearLayout(context) {
  init {
    orientation = VERTICAL
    if (gap > 0) {
      showDividers = SHOW_DIVIDER_MIDDLE
      dividerDrawable = android.graphics.drawable.GradientDrawable().apply { setSize(ui.px(gap), ui.px(gap)) }
    }
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    // Measured with room for every row; onLayout hides the ones past the bottom.
    super.onMeasure(widthMeasureSpec, MeasureSpec.makeMeasureSpec(MeasureSpec.getSize(heightMeasureSpec), MeasureSpec.UNSPECIFIED))
    val room = MeasureSpec.getSize(heightMeasureSpec)
    if (spread && MeasureSpec.getMode(heightMeasureSpec) == MeasureSpec.EXACTLY && measuredHeight < room) {
      val weighted = (0 until childCount).map(::getChildAt).filter { it.visibility != GONE && (it.layoutParams as LayoutParams).weight > 0 }
      if (weighted.isNotEmpty()) {
        val extra = (room - measuredHeight) / weighted.size
        for (child in weighted) {
          child.measure(
            MeasureSpec.makeMeasureSpec(child.measuredWidth, MeasureSpec.EXACTLY),
            MeasureSpec.makeMeasureSpec(child.measuredHeight + extra, MeasureSpec.EXACTLY),
          )
        }
      }
    }
    setMeasuredDimension(measuredWidth, resolveSize(measuredHeight, heightMeasureSpec))
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    super.onLayout(changed, l, t, r, b)
    for (i in 0 until childCount) {
      val child = getChildAt(i)
      if (child.visibility == GONE) continue
      child.visibility = if (child.bottom <= height) VISIBLE else INVISIBLE
    }
  }
}

/** One card's view, drawn from the store when it shows and whenever its sections change. */
interface CardView {
  val view: View

  /** Over the photos, the view the owner's panel is the ground of, which the blur goes under. */
  val ground: View get() = view

  fun bind(now: Long)

  /** Whether the card's tab is on screen: a camera streams only then. */
  fun shown(visible: Boolean) = Unit

  /** The card's size in pixels, before it's measured at it: what it shows and how big follow from it. */
  fun fit(width: Int, height: Int) = Unit

  /** The owner's title and icon for a card with a heading, over its kind's. */
  fun retitle(title: String?, icon: String?) = Unit
}
