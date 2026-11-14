package com.visor.frame.camera

import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import com.visor.frame.ui.IconView
import com.visor.frame.ui.Ui
import com.visor.frame.ui.pad
import com.visor.frame.ui.say

/**
 * The doorbell filling the frame: the camera's live view on the theme's background, its name and
 * "Someone's at the front door". A tap anywhere goes back, so the page underneath takes no touches.
 */
class RingScreen(private val ui: Ui, private val onDismiss: () -> Unit) {
  val view: FrameLayout = ui.layer()

  /** Where the camera host puts its view while the doorbell rings. */
  val slot: FrameLayout = ui.layer()
  private val icon: IconView = ui.icon("video", 24f)
  private val title = ui.text(18f, "muted", 500)
  private val line = ui.text(30f, "text", 500, lines = 2).apply { text = "Someone’s at the front door" }

  init {
    ui.bind(view) { view.setBackgroundColor(it["bg-solid"]) }
    view.addView(slot, FrameLayout.LayoutParams(-1, -1))

    val heading = ui.row(8f).apply {
      addView(icon, ui.linear(ui.px(24), ui.px(24)))
      addView(title)
    }
    val banner = ui.column(4f).apply {
      addView(heading)
      addView(line)
      pad(ui, 20f, 16f)
      ui.surface(this, "bg-solid", 16f)
    }
    view.addView(banner, ui.frame(ui.wrap(), ui.wrap(), Gravity.TOP or Gravity.START).apply {
      setMargins(ui.px(24), ui.px(24), 0, 0)
    })

    // Over the video and the banner: any tap goes back.
    val catcher = View(ui.context).apply {
      contentDescription = "Back"
      isClickable = true
      setOnClickListener { onDismiss() }
    }
    view.addView(catcher, FrameLayout.LayoutParams(-1, -1))
    view.visibility = View.GONE
  }

  val shown: Boolean get() = view.visibility == View.VISIBLE

  /** Shows the doorbell under its card's title and icon. */
  fun show(name: String, iconName: String) {
    title.say(name)
    icon.name = iconName
    view.contentDescription = name
    view.visibility = View.VISIBLE
  }

  fun hide() {
    view.visibility = View.GONE
  }
}
