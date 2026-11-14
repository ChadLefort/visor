package com.visor.frame.ui

import android.content.Context
import android.provider.Settings
import android.view.MotionEvent
import android.widget.FrameLayout

/**
 * The dashboard's few transitions, in one place: short, each drawn on a hardware layer only while
 * it runs, and none at all with the system's animator scale at 0, as reduced motion and the device
 * tests set it. A tap during one acts at once: what's leaving is an [InertLayer] and passes it on.
 */
object Fades {
  /** Between tabs: the old one fades out as the new one fades in. */
  const val TAB_MS = 150L

  /** A detail screen, a card over the tab and the confirm dialog: a fade and a rise in, the reverse out. */
  const val DETAIL_MS = 180L

  /** How far a detail rises as it comes, in dp at the owner's scale. */
  const val RISE = 12f

  /** From the photos to the dashboard, and back. */
  const val WAKE_MS = 180L

  /** Whether transitions run: not with the system's animator scale at 0. */
  fun on(context: Context) =
    Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) != 0f
}

/** A screen's layer that, while [inert], lets every touch through to what's under it, as one fading out does. */
class InertLayer(context: Context) : FrameLayout(context) {
  var inert = false

  override fun dispatchTouchEvent(event: MotionEvent): Boolean = !inert && super.dispatchTouchEvent(event)
}
