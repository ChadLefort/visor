package com.visor.frame.logic

/** Optimistic Home Assistant values held until HA reports a change, [settleMs] elapses, or the call fails. */
class Pending(private val settleMs: Long = SETTLE_MS) {
  private class Held<T>(val value: T, val from: T?, val mark: Long, var until: Long)

  private val states = HashMap<String, Held<String>>()
  private val numbers = HashMap<String, Held<Double>>()
  private var marks = 0L

  fun state(id: String, actual: String, now: Long): String {
    val held = states[id] ?: return actual
    return if (held.from == actual && now < held.until) held.value else actual
  }

  /** With [untilMatch] (e.g. a slider whose earlier updates are still arriving), only a matching value replaces the held one. */
  fun number(key: String, actual: Double?, now: Long, untilMatch: Boolean = false): Double? {
    val held = numbers[key] ?: return actual
    if (now >= held.until) return actual
    val holds = if (untilMatch) actual != held.value else held.from == actual
    return if (holds) held.value else actual
  }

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

  fun settle(id: String, mark: Long, now: Long) {
    states[id]?.takeIf { it.mark == mark }?.until = now + settleMs
  }

  fun drop(key: String, mark: Long) {
    if (states[key]?.mark == mark) states.remove(key)
    if (numbers[key]?.mark == mark) numbers.remove(key)
  }

  companion object {
    const val SETTLE_MS = 10_000L
  }
}
