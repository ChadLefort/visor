package com.visor.frame.calendar

import com.visor.frame.generated.CalendarKind
import com.visor.frame.generated.CalendarViewMode
import com.visor.frame.logic.Formats
import java.util.Locale
import java.util.TimeZone
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CalendarTest {
  private fun fixture(): String =
    javaClass.getResourceAsStream("/sections/calendar.json")?.bufferedReader()?.use { it.readText() }
      ?: error("Missing /sections/calendar.json fixture")

  @Test
  fun parsesGeneratedCalendarFixtureAndRejectsInvalidPayloads() {
    val payload = CalendarData.parse(fixture())
    assertNotNull(payload)
    payload!!
    assertEquals("UTC", payload.timeZone)
    assertEquals("This month", payload.label)
    assertTrue(payload.showsToday)
    assertEquals(CalendarRange(DayKey(2026, 11, 9), DayKey(2026, 12, 21)), payload.range)
    assertTrue(DayKey(2026, 11, 12) in payload.anchors)
    assertFalse(DayKey(2026, 11, 13) in payload.anchors)
    assertEquals(3, payload.calendars.size)
    assertEquals(1, payload.schedules.size)
    assertEquals(5, payload.items.size)
    assertTrue(payload.errors.isEmpty())

    val trash = payload.items.first { it.kind == CalendarKind.HOME }
    assertTrue(trash.allDay)
    assertEquals("trash", trash.icon)
    assertEquals("Off", trash.reminder)
    assertTrue(trash.reminderOff)

    val dentist = payload.items.first { it.kind == CalendarKind.GOOGLE }
    assertEquals("Family", dentist.calendar)
    assertEquals("Maple Dental, 12 Main St", dentist.location)
    assertEquals("30m", dentist.reminder)
    assertEquals("7p", dentist.chipTime)
    assertNull(trash.chipTime)

    val todo = payload.items.first { it.kind == CalendarKind.TODO }
    assertEquals("plumber", todo.todo?.id)
    assertEquals(true, todo.todo?.repeats)
    assertEquals(1, todo.todo?.links?.size)

    val snoozed = payload.items.first { it.kind == CalendarKind.SNOOZED }
    assertEquals(true, snoozed.chat?.readable)

    val run = payload.items.first { it.kind == CalendarKind.RUN }
    assertEquals(6, run.cron?.runTimes?.size)

    assertNull(CalendarData.parse("not json"))
    assertNull(CalendarData.parse(fixture().replace("\"start\": \"2026-11-09\"", "\"start\": \"bad\"")))
    assertNull(CalendarData.parse(fixture().replace("\"anchors\"", "\"elsewhere\"")))
  }

  @Test
  fun dayKeyComputesWeekdaysLeapYearsAndMonthClamping() {
    val epoch = DayKey(1970, 1, 1)
    assertEquals(0L, epoch.epochDay())
    assertEquals(3, epoch.weekdayIndex())
    assertEquals(epoch, DayKey.fromEpochDay(0L))

    val fri = DayKey(2026, 12, 4)
    assertEquals(4, fri.weekdayIndex())
    assertEquals(DayKey(2026, 11, 30), fri.startOfWeek())
    assertEquals(DayKey(2026, 12, 1), fri.startOfMonth())

    assertEquals(DayKey(2026, 2, 28), DayKey(2026, 1, 31).plusMonths(1))
    assertEquals(DayKey(2024, 2, 29), DayKey(2024, 1, 31).plusMonths(1))
    assertEquals(DayKey(2025, 12, 31), DayKey(2026, 1, 31).plusMonths(-1))

    assertNull(DayKey.parse("2026-02-29"))
    assertNotNull(DayKey.parse("2024-02-29"))
    assertNull(DayKey.parse("2026-13-01"))
  }

  @Test
  fun labelsDaysAndItemTimes() {
    val formats = Formats(Locale.US, TimeZone.getTimeZone("UTC"), is24 = false)
    assertEquals("Friday, December 4", CalendarLogic.longDayLabel(DayKey(2026, 12, 4), formats))
    assertEquals("December 2026", CalendarLogic.monthYearLabel(DayKey(2026, 12, 4), formats))
    assertEquals(listOf("MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"), CalendarLogic.weekdayHeads(formats))
    val timed = CalendarItem("1", CalendarKind.EVENT, "Meet", "2026-12-04", start = 0L, color = 0)

    assertEquals("All day", CalendarLogic.itemTime(timed.copy(allDay = true), formats))
    assertEquals("Continues", CalendarLogic.itemTime(timed.copy(continues = true), formats))
  }

  @Test
  fun filtersKindsSourcesCalendarsAndSchedulesAndRoundTripsJson() {
    val payload = CalendarData.parse(fixture())!!
    val haKeys = payload.calendars.filter { it.source == "home-assistant" }.map { it.key }

    var filter = CalendarFilter.EMPTY
      .withKind(CalendarKind.TODO, shown = false)
      .withSource("home-assistant", haKeys, shown = false)
      .withCron("cron-sync", shown = false)

    assertEquals(3, filter.hiddenCount(payload.calendars, payload.schedules))
    val kept = payload.items.filter(filter::matches)
    assertEquals(listOf(CalendarKind.GOOGLE, CalendarKind.SNOOZED), kept.map { it.kind })

    val runsHidden = filter.withKind(CalendarKind.RUN, shown = false)
    assertEquals(3, runsHidden.hiddenCount(payload.calendars, payload.schedules))

    val roundTripped = CalendarFilter.deserialize(filter.serialize())
    assertEquals(filter, roundTripped)
    assertEquals(CalendarFilter.EMPTY, CalendarFilter.deserialize("{bad"))

    val toggled = CalendarLogic.applyTodoOverrides(payload.items, mapOf("plumber" to true))
    assertEquals(true, toggled.first { it.kind == CalendarKind.TODO }.todo?.done)
  }

  @Test
  fun skipsStaleRefetchAfterFailureUntilRetryOrBackoff() {
    val payload = CalendarData.parse(fixture())!!
    val key = "week/2026-12-02/default"
    val otherKey = "week/2026-12-09/default"
    val failedAt = 200_000L
    val fresh = CalendarCard.CachedRange(payload, 190_000L, CalendarViewMode.WEEK, "default")
    val expired = fresh.copy(fetchedAt = failedAt - CalendarCard.CACHE_TTL_MS)
    val reading = fresh.copy(payload = payload.copy(reading = true))

    assertTrue(CalendarCard.shouldFetch(key, null, null, null, 0L, failedAt, force = false))
    assertFalse(CalendarCard.shouldFetch(key, fresh, null, null, 0L, failedAt, force = false))
    assertTrue(CalendarCard.shouldFetch(key, expired, null, null, 0L, failedAt, force = false))
    assertTrue(CalendarCard.shouldFetch(key, reading, null, null, 0L, failedAt, force = false))

    val duringBackoff = failedAt + CalendarCard.FAILURE_BACKOFF_MS - 1L
    assertFalse(CalendarCard.shouldFetch(key, null, null, key, failedAt, duringBackoff, force = false))
    assertFalse(CalendarCard.shouldFetch(key, expired, null, key, failedAt, duringBackoff, force = false))
    assertFalse(CalendarCard.shouldFetch(key, reading, null, key, failedAt, duringBackoff, force = false))

    assertTrue(CalendarCard.shouldFetch(key, null, null, key, failedAt, duringBackoff, force = true))
    assertTrue(CalendarCard.shouldFetch(otherKey, null, null, key, failedAt, duringBackoff, force = false))
    assertFalse(CalendarCard.shouldFetch(key, null, key, null, 0L, duringBackoff, force = true))

    val afterBackoff = failedAt + CalendarCard.FAILURE_BACKOFF_MS
    assertTrue(CalendarCard.shouldFetch(key, null, null, key, failedAt, afterBackoff, force = false))
    assertTrue(CalendarCard.shouldFetch(key, expired, null, key, failedAt, afterBackoff, force = false))
  }
}
