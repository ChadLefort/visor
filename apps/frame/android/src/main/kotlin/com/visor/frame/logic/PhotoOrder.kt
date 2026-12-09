package com.visor.frame.logic

import com.visor.frame.generated.FrameWire

class PhotoOrder(private val random: () -> Double = Math::random) {
  var mode = ALBUM
    private set
  private var count = 0
  private var deck = IntArray(0)
  private var cursor = 0
  private var nextDeck: IntArray? = null

  fun reset(count: Int, mode: String) {
    this.count = count
    this.mode = if (mode == SHUFFLE) SHUFFLE else ALBUM
    deck = shuffled(-1)
    cursor = 0
    nextDeck = null
  }

  fun first(): Int = when {
    count == 0 -> 0
    mode == SHUFFLE -> deck[0].also { cursor = 0 }
    else -> 0
  }

  fun peek(current: Int): Int {
    if (count < 2) return 0
    if (mode != SHUFFLE) return (current + 1) % count
    val at = deck.indexOf(current).takeIf { it >= 0 } ?: cursor
    return if (at + 1 < count) deck[at + 1] else (nextDeck ?: shuffled(current).also { nextDeck = it })[0]
  }

  fun next(current: Int): Int {
    val upcoming = peek(current)
    if (mode == SHUFFLE) {
      val at = deck.indexOf(current).takeIf { it >= 0 } ?: cursor
      if (at + 1 < count) cursor = at + 1 else {
        deck = nextDeck ?: shuffled(current)
        nextDeck = null
        cursor = 0
      }
    }
    return upcoming
  }

  private fun shuffled(last: Int): IntArray = round(count, last, random)

  companion object {
    const val ALBUM = FrameWire.PHOTO_ORDER_ALBUM
    const val SHUFFLE = FrameWire.PHOTO_ORDER_SHUFFLE

    // oxlint-disable-next-line visor/comments -- mirrors the shared TypeScript rule
    /** A round as `shuffleRound` in `@visor/shared/frame/frame-shuffle` deals it from the same draws. */
    fun round(count: Int, last: Int, random: () -> Double): IntArray {
      val out = IntArray(count) { it }
      for (i in count - 1 downTo 1) {
        val j = (random() * (i + 1)).toInt()
        val t = out[i]
        out[i] = out[j]
        out[j] = t
      }
      return if (count > 1 && out[0] == last) IntArray(count) { out[(it + 1) % count] } else out
    }
  }
}
