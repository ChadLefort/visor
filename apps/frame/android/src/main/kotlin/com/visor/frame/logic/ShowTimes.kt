package com.visor.frame.logic

/**
 * One tap's way to the screen it brings, in uptime milliseconds: the finger lifting, the show
 * beginning, its views made, then filled, then laid out and drawn. Only the screen's name goes in
 * the log, never what it shows.
 */
class ShowTimes(private val clock: () -> Long, val tap: Long, val start: Long) {
  var built = start
    private set
  var bound = start
    private set

  /** The screen shown: a tab's id or a detail's kind. */
  var name = ""

  /** Whether this is the first time that screen shows. */
  var first = false

  /** Whether the log already waits for its frame. */
  var watched = false

  fun built() {
    built = clock()
    bound = built
  }

  fun bound() {
    bound = clock()
  }

  /** The log's line once the frame is drawn: laid out at `laidOut`, on screen at `drawn`. */
  fun line(laidOut: Long, drawn: Long): String =
    "Shown $name ${if (first) "first" else "again"}: click ${start - tap}, build ${built - start}, bind ${bound - built}, " +
      "layout ${laidOut - bound}, draw ${drawn - laidOut}, total ${drawn - tap} ms"
}

/**
 * Holds the last tap until a screen shows from it. Nothing is timed without a tap, so the photos,
 * the minute's clock and a section's update cost one check.
 */
class ShowTimer(private val clock: () -> Long) {
  private var tap = 0L
  private var waiting = false

  /** A finger lifted at `at`, the event's own uptime. */
  fun tapped(at: Long) {
    tap = at
    waiting = true
  }

  /** Times the show beginning now when a recent tap brought it, else null. */
  fun begin(): ShowTimes? {
    if (!waiting) return null
    waiting = false
    val now = clock()
    return if (now - tap <= TAP_MS) ShowTimes(clock, tap, now) else null
  }

  /** Times a show beginning now from its tap, or from now when nothing tapped, as the photos coming back by themselves. */
  fun beginAnyway(): ShowTimes = begin() ?: clock().let { ShowTimes(clock, it, it) }

  private companion object {
    /** A tap this old brought no screen of its own: a section's update, say, isn't timed from it. */
    const val TAP_MS = 2_000L
  }
}
