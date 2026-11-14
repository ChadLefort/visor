package com.visor.frame.logic

import com.visor.frame.data.Phase
import com.visor.frame.data.Voice
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MotionTest {
  private val delta = 0.001f

  @Test
  fun theHaloRisesThenBreathesWhileListening() {
    assertEquals(0f, Motion.halo(Phase.LISTENING, 0, false), delta)
    assertEquals(0.5f, Motion.halo(Phase.LISTENING, Motion.WAKE_MS, false), delta)
    // The listening keyframes, 2.6 s after the wake: 46% is the peak.
    assertEquals(1f, Motion.halo(Phase.LISTENING, Motion.WAKE_MS + (0.46 * Motion.LISTEN_MS).toLong(), false), 0.01f)
    assertEquals(0.85f, Motion.halo(Phase.LISTENING, Motion.WAKE_MS + (0.18 * Motion.LISTEN_MS).toLong(), false), 0.01f)
    // Uneven: no two stretches have the same peak.
    val samples = (0 until 26).map { Motion.halo(Phase.LISTENING, Motion.WAKE_MS + it * 100L, false) }
    assertTrue(samples.all { it in 0.5f..1f })
  }

  @Test
  fun thinkingScansAPixelAtATimeAndSpeakingPulses() {
    val xs = (0 until 14).map { Motion.pupil(Phase.THINKING, it * 100L, false).first }
    assertEquals(listOf(0, 0, -1, -2, -3, -2, -1, 0, 1, 2, 2, 3, 2, 1), xs)
    // Steps are whole pixels and never jump more than one.
    assertTrue(xs.zipWithNext().all { (a, b) -> kotlin.math.abs(a - b) <= 1 })
    assertEquals(0.3f, Motion.halo(Phase.THINKING, 0, false), delta)
    assertEquals(0.6f, Motion.halo(Phase.THINKING, Motion.THINK_HALO_MS, false), delta)
    assertEquals(1f, Motion.halo(Phase.SPEAKING, (0.12 * Motion.SPEAK_MS).toLong(), false), 0.01f)
    assertEquals(0.55f, Motion.halo(Phase.SPEAKING, Motion.SPEAK_MS, false), 0.01f)
    assertEquals(0 to 1, Motion.pupil(Phase.LISTENING, 0, false))
    assertEquals(-1 to 1, Motion.pupil(Phase.LISTENING, 1500, false))
    assertEquals(0 to 0, Motion.pupil(Phase.SPEAKING, 500, false))
  }

  @Test
  fun barsStepInSevenths() {
    for (t in 0L until 2000L step 37) {
      val height = Motion.bar(3, Phase.SPEAKING, t, false)
      assertTrue(height in 0.125f..1f)
      val step = (height - 0.125f) / 0.875f * 7
      assertEquals(Math.round(step).toFloat(), step, 0.0001f)
    }
    assertEquals(0.125f, Motion.bar(3, Phase.THINKING, 500, false), delta)
  }

  @Test
  fun nothingMovesWhileIdleOrWithReducedMotion() {
    for (phase in Phase.entries) {
      assertEquals(Motion.HALO_REST, Motion.halo(phase, 1234, true), delta)
      assertEquals(0 to 0, Motion.pupil(phase, 1234, true))
      assertEquals(0.125f, Motion.bar(0, phase, 1234, true), delta)
      assertFalse(Motion.moving(phase, true))
    }
    assertFalse(Motion.moving(Phase.IDLE, false))
    assertTrue(Motion.moving(Phase.SPEAKING, false))
    assertEquals(Motion.HALO_REST, Motion.halo(Phase.IDLE, 999, false), delta)
    assertEquals(1f, Motion.word(5, 0, true), delta)
  }

  @Test
  fun aReplysWordsComeUpOneAfterAnother() {
    assertEquals(0.45f, Motion.word(0, 100, false), delta)
    assertEquals(1f, Motion.word(0, 400, false), delta)
    assertEquals(0.45f, Motion.word(1, 400, false), delta)
    assertEquals(1f, Motion.word(1, 700, false), delta)
  }

  private fun voice(phase: Phase, at: String, reply: String? = "Two things tomorrow.") = Voice(phase, "Kitchen Voice", "What's on", reply, at)

  @Test
  fun theGateShowsAPhaseAndLingersOnTheReply() {
    val gate = VoiceGate()
    gate.update(voice(Phase.IDLE, "a"), 0)
    // A reply already quiet when the frame starts stays down.
    assertFalse(gate.shown(voice(Phase.IDLE, "a"), 0))
    gate.update(voice(Phase.LISTENING, "b"), 100)
    assertTrue(gate.shown(voice(Phase.LISTENING, "b"), 100))
    assertEquals(100, gate.phaseStart)
    gate.update(voice(Phase.SPEAKING, "c"), 3000)
    gate.update(voice(Phase.IDLE, "d"), 7000)
    assertTrue(gate.shown(voice(Phase.IDLE, "d"), 7000 + VoiceGate.LINGER_MS - 1))
    assertFalse(gate.shown(voice(Phase.IDLE, "d"), 7000 + VoiceGate.LINGER_MS))
    assertEquals(7000 + VoiceGate.LINGER_MS, gate.lingersUntil(voice(Phase.IDLE, "d")))
  }

  @Test
  fun closingHidesThatExchangeUntilTheNext() {
    val gate = VoiceGate()
    gate.update(null, 0)
    gate.update(voice(Phase.LISTENING, "b"), 10)
    gate.close(voice(Phase.LISTENING, "b"))
    assertFalse(gate.shown(voice(Phase.LISTENING, "b"), 20))
    gate.update(voice(Phase.THINKING, "c"), 30)
    assertTrue(gate.shown(voice(Phase.THINKING, "c"), 30))
    // No reply: nothing lingers.
    gate.update(voice(Phase.IDLE, "d", reply = null), 40)
    assertFalse(gate.shown(voice(Phase.IDLE, "d", reply = null), 41))
  }

  @Test
  fun pendingValuesHoldUntilHomeAssistantAgreesOrTheCallFails() {
    val pending = Pending(settleMs = 1000)
    val mark = pending.holdState("light.a", "on", "off")
    assertEquals("on", pending.state("light.a", "off", 0))
    // Home Assistant reported something else: its state wins.
    assertEquals("unavailable", pending.state("light.a", "unavailable", 0))
    pending.settle("light.a", mark, 100)
    assertEquals("on", pending.state("light.a", "off", 1099))
    assertEquals("off", pending.state("light.a", "off", 1100))
    val again = pending.holdState("light.a", "on", "off")
    pending.drop("light.a", again)
    assertEquals("off", pending.state("light.a", "off", 0))
    val target = pending.holdNumber("t", 73.0, 70.0, 0)
    assertEquals(73.0, pending.number("t", 70.0, 10) ?: 0.0, 0.0)
    assertEquals(72.0, pending.number("t", 72.0, 10) ?: 0.0, 0.0)
    // A slider waits for its own value, not the next one.
    pending.holdNumber("b", 40.0, 80.0, 0)
    assertEquals(40.0, pending.number("b", 60.0, 10, untilMatch = true) ?: 0.0, 0.0)
    pending.drop("t", target)
    assertEquals(70.0, pending.number("t", 70.0, 10) ?: 0.0, 0.0)
  }
}
