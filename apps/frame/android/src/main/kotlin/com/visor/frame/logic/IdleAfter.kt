package com.visor.frame.logic

import com.visor.frame.generated.FrameLayoutContract

object IdleAfter {
  val CHOICES = FrameLayoutContract.IDLE_AFTER.toSet()
  const val DEFAULT = FrameLayoutContract.IDLE_AFTER_DEFAULT

  fun parse(value: Any?): Int = (value as? Number)?.toDouble()?.takeIf { it % 1.0 == 0.0 }?.toInt()?.takeIf { it in CHOICES } ?: DEFAULT

  fun delayMs(seconds: Int, night: Boolean = false): Long? = when {
    seconds != 0 -> seconds * 1000L
    night -> DEFAULT * 1000L
    else -> null
  }

  fun nightWins(showing: Boolean, nightBegan: Boolean) = showing && nightBegan
}
