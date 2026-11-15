package com.visor.frame.ui

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.content.Context
import android.provider.Settings
import android.view.View
import android.view.ViewPropertyAnimator

/**
 * The dashboard's few transitions, in one place: short, each drawn on a hardware layer only while
 * it runs, and none at all with the system's animator scale at 0, as reduced motion sets it. Only
 * what comes fades in, over what goes, and takes every tap from the start; what goes is hidden at
 * once, or between the dashboard and the photos once the fade ends, so a tap during a fade acts on
 * the screen fading in. A duration of 0 leaves that kind out.
 */
object Fades {
  /** Between tabs: the new one fades in. */
  const val TAB_MS = 150L

  /** A card over the tab and the confirm dialog: a fade and a rise in. */
  const val DETAIL_MS = 180L

  /** How far a detail rises as it comes, in dp at the owner's scale. */
  const val RISE = 12f

  /**
   * Whether a detail screen fades in rising as it opens, and the tab fades back in as it closes.
   * Off until a lost tap after it is understood: on, it also logs each touch's way down the views
   * and each to-do box's click under `VisorFrame`, for the device tests to show where taps go.
   */
  const val DETAIL_FADE = false

  /** From the photos to the dashboard, over the photo: quick, as it answers a tap. */
  const val WAKE_MS = 180L

  /**
   * From the dashboard to the photos, over the dashboard: the wake's crossfade and curve, slower,
   * as nothing waits on it, and well under the photos' own 1.2 s crossfade from slide to slide.
   */
  const val IDLE_MS = 500L

  /** How long the dashboard waits for the photos' slide before the clock fades in without it. */
  const val IDLE_WAIT_MS = 2500L

  /** Whether transitions run: not with the system's animator scale at 0. */
  fun on(context: Context) =
    Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) != 0f
}

/**
 * Runs this animation of `view` on a hardware layer that the next frame draws, and drops the layer
 * when it ends or is cancelled. `withLayer()` builds the layer as the animation starts instead: it
 * records and renders the whole view while the tap that started it waits, which the frame's log
 * showed as a tab's build and the wake's bind. Called after the properties are set, so a fade it
 * replaces has already let its layer go.
 */
fun ViewPropertyAnimator.onLayer(view: View): ViewPropertyAnimator {
  view.setLayerType(View.LAYER_TYPE_HARDWARE, null)
  return setListener(object : AnimatorListenerAdapter() {
    override fun onAnimationEnd(animation: Animator) {
      view.setLayerType(View.LAYER_TYPE_NONE, null)
    }
  })
}
