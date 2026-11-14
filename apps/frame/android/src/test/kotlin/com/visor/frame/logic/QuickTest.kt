package com.visor.frame.logic

import com.visor.frame.data.Brightness
import com.visor.frame.generated.FrameLayoutContract
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class QuickTest {
  @Test
  fun showsTheNightClockInTheNightHoursUnlessAwakeAndWheneverAsked() {
    val now = 1_000_000L
    assertTrue(Quick.nightClock(nightHours = true, awakeUntil = null, now = now, asked = false))
    assertFalse(Quick.nightClock(nightHours = true, awakeUntil = now + 1, now = now, asked = false))
    assertTrue(Quick.nightClock(nightHours = true, awakeUntil = now - 1, now = now, asked = false))
    assertFalse(Quick.nightClock(nightHours = false, awakeUntil = null, now = now, asked = false))
    assertTrue(Quick.nightClock(nightHours = false, awakeUntil = now + 1, now = now, asked = true))
  }

  @Test
  fun waitsTheOwnersTimeOrOnNeverAMinuteInTheNightHours() {
    assertEquals(30_000L, IdleAfter.delayMs(30))
    assertEquals(30_000L, IdleAfter.delayMs(30, night = true))
    assertNull(IdleAfter.delayMs(0))
    assertEquals(60_000L, IdleAfter.delayMs(0, night = true))
  }

  @Test
  fun dimsToTheDraggedLevelThenTheNightsOrTheDays() {
    assertEquals(60, Quick.level(Brightness(60, 5), dark = false, preview = null))
    assertEquals(5, Quick.level(Brightness(60, 5), dark = true, preview = null))
    assertNull(Quick.level(Brightness(null, 5), dark = false, preview = null))
    assertEquals(30, Quick.level(Brightness(null, 5), dark = false, preview = 30))
  }

  @Test
  fun mapsTheTrackToEachSlidersRange() {
    assertEquals(5, Quick.along(0, FrameLayoutContract.BRIGHTNESS_DAY))
    assertEquals(100, Quick.along(100, FrameLayoutContract.BRIGHTNESS_DAY))
    assertEquals(53, Quick.along(50, FrameLayoutContract.BRIGHTNESS_DAY))
    assertEquals(1, Quick.along(-10, FrameLayoutContract.BRIGHTNESS_NIGHT))
    assertEquals(40, Quick.along(130, FrameLayoutContract.BRIGHTNESS_NIGHT))
    assertEquals(0, Quick.share(5, FrameLayoutContract.BRIGHTNESS_DAY))
    assertEquals(100, Quick.share(40, FrameLayoutContract.BRIGHTNESS_NIGHT))
    assertEquals(100, Quick.share(90, FrameLayoutContract.BRIGHTNESS_NIGHT))
  }

  @Test
  fun countsAnAlbumsPhotos() {
    assertEquals("1 photo", Quick.photoCount(1))
    assertEquals("96 photos", Quick.photoCount(96))
    assertEquals("1,208 photos", Quick.photoCount(1208))
  }
}
