package com.visor.frame.ui

import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import com.visor.frame.data.Card as LayoutCard
import com.visor.frame.logic.CardSizes
import com.visor.frame.logic.Entities

/**
 * What plays a camera inside a card: the camera agent's WebView host, in step 2. [show] is called
 * while the card's tab is on screen and the card is big enough to play live, [hide] as soon as
 * either stops, so a camera only streams while someone can see it.
 */
interface CameraHost {
  fun show(slot: FrameLayout, entity: String)
  fun hide(slot: FrameLayout)
}

/** Where the camera host plugs in; with none, a camera card shows its name and waits. */
object CameraHosts {
  var host: CameraHost? = null
}

/**
 * A Home Assistant camera: its name and its arrow to the camera on its own, and from 4 by 3 a slot
 * for the live view, filled by [CameraHosts] only while the tab shows.
 */
class CameraCard(private val deps: CardDeps, private val card: LayoutCard) : CardView {
  private val ui = deps.ui
  /** The shared header, as Office Lights': the camera's icon in its box and its name. */
  private val header = CardHeader(ui)
  private val panel = ui.column()
  private val slot = FrameLayout(ui.context)
  private val live = CardSizes.cameraLive(card.w, card.h)
  private var playing = false
  override val view: View get() = panel

  init {
    ui.surface(panel, "panel", 16f, "border-subtle")
    panel.pad(ui, CardHeader.LEFT, CardHeader.TOP, CardHeader.LEFT, 16f)
    header.icon.name = "video"
    ui.bind(header.box) { t ->
      header.icon.color = t["muted"]
      header.box.background = ui.shape(t["panel-light"], 12f)
    }
    panel.addView(header.view, ui.linear(ui.match(), ui.wrap()))
    if (live) {
      // No fill of its own: until the first frame the page's loader draws on the card's surface.
      panel.addView(slot, LinearLayout.LayoutParams(ui.match(), 0, 1f).apply { topMargin = ui.px(12) })
    } else {
      panel.addView(View(ui.context), ui.linear(1, 0, 1f))
    }
    slot.contentDescription = "${cameraName(card.entity)} live"
    header.more.setOnClickListener { card.entity?.let { deps.onScreen(Screen(detail = Detail(DetailKind.CAMERA, it))) } }
  }

  /** The card's title, else Home Assistant's name for the camera, else its id, each as it comes. */
  override fun bind(now: Long) {
    val name = card.title ?: card.entity?.let { deps.store.cameras[it]?.name } ?: card.entity ?: "Camera"
    header.name.say(name)
    header.more.contentDescription = "$name settings"
  }

  /** The header where every card has it, with its arrow to the camera on its own; the video under it. */
  override fun fit(width: Int, height: Int) = header.chevron(card.entity != null, width - panel.paddingLeft - panel.paddingRight)

  override fun retitle(title: String?, icon: String?) {
    icon?.let { header.icon.name = it }
  }

  override fun shown(visible: Boolean) {
    val entity = card.entity ?: return
    val host = CameraHosts.host ?: return
    val play = visible && live
    if (play == playing) return
    playing = play
    if (play) host.show(slot, entity) else host.hide(slot)
  }

  companion object {
    /** "camera.front_gate_doorbell" said as "Front gate doorbell". */
    fun cameraName(entity: String?) = Entities.humanize(entity?.substringAfter('.') ?: "Camera")
  }
}
