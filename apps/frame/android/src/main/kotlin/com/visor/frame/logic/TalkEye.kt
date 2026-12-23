package com.visor.frame.logic

import com.visor.frame.data.Phase
import com.visor.frame.generated.FrameTalkEye
import kotlin.math.PI
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.sin

object Dither {
  fun speckle(x: Double, y: Double): Double {
    val value = sin(x * 127.1 + y * 311.7) * 43758.5453
    return value - floor(value)
  }
}

class TalkEye {
  var x = 0.0
    private set
  var y = 0.0
    private set
  var lid = 0.0
    private set
  var glow = FrameTalkEye.CALM.glow
    private set

  val still get() = x == 0.0 && y == 0.0 && lid == 0.0 && glow - FrameTalkEye.STILL.glow < 0.01

  fun step(phase: FrameTalkEye.Phase, level: Double, t: Double) {
    val turn = floor(t / LOOK_FOR)
    val angle = Dither.speckle(turn * 7.3, 3.1) * PI * 2
    val far = if (Dither.speckle(turn * 2.9, 8.7) > 0.3) 0.95 else 0.0
    val across = kotlin.math.cos(angle) * far * phase.glance + sin(t / FrameTalkEye.SCAN_EVERY * PI * 2) * phase.scan
    val down = sin(angle) * far * 0.7 * phase.glance
    val loud = phase.glow + level.coerceAtMost(1.0) * phase.voice

    x += (across - x) * FrameTalkEye.EASE
    y += (down - y) * FrameTalkEye.EASE
    if (hypot(across - x, down - y) < FrameTalkEye.SETTLED) {
      x = across
      y = down
    }
    lid = lidAt(t)
    glow += (loud - glow) * if (loud > glow) FrameTalkEye.RISE else FrameTalkEye.FALL
  }

  fun rest(phase: FrameTalkEye.Phase) {
    x = 0.0
    y = 0.0
    lid = 0.0
    glow = phase.glow + phase.voice / 2
  }

  companion object {
    private const val LOOK_FOR = 1.9
    private const val BLINK_EVERY = 4.7
    private const val BLINK = 0.26

    fun lidAt(t: Double): Double {
      val into = t % BLINK_EVERY
      return if (into < BLINK) sin(into / BLINK * PI) else 0.0
    }

    fun phase(phase: Phase) = when (phase) {
      Phase.IDLE -> FrameTalkEye.STILL
      Phase.LISTENING -> FrameTalkEye.LISTENING
      Phase.THINKING -> FrameTalkEye.THINKING
      Phase.SPEAKING -> FrameTalkEye.SPEAKING
    }

    fun breath(phase: Phase, t: Double): Double {
      val every = when (phase) {
        Phase.LISTENING -> FrameTalkEye.LISTENING_BREATH
        Phase.SPEAKING -> FrameTalkEye.SPEAKING_BREATH
        else -> return 0.0
      }
      val turn = t / every * PI * 2
      return 0.5 + 0.3 * sin(turn) + 0.2 * sin(turn * 2.7)
    }
  }
}
