package com.visor.frame.logic

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class IdleFadeTest {
  @Test
  fun fadesInOnceASlideIsUp() {
    assertTrue(IdleFade.ready(running = true, slideOnScreen = true, album = 3, paired = true))
    assertFalse(IdleFade.ready(running = true, slideOnScreen = false, album = 3, paired = true))
  }

  @Test
  fun fadesInWithoutASlideWhenNoneIsComing() {
    assertTrue(IdleFade.ready(running = false, slideOnScreen = false, album = 3, paired = true))
    assertTrue(IdleFade.ready(running = true, slideOnScreen = false, album = 0, paired = true))
    assertTrue(IdleFade.ready(running = true, slideOnScreen = false, album = 3, paired = false))
  }

  @Test
  fun turnsAFadeRoundWithoutAJump() {
    assertEquals(0.75f, IdleFade.turned(0.25f), 0f)
    assertEquals(1f, IdleFade.turned(0f), 0f)
    assertEquals(0f, IdleFade.turned(1f), 0f)
    assertEquals(0f, IdleFade.turned(1.5f), 0f)
  }

  @Test
  fun takesWhatIsLeftOfTheFade() {
    assertEquals(500L, IdleFade.left(0f, 500))
    assertEquals(135L, IdleFade.left(0.25f, 180))
    assertEquals(0L, IdleFade.left(1f, 500))
    assertEquals(500L, IdleFade.left(-1f, 500))
  }

  @Test
  fun keepsTheSlideOnScreenUntilItChanges() {
    val kept = KeptSlide()
    assertFalse("nothing up yet", kept.reusable(0, onScreen = false))
    assertFalse("nothing put up yet", kept.reusable(0, onScreen = true))
    kept.shown(4)
    assertTrue(kept.reusable(4, onScreen = true))
    assertFalse(kept.reusable(5, onScreen = true))
    assertFalse(kept.reusable(4, onScreen = false))
    kept.forget()
    assertFalse(kept.reusable(4, onScreen = true))
  }
}
