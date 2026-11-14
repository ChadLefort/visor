package com.visor.frame.logic

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ShowTimesTest {
  @Test
  fun timesNothingWithoutATap() {
    val timer = ShowTimer { 1_000L }
    assertNull(timer.begin())
  }

  @Test
  fun timesOneShowPerTap() {
    var now = 10_000L
    val timer = ShowTimer { now }
    timer.tapped(9_960L)
    val times = checkNotNull(timer.begin())
    assertNull(timer.begin())
    times.name = "home"
    times.first = true
    now += 120
    times.built()
    now += 80
    times.bound()
    assertEquals(
      "Shown home first: click 40, build 120, bind 80, layout 60, draw 30, total 330 ms",
      times.line(laidOut = now + 60, drawn = now + 90),
    )
  }

  @Test
  fun leavesAnOldTapAlone() {
    val timer = ShowTimer { 20_000L }
    timer.tapped(10_000L)
    assertNull(timer.begin())
  }

  @Test
  fun saysAgainForAScreenShownBefore() {
    val times = ShowTimes({ 0L }, tap = 0L, start = 0L)
    times.name = "light"
    assertEquals("Shown light again: click 0, build 0, bind 0, layout 0, draw 0, total 0 ms", times.line(0L, 0L))
  }
}
