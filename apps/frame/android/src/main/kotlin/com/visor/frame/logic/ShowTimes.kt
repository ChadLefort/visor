package com.visor.frame.logic

/** Tap-to-draw latency in uptime ms. Only the screen name is logged, never displayed content. */
class ShowTimes(private val clock: () -> Long, val tap: Long, val start: Long) {
  var built = start
    private set
  var bound = start
    private set
  var name = ""
  var first = false
  var watched = false

  fun built() {
    built = clock()
    bound = built
  }

  fun bound() {
    bound = clock()
  }

  fun line(laidOut: Long, drawn: Long): String =
    "Shown $name ${if (first) "first" else "again"}: click ${start - tap}, build ${built - start}, bind ${bound - built}, " +
      "layout ${laidOut - bound}, draw ${drawn - laidOut}, total ${drawn - tap} ms"
}

class ShowTimer(private val clock: () -> Long) {
  private var tap = 0L
  private var waiting = false

  fun tapped(at: Long) {
    tap = at
    waiting = true
  }

  fun begin(): ShowTimes? {
    if (!waiting) return null
    waiting = false
    val now = clock()
    return if (now - tap <= TAP_MS) ShowTimes(clock, tap, now) else null
  }

  fun beginAnyway(): ShowTimes = begin() ?: clock().let { ShowTimes(clock, it, it) }

  private companion object {
    /** A tap this old brought no screen of its own: a section's update, say, isn't timed from it. */
    const val TAP_MS = 2_000L
  }
}
