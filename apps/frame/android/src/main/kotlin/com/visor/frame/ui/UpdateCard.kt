package com.visor.frame.ui

import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import com.visor.frame.update.UpdateStep

class UpdateCard(ui: Ui, private val openSettings: () -> Unit) {
  val view: FrameLayout = ui.layer()
  private val title: TextView = ui.text(26f, "text", 600, lines = 0)
  private val body: TextView = ui.text(19f, "muted", lines = 0)
  private val settings: TextView = ui.button("Open Android settings", primary = true, height = 56f, size = 18f)
  private val close: TextView = ui.button("Close", height = 56f, size = 18f)

  init {
    view.setBackgroundColor(0x99000000.toInt())
    view.isClickable = true
    val panel = ui.column(16f)
    ui.surface(panel, "panel", 22f, "border")
    panel.pad(ui, 32f)
    body.setLineSpacing(0f, 1.3f)
    panel.addView(title, ui.linear(ui.match(), ui.wrap()))
    panel.addView(body, ui.linear(ui.match(), ui.wrap()))
    val buttons = ui.row(12f).apply { gravity = Gravity.END }
    buttons.addView(settings, LinearLayout.LayoutParams(ui.wrap(), ui.wrap()))
    buttons.addView(close, LinearLayout.LayoutParams(ui.wrap(), ui.wrap()))
    panel.addView(buttons, ui.linear(ui.match(), ui.wrap()))
    settings.setOnClickListener { openSettings() }
    close.setOnClickListener { view.shown(false) }
    view.addView(panel, ui.frame(ui.px(720), ui.wrap(), Gravity.CENTER))
    view.shown(false)
  }

  val showing get() = view.visibility == View.VISIBLE

  fun show(step: UpdateStep?) {
    if (step == null) return view.shown(false)
    title.say(step.title)
    body.say(step.body)
    settings.shown(step is UpdateStep.Blocked)
    close.shown(step is UpdateStep.Blocked || step is UpdateStep.Failed)
    view.shown(true)
  }

  val text: String get() = "${title.text}\n${body.text}"
}
