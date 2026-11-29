package com.visor.frame.camera

import com.visor.frame.net.Scheduler

/** Null [slot] means the doorbell's full-screen view. */
data class Placement<T>(val slot: T?, val entity: String)

/** Manages the single camera view, lingering [lingerMs] after hiding so quick tab swipes keep the stream alive. */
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

  val placement: Placement<T>?
    get() = ring?.let { Placement(null, it) } ?: cards.entries.lastOrNull()?.let { Placement(it.key, it.value) }

  val streaming: Boolean get() = placement != null

  fun show(slot: T, entity: String) {
    cards.remove(slot)
    cards[slot] = entity
    apply()
  }

  fun hide(slot: T) {
    if (cards.remove(slot) != null) apply()
  }

  fun ring(entity: String?) {
    if (ring == entity) return
    ring = entity
    apply()
  }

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
    const val LINGER_MS = 10_000L
  }
}
