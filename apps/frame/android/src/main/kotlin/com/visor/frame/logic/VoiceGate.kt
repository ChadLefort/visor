package com.visor.frame.logic

import com.visor.frame.data.Phase
import com.visor.frame.data.Voice
import com.visor.frame.generated.FrameWire

class VoiceGate(private val lingerMs: Long = FrameWire.VOICE_LINGER_MS) {
  private var seen: Phase? = null
  private var started = false
  private var closedAt: String? = null
  private var lingering: String? = null
  private var lingerUntil = 0L

  var phaseStart = 0L
    private set

  fun update(voice: Voice?, now: Long) {
    val phase = voice?.phase
    if (!started) {
      started = true
      seen = phase
      phaseStart = now
      return
    }
    if (phase == seen) return
    val before = seen
    seen = phase
    phaseStart = now
    if (voice != null && phase == Phase.IDLE && before != null && before != Phase.IDLE && voice.reply != null) {
      lingering = voice.at
      lingerUntil = now + lingerMs
    }
  }

  fun shown(voice: Voice?, now: Long): Boolean {
    if (voice == null || closedAt == voice.at) return false
    return voice.phase != Phase.IDLE || (lingering == voice.at && now < lingerUntil)
  }

  fun lingersUntil(voice: Voice?): Long? = lingerUntil.takeIf { voice != null && lingering == voice.at }

  fun close(voice: Voice?) {
    closedAt = voice?.at
  }
}
