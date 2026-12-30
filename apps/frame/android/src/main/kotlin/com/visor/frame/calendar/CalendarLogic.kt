package com.visor.frame.calendar

import com.visor.frame.data.Instants
import com.visor.frame.generated.CalendarKind
import com.visor.frame.generated.CalendarViewMode
import com.visor.frame.logic.Formats
import java.util.Calendar
import java.util.Date
import java.util.GregorianCalendar
import java.util.Locale
import java.util.TimeZone
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

data class DayKey(val year: Int, val month: Int, val day: Int) : Comparable<DayKey> {
  override fun compareTo(other: DayKey): Int {
    if (year != other.year) return year.compareTo(other.year)
    if (month != other.month) return month.compareTo(other.month)
    return day.compareTo(other.day)
  }

  override fun toString(): String =
    String.format(Locale.ROOT, "%04d-%02d-%02d", year, month, day)

  fun epochDay(): Long = Instants.days(year, month, day)

  fun at(formats: Formats): Long = formats.dayAt(year, month, day)

  fun plusDays(delta: Int): DayKey = fromEpochDay(epochDay() + delta.toLong())

  fun plusMonths(delta: Int): DayKey {
    val total = year * 12 + (month - 1) + delta
    val nextYear = total.floorDiv(12)
    val nextMonth = total.mod(12) + 1
    return DayKey(nextYear, nextMonth, day.coerceAtMost(daysInMonth(nextYear, nextMonth)))
  }

  fun weekdayIndex(): Int = (epochDay() + 3L).mod(7L).toInt()

  fun startOfWeek(): DayKey = plusDays(-weekdayIndex())

  fun startOfMonth(): DayKey = DayKey(year, month, 1)

  fun isSameMonth(other: DayKey): Boolean = year == other.year && month == other.month

  companion object {
    private val PATTERN = Regex("""^(\d{4})-(\d{2})-(\d{2})$""")

    // oxlint-disable-next-line visor/comments -- GregorianCalendar's default switch from the Julian calendar
    // Proleptic like `Instants.days`, rather than Julian before 1582 as GregorianCalendar is by default.
    private fun utc(ms: Long = 0L): Calendar =
      GregorianCalendar(TimeZone.getTimeZone("UTC"), Locale.ROOT).apply {
        gregorianChange = Date(Long.MIN_VALUE)
        timeInMillis = ms
      }

    fun daysInMonth(year: Int, month: Int): Int = utc().run {
      clear()
      set(year, month - 1, 1)
      getActualMaximum(Calendar.DAY_OF_MONTH)
    }

    fun parse(text: String?): DayKey? {
      val match = PATTERN.matchEntire(text?.trim() ?: return null) ?: return null
      val year = match.groupValues[1].toInt()
      val month = match.groupValues[2].toInt()
      val day = match.groupValues[3].toInt()
      if (year < 1 || month !in 1..12 || day !in 1..daysInMonth(year, month)) return null
      return DayKey(year, month, day)
    }

    fun fromEpochDay(epochDay: Long): DayKey = utc(epochDay * Instants.DAY).run {
      DayKey(get(Calendar.YEAR), get(Calendar.MONTH) + 1, get(Calendar.DAY_OF_MONTH))
    }

    fun of(ms: Long, formats: Formats): DayKey {
      val (y, m, d) = formats.ymd(ms)
      return DayKey(y, m, d)
    }
  }
}

data class CalendarRange(val start: DayKey, val end: DayKey) {
  fun days(): List<DayKey> {
    val count = (end.epochDay() - start.epochDay()).toInt().coerceAtLeast(0)
    return List(count) { start.plusDays(it) }
  }

  operator fun contains(day: DayKey): Boolean = day >= start && day < end
}

data class CalendarFilter(
  val hiddenKinds: Set<CalendarKind> = emptySet(),
  val hiddenCalendars: Set<String> = emptySet(),
  val hiddenCrons: Set<String> = emptySet(),
) {
  fun matches(item: CalendarItem): Boolean = when (item.kind) {
    CalendarKind.EVENT -> CalendarKind.EVENT !in hiddenKinds
    CalendarKind.HOME -> !isCalendarHidden("home-assistant", item.calendarKey)
    CalendarKind.GOOGLE -> !isCalendarHidden("google", item.calendarKey)
    CalendarKind.TODO -> CalendarKind.TODO !in hiddenKinds
    CalendarKind.SNOOZED -> CalendarKind.SNOOZED !in hiddenKinds
    CalendarKind.RUN -> CalendarKind.RUN !in hiddenKinds && (item.cron?.id == null || item.cron.id !in hiddenCrons)
  }

  fun isCalendarHidden(source: String, key: String?): Boolean =
    source in hiddenCalendars || (key != null && key in hiddenCalendars)

  fun shownKeys(source: String, calendars: List<CalendarSourceInfo>): List<String> {
    val keys = calendars.filter { it.source == source }.map { it.key }
    if (source in hiddenCalendars) return emptyList()
    return keys.filter { it !in hiddenCalendars }
  }

  fun withKind(kind: CalendarKind, shown: Boolean): CalendarFilter =
    copy(hiddenKinds = if (shown) hiddenKinds - kind else hiddenKinds + kind)

  fun withCalendar(source: String, allSourceKeys: List<String>, key: String, shown: Boolean): CalendarFilter {
    val current = if (source in hiddenCalendars) emptySet() else allSourceKeys.filter { it !in hiddenCalendars }.toSet()
    val nextShown = if (shown) current + key else current - key
    return withSourceKeys(source, allSourceKeys, nextShown)
  }

  fun withSource(source: String, allSourceKeys: List<String>, shown: Boolean): CalendarFilter =
    withSourceKeys(source, allSourceKeys, if (shown) allSourceKeys.toSet() else emptySet())

  private fun withSourceKeys(source: String, allSourceKeys: List<String>, nextShown: Set<String>): CalendarFilter {
    val next = hiddenCalendars - source - allSourceKeys.toSet()
    val added = allSourceKeys.filter { it !in nextShown }
    return copy(hiddenCalendars = next + added)
  }

  fun withCron(id: String, shown: Boolean): CalendarFilter =
    copy(hiddenCrons = if (shown) hiddenCrons - id else hiddenCrons + id)

  fun hiddenCount(calendars: List<CalendarSourceInfo>, schedules: List<CalendarSchedule>): Int {
    val kinds = KINDS.count { it in hiddenKinds }
    val external = calendars.filter { it.source != "pi" }.count { isCalendarHidden(it.source, it.key) }
    val crons = if (CalendarKind.RUN in hiddenKinds) 0 else schedules.count { it.id in hiddenCrons }
    return kinds + external + crons
  }

  fun serialize(): String = JSONObject()
    .put("kinds", JSONArray(hiddenKinds.map { it.wire }))
    .put("calendars", JSONArray(hiddenCalendars.toList()))
    .put("crons", JSONArray(hiddenCrons.toList()))
    .toString()

  companion object {
    val EMPTY = CalendarFilter()

    val KINDS = listOf(CalendarKind.EVENT, CalendarKind.TODO, CalendarKind.SNOOZED, CalendarKind.RUN)

    fun deserialize(raw: String?): CalendarFilter {
      if (raw.isNullOrBlank()) return EMPTY
      return try {
        val obj = JSONObject(raw)
        CalendarFilter(
          hiddenKinds = strings(obj.optJSONArray("kinds")).mapNotNull(CalendarKind::of).toSet(),
          hiddenCalendars = strings(obj.optJSONArray("calendars")).toSet(),
          hiddenCrons = strings(obj.optJSONArray("crons")).toSet(),
        )
      } catch (e: JSONException) {
        EMPTY
      }
    }

    private fun strings(array: JSONArray?): List<String> =
      if (array == null) emptyList() else (0 until array.length()).mapNotNull { array.opt(it) as? String }
  }
}

object CalendarLogic {
  fun step(date: DayKey, mode: CalendarViewMode, direction: Int): DayKey = when (mode) {
    CalendarViewMode.MONTH -> date.plusMonths(direction)
    CalendarViewMode.WEEK, CalendarViewMode.AGENDA -> date.plusDays(7 * direction)
  }

  fun monthYearLabel(date: DayKey, formats: Formats): String = formats.monthYear(date.at(formats))

  fun longDayLabel(day: DayKey, formats: Formats): String = formats.date(day.at(formats))

  fun weekdayHead(day: DayKey, formats: Formats): String = formats.shortWeekday(day.at(formats)).uppercase()

  fun weekdayHeads(formats: Formats): List<String> {
    val monday = DayKey(2024, 1, 1).startOfWeek()
    return List(7) { weekdayHead(monday.plusDays(it), formats) }
  }

  fun itemTime(item: CalendarItem, formats: Formats): String {
    val start = item.start ?: return "All day"
    if (item.allDay) return "All day"
    if (item.continues) return "Continues"
    return formats.clockWithPeriod(start)
  }

  fun iconName(item: CalendarItem): String =
    if (item.isExternal && item.icon != null) "cal:${item.icon}" else iconName(item.kind)

  fun iconName(kind: CalendarKind): String = when (kind) {
    CalendarKind.EVENT, CalendarKind.GOOGLE -> "calendarDays"
    CalendarKind.HOME -> "house"
    CalendarKind.TODO -> "checkSquare"
    CalendarKind.SNOOZED -> "alarmClock"
    CalendarKind.RUN -> "clock"
  }

  fun sourceLabel(item: CalendarItem): String =
    if (item.isExternal && !item.calendar.isNullOrBlank()) item.calendar else item.kind.label

  fun applyTodoOverrides(items: List<CalendarItem>, overrides: Map<String, Boolean>): List<CalendarItem> {
    if (overrides.isEmpty()) return items
    return items.map { item ->
      val todo = item.todo ?: return@map item
      val done = overrides[todo.id] ?: return@map item
      if (todo.done == done) item else item.copy(todo = todo.copy(done = done))
    }
  }

  fun groupByDay(items: List<CalendarItem>, filter: CalendarFilter): Map<String, List<CalendarItem>> {
    val out = LinkedHashMap<String, MutableList<CalendarItem>>()
    for (item in items) {
      if (filter.matches(item)) out.getOrPut(item.day) { mutableListOf() }.add(item)
    }
    return out
  }
}
