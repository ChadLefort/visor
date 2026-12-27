package com.visor.frame.net

import com.visor.frame.generated.FrameWire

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
    wanted = screen.take(FrameWire.SHOWING_MAX)
    scheduler.cancel(fire)
    scheduler.postDelayed(fire, WAIT_MS)
  }

  fun resend() {
    sent = null
    wanted?.let(::show)
  }

  companion object {
    const val WAIT_MS = 800L
  }
}
