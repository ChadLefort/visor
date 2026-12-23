package com.visor.frame.logic

import com.visor.frame.data.Phase
import com.visor.frame.generated.FrameTalkEye
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TalkEyeTest {
  private val delta = 1e-6

  @Test
  fun movesThroughThePhasesAsTheWebDoes() {
    val eye = TalkEye()
    var frame = 0
    for (case in FrameTalkEye.STEP_CASES) {
      repeat(case.frames) { eye.step(case.phase, case.level, FrameTalkEye.START + frame++ / FrameTalkEye.FPS) }
      assertEquals(case.x, eye.x, delta)
      assertEquals(case.y, eye.y, delta)
      assertEquals(case.lid, eye.lid, delta)
      assertEquals(case.glow, eye.glow, delta)
    }
  }

  @Test
  fun theDotsAnswerTheVoiceAsTheWebsDo() {
    val dots = TalkDots(FrameTalkEye.DOT_CELLS, FrameTalkEye.DOT_RADIUS, FrameTalkEye.DOT_REACH)
    assertEquals(FrameTalkEye.DOT_COUNT, dots.size)
    FrameTalkEye.DOT_CASES.forEachIndexed { index, case ->
      val dot = index * FrameTalkEye.DOT_EVERY
      assertEquals(case.at, dots.at[dot])
      assertEquals(case.needs, dots.needs(dot), delta)
      assertEquals(case.strength, dots.strength(dot), delta)
      assertEquals(case.quiet, dots.light(dot, 0.4), delta)
      assertEquals(case.loud, dots.light(dot, 1.0), delta)
    }
  }

  @Test
  fun everyDotOfTheEyeIsWhereTheWebPutsIt() {
    val letters = mapOf(0 to '.', 1 to 's', 2 to 'd', 3 to 'h', 4 to 'a')
    for (case in FrameTalkEye.EYE_CASES) {
      val eye = EyePixels(case.cells, EyeInks(shell = 1, shade = 2, hollow = 3, accent = 4))
      eye.look(case.x, case.y, TalkEye.lidAt(case.t), case.t)
      assertEquals(case.dots, eye.pixels.map(letters::getValue).joinToString(""))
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
