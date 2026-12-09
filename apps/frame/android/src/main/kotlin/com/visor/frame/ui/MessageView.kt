package com.visor.frame.ui

import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import com.visor.frame.generated.FrameCopy

class MessageView(ui: Ui, onRetry: () -> Unit) {
  val view: FrameLayout = ui.layer()
  private val title: TextView = ui.text(28f, "text", 600, lines = 0)
  private val body: TextView = ui.text(20f, "muted", lines = 0)
  private val detail: TextView = ui.text(18f, "accent", mono = true, lines = 0)
  private val retry: TextView = ui.button("Try again", height = 56f, size = 18f)
  private val command = "adb shell am start -n ${ui.context.packageName}/.Setup --es setup <code>"

  init {
    ui.bind(view) { view.setBackgroundColor(it["bg"]) }
    view.isClickable = true
    val column = ui.column(16f).apply { gravity = Gravity.CENTER_HORIZONTAL }
    val mark = MascotView(ui.context, ui.px(128))
    ui.bind(mark) { mark.theme(it) }
    column.addView(mark, LinearLayout.LayoutParams(ui.px(128), ui.px(128)).apply { bottomMargin = ui.px(8) })
    for (text in listOf(title, body, detail)) {
      text.gravity = Gravity.CENTER
      text.setLineSpacing(0f, 1.35f)
      column.addView(text, ui.linear(ui.px(760), ui.wrap()))
    }
    retry.setOnClickListener { onRetry() }
    column.addView(retry, LinearLayout.LayoutParams(ui.wrap(), ui.wrap()).apply { topMargin = ui.px(16) })
    view.addView(column, ui.frame(ui.wrap(), ui.wrap(), Gravity.CENTER))
    view.shown(false)
  }

  val showing get() = view.visibility == View.VISIBLE

  fun show(title: String, body: String, detail: String? = null, canRetry: Boolean = false) {
    this.title.say(title)
    this.body.say(body)
    this.detail.say(detail)
    this.detail.shown(detail != null)
    retry.shown(canRetry)
    view.shown(true)
  }

  fun pair(title: String, body: String) = show(title, body, command)

  fun certificateChanged(page: String?) = show(FrameCopy.CERTIFICATE_CHANGED, FrameCopy.CERTIFICATE_UNTRUSTED, page, canRetry = true)

  fun hide() = view.shown(false)

  companion object {
    const val PAIR_TITLE = "Pair this frame with Visor"
    const val PAIR_STEPS = "In Visor, open Settings, Frame and make a setup code. Then run the command it shows from a computer connected to this frame:"
  }
}
