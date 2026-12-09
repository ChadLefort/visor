package com.visor.frame.ui

import android.view.Gravity
import android.widget.FrameLayout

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

  fun icon(name: String, tint: Int? = null) {
    if (tint != null) return paint(name, tint, com.visor.frame.theme.Tokens.withAlpha(tint, 0.14))
    val key = name to tint
    if (icon.tag == key) return
    icon.removeAllViews()
    icon.tag = key
    icon.background = ui.shape(ui.tokens["panel-light"], 14f)
    icon.addView(ui.icon(name, 26f, "text"), ui.frame(ui.px(26), ui.px(26), Gravity.CENTER))
  }

  fun toned(name: String, tone: String?) {
    val t = ui.tokens
    paint(name, t[tone ?: "text"], t[tone?.let { "$it-soft" } ?: "panel-light"])
  }

  private fun paint(name: String, color: Int, back: Int) {
    val key = Triple(name, color, back)
    if (icon.tag == key) return
    icon.removeAllViews()
    icon.tag = key
    icon.background = ui.shape(back, 14f)
    icon.addView(IconView(ui.context, name, ui.pxf(26f)).apply { this.color = color }, ui.frame(ui.px(26), ui.px(26), Gravity.CENTER))
  }

  fun rise() {
    card.alpha = 0f
    card.translationY = ui.pxf(Fades.RISE)
    card.animate().alpha(1f).translationY(0f).setDuration(Fades.DETAIL_MS).onLayer(card).start()
  }
}
