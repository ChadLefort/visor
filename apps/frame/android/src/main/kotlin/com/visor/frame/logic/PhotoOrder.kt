package com.visor.frame.logic

import com.visor.frame.generated.FrameWire
import java.util.Random

/**
 * Which photo comes next, by the album's `order`: `album` goes through in the album's order,
 * `shuffle` shows every photo once in a random order and shuffles again after the last, and
 * `random` picks any photo each time, never the same one twice in a row. [peek] says what [next]
 * will answer without moving on, so a portrait pair knows its partner before it's shown.
 */
class PhotoOrder(private val random: Random = Random()) {
  var mode = ALBUM
    private set
  private var count = 0
  private var deck = IntArray(0)
  private var cursor = 0
  private var nextDeck: IntArray? = null
  private var picked = -1
  private var pickedAfter = -1

  /** A new list or a new order: shuffle starts over with a new deck. */
  fun reset(count: Int, mode: String) {
    this.count = count
    this.mode = if (mode == SHUFFLE || mode == RANDOM) mode else ALBUM
    deck = shuffled(-1)
    cursor = 0
    nextDeck = null
    picked = -1
    pickedAfter = -1
  }

  /** Where a new list starts: its first photo, the shuffled deck's first, or any. */
  fun first(): Int = when {
    count == 0 -> 0
    mode == SHUFFLE -> deck[0].also { cursor = 0 }
    mode == RANDOM -> random.nextInt(count)
    else -> 0
  }

  /** The photo after `current`, without moving on. */
  fun peek(current: Int): Int {
    if (count < 2) return 0
    return when (mode) {
      SHUFFLE -> {
        val at = deck.indexOf(current).takeIf { it >= 0 } ?: cursor
        if (at + 1 < count) deck[at + 1] else (nextDeck ?: shuffled(current).also { nextDeck = it })[0]
      }
      RANDOM -> {
        if (pickedAfter != current) {
          pickedAfter = current
          picked = (random.nextInt(count - 1)).let { if (it >= current) it + 1 else it }
        }
        picked
      }
      else -> (current + 1) % count
    }
  }

  /** The photo after `current`, moving on to it. */
  fun next(current: Int): Int {
    val upcoming = peek(current)
    when (mode) {
      SHUFFLE -> {
        val at = deck.indexOf(current).takeIf { it >= 0 } ?: cursor
        if (at + 1 < count) cursor = at + 1 else {
          deck = nextDeck ?: shuffled(current)
          nextDeck = null
          cursor = 0
        }
      }
      RANDOM -> pickedAfter = -1
    }
    return upcoming
  }

  /** Every photo once, in a random order that doesn't start with `last`, so none shows twice running. */
  private fun shuffled(last: Int): IntArray {
    val out = IntArray(count) { it }
    for (i in count - 1 downTo 1) {
      val j = random.nextInt(i + 1)
      val t = out[i]
      out[i] = out[j]
      out[j] = t
    }
    if (count > 1 && out[0] == last) {
      val t = out[0]
      out[0] = out[1]
      out[1] = t
    }
    return out
  }

  companion object {
    const val ALBUM = FrameWire.PHOTO_ORDER_ALBUM
    const val SHUFFLE = FrameWire.PHOTO_ORDER_SHUFFLE
    const val RANDOM = FrameWire.PHOTO_ORDER_RANDOM
  }
}
