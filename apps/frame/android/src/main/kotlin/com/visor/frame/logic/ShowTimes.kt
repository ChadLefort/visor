package com.visor.frame.logic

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
    const val TAP_MS = 2_000L
  }
}
