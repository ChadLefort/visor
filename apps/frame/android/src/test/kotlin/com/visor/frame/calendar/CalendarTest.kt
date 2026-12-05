package com.visor.frame.calendar

import com.visor.frame.data.Instants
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

    val todo = payload.items.first { it.kind == CalendarKind.TODO }
    assertEquals("plumber", todo.todo?.id)
    assertEquals(true, todo.todo?.repeats)
    assertEquals(1, todo.todo?.links?.size)

    val snoozed = payload.items.first { it.kind == CalendarKind.SNOOZED }
    assertEquals(true, snoozed.chat?.readable)

    val run = payload.items.first { it.kind == CalendarKind.RUN }
    assertEquals(6, run.cron?.runTimes?.size)

    assertNull(CalendarData.parse("not json"))
    assertNull(CalendarData.parse("""{"start":"bad","end":"2026-12-07","today":"2026-12-04","timeZone":"UTC"}"""))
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
  fun computesRangesLabelsAndTimesMatchingWebCalendar() {
    val dec4 = DayKey(2026, 12, 4)
    val monthRange = CalendarLogic.rangeFor(dec4, CalendarViewMode.MONTH)
    assertEquals(DayKey(2026, 11, 30), monthRange.start)
    assertEquals(42, monthRange.days().size)

    val weekRange = CalendarLogic.rangeFor(dec4, CalendarViewMode.WEEK)
    assertEquals(DayKey(2026, 11, 30), weekRange.start)
    assertEquals(DayKey(2026, 12, 7), weekRange.end)

    val agendaRange = CalendarLogic.rangeFor(dec4, CalendarViewMode.AGENDA)
    assertEquals(dec4, agendaRange.start)
    assertEquals(DayKey(2026, 12, 11), agendaRange.end)

    assertEquals("December 2026", CalendarLogic.periodLabel(dec4, CalendarViewMode.MONTH))
    assertEquals("Nov 30 to Dec 6, 2026", CalendarLogic.periodLabel(dec4, CalendarViewMode.WEEK))
    assertEquals("Dec 7 to 13, 2026", CalendarLogic.periodLabel(DayKey(2026, 12, 9), CalendarViewMode.WEEK))
    assertEquals("Dec 28, 2026 to Jan 3, 2027", CalendarLogic.periodLabel(DayKey(2026, 12, 30), CalendarViewMode.WEEK))
    assertEquals("Friday, December 4", CalendarLogic.longDayLabel(dec4))

    assertTrue(CalendarLogic.showsToday(dec4, DayKey(2026, 12, 20), CalendarViewMode.MONTH))
    assertFalse(CalendarLogic.showsToday(dec4, DayKey(2026, 12, 20), CalendarViewMode.WEEK))

    val formats = Formats(Locale.US, TimeZone.getTimeZone("UTC"), is24 = false)
    val morning = Instants.parse("2026-12-04T09:00:00.000Z")!!
    val afternoon = Instants.parse("2026-12-04T13:30:00.000Z")!!
    val timed = CalendarItem("1", CalendarKind.EVENT, "Meet", "2026-12-04", start = morning, color = 0)
    val half = timed.copy(start = afternoon)
    val allDay = timed.copy(allDay = true)
    val cont = timed.copy(continues = true)

    assertEquals("9a", CalendarLogic.chipTime(timed, formats))
    assertEquals("1:30p", CalendarLogic.chipTime(half, formats))
    assertNull(CalendarLogic.chipTime(allDay, formats))
    assertNull(CalendarLogic.chipTime(cont, formats))
    assertEquals("All day", CalendarLogic.itemTime(allDay, formats))
    assertEquals("Continues", CalendarLogic.itemTime(cont, formats))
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
    val key = "2026-11-30/2026-12-07/default"
    val otherKey = "2026-12-07/2026-12-14/default"
    val failedAt = 200_000L
    val fresh = CalendarCard.CachedRange(payload, fetchedAt = 190_000L)
    val expired = CalendarCard.CachedRange(payload, fetchedAt = failedAt - CalendarCard.CACHE_TTL_MS)
    val reading = CalendarCard.CachedRange(payload.copy(reading = true), fetchedAt = 190_000L)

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
