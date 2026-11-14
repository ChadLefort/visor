package com.visor.frame.net

/**
 * What the frame tells Visor it shows (`POST /api/frame/showing`): `idle` for the photos, `night`,
 * a tab's id, or `voice`. A change waits [WAIT_MS] for the screen to settle, so a run of swipes
 * through the tabs sends only where it stopped; the same screen twice sends once. Visor forgets
 * when the stream drops, so [resend] tells it again; a send that fails is tried at the next change.
 */
class Showing(private val scheduler: Scheduler, private val send: (String, (Boolean) -> Unit) -> Unit) {
  private var wanted: String? = null
  private var sent: String? = null
  private val fire = Runnable {
    val next = wanted ?: return@Runnable
    if (next == sent) return@Runnable
    sent = next
    send(next) { ok -> if (!ok && sent == next) sent = null }
  }

  fun show(screen: String) {
    if (screen.isEmpty()) return
    wanted = screen.take(40)
    scheduler.cancel(fire)
    scheduler.postDelayed(fire, WAIT_MS)
  }

  /** Says the screen again, as after the stream reconnects. */
  fun resend() {
    sent = null
    wanted?.let(::show)
  }

  companion object {
    const val WAIT_MS = 800L
  }
}
