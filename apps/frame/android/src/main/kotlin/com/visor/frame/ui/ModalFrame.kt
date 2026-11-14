package com.visor.frame.ui

import android.view.Gravity
import android.widget.FrameLayout

/**
 * The frame's modal card over a dimmed screen, which an event's, a to-do's and a link's cards are
 * built on: the scrim, whose tap closes it; a panel 640 px wide, near the top or `centered`, with
 * its icon, title, a line under the title and Close; whatever the card holds goes on [card] under
 * them. It rises 12 px as it fades in. The web frame's `ModalCard` is the same card.
 */
class ModalFrame(private val ui: Ui, centered: Boolean, subtitleLines: Int = 1, onClose: () -> Unit) {
  val view: FrameLayout = ui.layer()
  val card = ui.column(20f)
  val icon = ui.layer()
  val title = ui.text(26f, "text", 600, lines = 3)
  val subtitle = ui.text(18f, "muted", lines = subtitleLines)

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
    titles.addView(subtitle)
    head.addView(titles, ui.linear(0, ui.wrap(), 1f))
    val close = ui.iconButton("close", "Close")
    close.setOnClickListener { onClose() }
    head.addView(close)
    card.addView(head)
    val place = if (centered) {
      ui.frame(ui.px(640), ui.wrap(), Gravity.CENTER)
    } else {
      ui.frame(ui.px(640), ui.wrap(), Gravity.CENTER_HORIZONTAL or Gravity.TOP).apply { topMargin = ui.px(120) }
    }
    view.addView(card, place)
    view.shown(false)
  }

  /** The icon in its box, made again only when it's another. */
  fun icon(name: String) {
    if (icon.tag == name) return
    icon.removeAllViews()
    icon.tag = name
    icon.addView(ui.icon(name, 26f, "text"), ui.frame(ui.px(26), ui.px(26), Gravity.CENTER))
  }

  /** It rises 12 px as it fades in, as the confirm dialog does. */
  fun rise() {
    card.alpha = 0f
    card.translationY = ui.pxf(Fades.RISE)
    card.animate().alpha(1f).translationY(0f).setDuration(Fades.DETAIL_MS).onLayer(card).start()
  }
}
