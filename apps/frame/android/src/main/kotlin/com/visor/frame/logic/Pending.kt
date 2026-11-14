package com.visor.frame.logic

/**
 * What the owner just asked Home Assistant for, shown ahead of it: an entity's state ("on" at once
 * after a tap) or a number (a brightness, a thermostat target) by key. A held value shows until
 * Home Assistant reports a change, the wait after the call runs out, or the call fails and [drop]
 * puts the real one back. Sensitive entities never get here, since Visor asks first.
 */
class Pending(private val settleMs: Long = SETTLE_MS) {
  private class Held<T>(val value: T, val from: T?, val mark: Long, var until: Long)

  private val states = HashMap<String, Held<String>>()
  private val numbers = HashMap<String, Held<Double>>()
  private var marks = 0L

  /** The state to show for an entity whose Home Assistant state is `actual`. */
  fun state(id: String, actual: String, now: Long): String {
    val held = states[id] ?: return actual
    return if (held.from == actual && now < held.until) held.value else actual
  }

  /**
   * The number to show for `key` whose Home Assistant value is `actual`. With `untilMatch` (a
   * slider whose earlier values are still coming back) only that value from Home Assistant replaces
   * it; otherwise any new one does.
   */
  fun number(key: String, actual: Double?, now: Long, untilMatch: Boolean = false): Double? {
    val held = numbers[key] ?: return actual
    if (now >= held.until) return actual
    val holds = if (untilMatch) actual != held.value else held.from == actual
    return if (holds) held.value else actual
  }

  /** Holds a state while its call is on the way; answers a mark for [settle] or [drop]. */
  fun holdState(id: String, value: String, from: String): Long {
    val mark = ++marks
    states[id] = Held(value, from, mark, Long.MAX_VALUE)
    return mark
  }

  fun holdNumber(key: String, value: Double, from: Double?, now: Long): Long {
    val mark = ++marks
    numbers[key] = Held(value, from, mark, now + settleMs)
    return mark
  }

  /** The call went through: the held value waits this long for Home Assistant to agree. */
  fun settle(id: String, mark: Long, now: Long) {
    states[id]?.takeIf { it.mark == mark }?.until = now + settleMs
  }

  /** The call failed: show Home Assistant's value again, unless a later tap holds another. */
  fun drop(key: String, mark: Long) {
    if (states[key]?.mark == mark) states.remove(key)
    if (numbers[key]?.mark == mark) numbers.remove(key)
  }

  companion object {
    /** After Home Assistant took a call, the shown value waits this long for the stream to agree. */
    const val SETTLE_MS = 10_000L
  }
}
