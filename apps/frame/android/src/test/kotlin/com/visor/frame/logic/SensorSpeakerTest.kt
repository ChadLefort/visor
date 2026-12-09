package com.visor.frame.logic

import com.visor.frame.data.Instants
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SensorSpeakerTest {
  private val zone = TimeZone.getTimeZone("America/New_York")
  private val formats = Formats(Locale.US, zone, is24 = false)

  private fun at(hour: Int, minute: Int = 0, day: Int = 12): Long = Calendar.getInstance(zone).apply {
    clear()
    set(2026, Calendar.NOVEMBER, day, hour, minute)
  }.timeInMillis

  private val now = at(19, 42)
  private val day = listOf(at(20, day = 11) to 68.5, at(0, 20) to 69.0, at(6) to 70.4, at(10, 40) to 73.2, at(19, 30) to 70.3)

  @Test
  fun aDaysLowAndHighAreTodaysWithTheirTimesAndTheAverageTheDays() {
    val stats = SensorView.stats(day, SensorRange.DAY, now, formats)
    assertEquals(listOf("Low today", "High today", "Average"), stats?.map { it.label })
    assertEquals(listOf(69.0, 73.2, 70.3), stats?.map { it.value })
    assertEquals(listOf("at 12:20 AM", "at 10:40 AM", "24 hours"), stats?.map { it.note })
    val week = SensorView.stats(day, SensorRange.WEEK, now, formats)
    assertEquals(listOf("Low", "High", "Average"), week?.map { it.label })
    assertEquals(listOf("Nov 11", "Nov 12", "7 days"), week?.map { it.note })
    assertNull(SensorView.stats(emptyList(), SensorRange.DAY, now, formats))
  }

  @Test
  fun theGraphSpansRoundNumbersBackFromNow() {
    val domain = SensorView.domain(day, SensorRange.DAY, now)
    assertEquals(listOf(68.0, 70.0, 72.0, 74.0), domain.ticks)
    assertEquals(24 * Instants.HOUR, domain.end - domain.start)
    assertEquals(1f to 0f, SensorView.at(domain.end to 74.0, domain))
    assertEquals(listOf(49.0, 50.0, 51.0), SensorView.domain(listOf(0L to 50.0, 1L to 50.0), SensorRange.DAY, now).ticks)
  }

  @Test
  fun marksRunEveryFourHoursOrEachDayAndEndAtNow() {
    val marks = SensorView.marks(SensorView.domain(day, SensorRange.DAY, now), SensorRange.DAY, formats)
    assertEquals(7, marks.size)
    assertEquals(1f to "Now", marks.last())
    assert(marks.any { it.second == "12 AM" })
    assertEquals(8, SensorView.marks(SensorView.domain(day, SensorRange.WEEK, now), SensorRange.WEEK, formats).size)
  }

  @Test
  fun repeatGoesOffAllOneAndRoundAgain() {
    assertEquals("all", Speakers.nextRepeat(null))
    assertEquals("off", Speakers.nextRepeat("one"))
  }
}
