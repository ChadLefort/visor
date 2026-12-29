package com.visor.frame.logic

import com.visor.frame.cases.Cases
import com.visor.frame.cases.int
import com.visor.frame.cases.strings
import com.visor.frame.data.Phase
import com.visor.frame.generated.FrameTalkEye
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TalkEyeTest {
  private val delta = 1e-6
  private val cases = Cases.group("talkEye")
  private val phases = mapOf(
    "calm" to FrameTalkEye.CALM,
    "listening" to FrameTalkEye.LISTENING,
    "thinking" to FrameTalkEye.THINKING,
    "speaking" to FrameTalkEye.SPEAKING,
    "still" to FrameTalkEye.STILL,
  )

  @Test
  fun movesThroughThePhasesAsTheWebDoes() {
    val eye = TalkEye()
    var frame = 0
    for (case in cases.list("steps") { it }) {
      val phase = phases.getValue(case.string("phase"))
      repeat(case.int("frames")) { eye.step(phase, case.number("level"), cases.number("start") + frame++ / cases.number("fps")) }
      assertEquals(case.number("x"), eye.x, delta)
      assertEquals(case.number("y"), eye.y, delta)
      assertEquals(case.number("lid"), eye.lid, delta)
      assertEquals(case.number("glow"), eye.glow, delta)
    }
  }

  @Test
  fun theDotsAnswerTheVoiceAsTheWebsDo() {
    val expected = cases.obj("dots")
    val cells = expected.int("cells")
    val dots = TalkDots(cells, expected.number("radius"), expected.number("reach"))
    assertEquals(expected.int("count"), dots.size)
    expected.list("shown") { it }.forEachIndexed { index, case ->
      val dot = index * expected.int("every")
      assertEquals(case.int("y") * cells + case.int("x"), dots.at[dot])
      assertEquals(case.number("needs"), dots.needs(dot), delta)
      assertEquals(case.number("strength"), dots.strength(dot), delta)
      assertEquals(case.number("quiet"), dots.light(dot, 0.4), delta)
      assertEquals(case.number("loud"), dots.light(dot, 1.0), delta)
    }
  }

  @Test
  fun everyDotOfTheEyeIsWhereTheWebPutsIt() {
    val letters = mapOf(0 to '.', 1 to 's', 2 to 'd', 3 to 'h', 4 to 'a')
    for (case in Cases.of("eyePixels")) {
      val eye = EyePixels(case.int("cells"), EyeInks(shell = 1, shade = 2, hollow = 3, accent = 4))
      eye.look(case.number("x"), case.number("y"), TalkEye.lidAt(case.number("t")), case.number("t"))
      assertEquals(case.strings("rows").joinToString(""), eye.pixels.map(letters::getValue).joinToString(""))
    }
  }

  @Test
  fun comesToRestOnceTheVoiceIsDone() {
    val eye = TalkEye()
    repeat(60) { eye.step(TalkEye.phase(Phase.SPEAKING), 1.0, 100 + it / 30.0) }
    assertFalse(eye.still)
    repeat(90) { if (!eye.still) eye.step(TalkEye.phase(Phase.IDLE), 0.0, 102 + it / 30.0) }
    assertTrue(eye.still)
  }
}
