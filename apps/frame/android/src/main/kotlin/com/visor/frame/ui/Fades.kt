package com.visor.frame.ui

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.content.Context
import android.provider.Settings
import android.view.View
import android.view.ViewPropertyAnimator

object Fades {
  const val TAB_MS = 150L
  const val DETAIL_MS = 180L
  const val RISE = 12f

  /**
   * Whether a detail screen fades in rising as it opens, and the tab fades back in as it closes.
   * Off until a lost tap after it is understood: on, it also logs each touch's way down the views
   * and each to-do box's click under `VisorFrame`, for the device tests to show where taps go.
   */
  const val DETAIL_FADE = false

  const val WAKE_MS = 180L
  const val IDLE_MS = 500L
  const val IDLE_WAIT_MS = 2500L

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
