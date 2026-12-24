package com.visor.frame.ui

import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import com.visor.frame.data.Card as LayoutCard
import com.visor.frame.logic.CameraText
import com.visor.frame.logic.CardSizes
import com.visor.frame.logic.Entities

interface CameraHost {
  fun show(slot: FrameLayout, entity: String)
  fun hide(slot: FrameLayout)
}

object CameraHosts {
  var host: CameraHost? = null
}

class CameraCard(private val deps: CardDeps, private val card: LayoutCard) : CardView {
  private val ui = deps.ui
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

  override fun bind(now: Long) {
    val name = card.title ?: card.entity?.let { deps.store.cameras[it]?.name } ?: card.entity ?: "Camera"
    header.name.say(name)
    if (!live) header.status(CameraText.lastEvent(card.entity?.let { deps.store.cameras[it] }, now, deps.formats))
    header.more.contentDescription = "$name settings"
  }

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
    fun cameraName(entity: String?) = Entities.humanize(entity?.substringAfter('.') ?: "Camera")
  }
}
