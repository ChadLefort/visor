package com.visor.frame.logic

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LightStepsTest {
  private val steps = LightSteps.DEFAULT

  @Test
  fun snapsADragWithinThreePercent() {
    assertEquals(30, LightSteps.snap(27, steps))
    assertEquals(30, LightSteps.snap(33, steps))
    assertEquals(26, LightSteps.snap(26, steps))
    assertEquals(34, LightSteps.snap(34, steps))
    assertEquals(100, LightSteps.snap(97, steps))
    assertEquals(62, LightSteps.snap(62, steps))
  }

  @Test
  fun landsATapOnTheMarkWithin24Px() {
    // A 400 px track: 30 is at 120 px.
    assertEquals(30, LightSteps.hit(120f, 400f, steps, 24f))
    assertEquals(30, LightSteps.hit(97f, 400f, steps, 24f))
    assertEquals(30, LightSteps.hit(143f, 400f, steps, 24f))
    assertNull(LightSteps.hit(95f, 400f, steps, 24f))
    // Between two marks within reach of both, the nearer wins: 50 at 200 px, 75 at 300.
    assertEquals(75, LightSteps.hit(290f, 400f, steps, 24f))
    // A short track: marks 10 px apart still each take the taps nearest them.
    assertEquals(10, LightSteps.hit(12f, 100f, steps, 24f))
    assertEquals(30, LightSteps.hit(26f, 100f, steps, 24f))
  }

  @Test
  fun lightsTheButtonWithinTwoPercent() {
    assertEquals(30, LightSteps.lit(29, steps))
    assertEquals(30, LightSteps.lit(32, steps))
    assertNull(LightSteps.lit(33, steps))
    assertNull(LightSteps.lit(62, steps))
  }

  @Test
  fun readsTheOwnersStepsOrNone() {
    assertEquals(listOf(5, 20, 30, 60, 90), LightSteps.parse(listOf(5, 20, 30.0, 60, 90)))
    assertNull(LightSteps.parse(listOf(5, 20, 30, 60)))
    assertNull(LightSteps.parse(listOf(5, 30, 20, 60, 90)))
    assertNull(LightSteps.parse(listOf(0, 20, 30, 60, 90)))
    assertNull(LightSteps.parse(listOf(5, 20, 30.5, 60, 90)))
    assertNull(LightSteps.parse(listOf(5, 20, "30", 60, 90)))
  }
}
