package com.visor.frame.logic

import com.visor.frame.data.Phase
import com.visor.frame.data.Voice

/**
 * When the mascot shows: while a Home Assistant voice satellite listens, thinks or speaks, and with
 * the reply for a while after it goes quiet, timed from when the frame saw that. A reply already
 * quiet when the frame starts stays down. Closing it hides that exchange until the satellite
 * starts another. As the web page's VoiceGate.
 */
class VoiceGate(private val lingerMs: Long = LINGER_MS) {
  private var seen: Phase? = null
  private var started = false
  private var closedAt: String? = null
  private var lingering: String? = null
  private var lingerUntil = 0L

  /** When the current phase began, for the motion's clock. */
  var phaseStart = 0L
    private set

  /** Takes a new voice section, seen at `now`. */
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

  /** When a lingering reply goes, or null when none is up. */
  fun lingersUntil(voice: Voice?): Long? = lingerUntil.takeIf { voice != null && lingering == voice.at }

  fun close(voice: Voice?) {
    closedAt = voice?.at
  }

  companion object {
    /** How long the reply stays up after the satellite goes quiet. */
    const val LINGER_MS = 8000L
  }
}
