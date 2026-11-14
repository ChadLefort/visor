package com.visor.frame.camera

import com.visor.frame.net.Scheduler

/** Where the one camera view goes: a card's slot, or the doorbell's full-screen view when [slot] is null. */
data class Placement<T>(val slot: T?, val entity: String)

/**
 * The frame's one camera view, wherever a camera shows. The doorbell's view comes first, then the
 * card shown last. With nowhere to go, the view waits [lingerMs] before it's destroyed, so a quick
 * swipe away and back finds the camera still connected; showing anything in that time keeps it.
 * [place] puts the view at a placement, or takes it off screen with null; [destroy] ends it.
 */
class CameraLifecycle<T : Any>(
  private val scheduler: Scheduler,
  private val place: (Placement<T>?) -> Unit,
  private val destroy: () -> Unit,
  private val lingerMs: Long = LINGER_MS,
) {
  private val cards = LinkedHashMap<T, String>()
  private var ring: String? = null
  private var alive = false
  private val end = Runnable {
    alive = false
    destroy()
  }

  /** Where the view is now, or null when it's off screen. */
  val placement: Placement<T>?
    get() = ring?.let { Placement(null, it) } ?: cards.entries.lastOrNull()?.let { Placement(it.key, it.value) }

  /** Whether a camera is on screen, streaming. */
  val streaming: Boolean get() = placement != null

  fun show(slot: T, entity: String) {
    cards.remove(slot)
    cards[slot] = entity
    apply()
  }

  fun hide(slot: T) {
    if (cards.remove(slot) != null) apply()
  }

  /** The doorbell's camera fills the frame, or with null, gives the frame back. */
  fun ring(entity: String?) {
    if (ring == entity) return
    ring = entity
    apply()
  }

  /** Ends the view at once, as when the frame leaves the screen; showing anything again starts a new one. */
  fun stop() {
    cards.clear()
    ring = null
    scheduler.cancel(end)
    place(null)
    if (alive) end.run()
  }

  private fun apply() {
    val next = placement
    place(next)
    if (next != null) {
      alive = true
      scheduler.cancel(end)
    } else if (alive) {
      scheduler.cancel(end)
      scheduler.postDelayed(end, lingerMs)
    }
  }

  companion object {
    /** How long the view stays connected after the last camera goes from the screen. */
    const val LINGER_MS = 10_000L
  }
}
