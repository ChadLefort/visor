package com.visor.frame.ui

import android.content.Context
import android.provider.Settings

/**
 * The dashboard's few transitions, in one place: short, each drawn on a hardware layer only while
 * it runs, and none at all with the system's animator scale at 0, as reduced motion sets it. Only
 * what comes fades in; what goes is hidden at once, so nothing hidden can be found or tapped, and a
 * tap during a fade acts on the screen fading in. A duration of 0 leaves that kind out.
 */
object Fades {
  /** Between tabs: the new one fades in. */
  const val TAB_MS = 150L

  /** A detail screen, a card over the tab and the confirm dialog: a fade and a rise in. */
  const val DETAIL_MS = 180L

  /** How far a detail rises as it comes, in dp at the owner's scale. */
  const val RISE = 12f

  /** From the photos to the dashboard. */
  const val WAKE_MS = 180L

  /** Whether transitions run: not with the system's animator scale at 0. */
  fun on(context: Context) =
    Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) != 0f
}
