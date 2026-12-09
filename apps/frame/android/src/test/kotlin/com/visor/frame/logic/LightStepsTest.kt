package com.visor.frame.logic

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LightStepsTest {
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
