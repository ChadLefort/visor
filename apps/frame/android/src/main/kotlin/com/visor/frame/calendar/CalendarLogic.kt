package com.visor.frame.calendar

import com.visor.frame.logic.Formats
import java.util.Calendar
import java.util.Locale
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

  fun epochDay(): Long {
    val y = (if (month <= 2) year - 1 else year).toLong()
    val era = floorDiv(y, 400L)
    val yoe = y - era * 400L
    val mp = (month + 9) % 12
    val doy = (153L * mp + 2L) / 5L + day - 1L
    val doe = yoe * 365L + yoe / 4L - yoe / 100L + doy
    return era * 146097L + doe - 719468L
  }

  fun plusDays(delta: Int): DayKey = fromEpochDay(epochDay() + delta.toLong())

  fun plusMonths(delta: Int): DayKey {
    val total = year * 12 + (month - 1) + delta
    val nextYear = floorDiv(total.toLong(), 12L).toInt()
    val nextMonth = floorMod(total.toLong(), 12L).toInt() + 1
    return DayKey(nextYear, nextMonth, day.coerceAtMost(daysInMonth(nextYear, nextMonth)))
  }

  fun weekdayIndex(): Int = floorMod(epochDay() + 3L, 7L).toInt()

  fun startOfWeek(): DayKey = plusDays(-weekdayIndex())

  fun startOfMonth(): DayKey = DayKey(year, month, 1)

  fun isSameMonth(other: DayKey): Boolean = year == other.year && month == other.month

  companion object {
    private val PATTERN = Regex("""^(\d{4})-(\d{2})-(\d{2})$""")

    fun isLeapYear(year: Int): Boolean =
      (year % 4 == 0 && year % 100 != 0) || year % 400 == 0

    fun daysInMonth(year: Int, month: Int): Int = when (month) {
      1, 3, 5, 7, 8, 10, 12 -> 31
      4, 6, 9, 11 -> 30
      2 -> if (isLeapYear(year)) 29 else 28
      else -> 0
    }

    fun parse(text: String?): DayKey? {
      val match = PATTERN.matchEntire(text?.trim() ?: return null) ?: return null
      val year = match.groupValues[1].toInt()
      val month = match.groupValues[2].toInt()
      val day = match.groupValues[3].toInt()
      if (year < 1 || month !in 1..12 || day !in 1..daysInMonth(year, month)) return null
      return DayKey(year, month, day)
    }

    fun fromEpochDay(epochDay: Long): DayKey {
      val z = epochDay + 719468L
      val era = floorDiv(z, 146097L)
      val doe = z - era * 146097L
      val yoe = (doe - doe / 1460L + doe / 36524L - doe / 146096L) / 365L
      val y = yoe + era * 400L
      val doy = doe - (365L * yoe + yoe / 4L - yoe / 100L)
      val mp = (5L * doy + 2L) / 153L
      val d = doy - (153L * mp + 2L) / 5L + 1L
      val m = mp + if (mp < 10L) 3L else -9L
      val year = y + if (m <= 2L) 1L else 0L
      return DayKey(year.toInt(), m.toInt(), d.toInt())
    }

    fun of(ms: Long, formats: Formats): DayKey {
      val (y, m, d) = formats.ymd(ms)
      return DayKey(y, m, d)
    }

    private fun floorDiv(a: Long, b: Long): Long {
      var q = a / b
      if ((a xor b) < 0L && q * b != a) q -= 1L
      return q
    }

    private fun floorMod(a: Long, b: Long): Long = a - floorDiv(a, b) * b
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
    val kinds = CalendarKind.FILTER_KINDS.count { it in hiddenKinds }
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
  val WEEKDAYS_SHORT = listOf("MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN")
  private val WEEKDAYS_LONG = listOf("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
  private val MONTHS_LONG = listOf(
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  )
  private val MONTHS_SHORT = listOf(
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  )

  fun rangeFor(date: DayKey, mode: CalendarViewMode): CalendarRange = when (mode) {
    CalendarViewMode.MONTH -> {
      val start = date.startOfMonth().startOfWeek()
      CalendarRange(start, start.plusDays(42))
    }
    CalendarViewMode.WEEK -> {
      val start = date.startOfWeek()
      CalendarRange(start, start.plusDays(7))
    }
    CalendarViewMode.AGENDA -> CalendarRange(date, date.plusDays(7))
  }

  fun step(date: DayKey, mode: CalendarViewMode, direction: Int): DayKey = when (mode) {
    CalendarViewMode.MONTH -> date.plusMonths(direction)
    CalendarViewMode.WEEK, CalendarViewMode.AGENDA -> date.plusDays(7 * direction)
  }

  fun showsToday(today: DayKey, date: DayKey, mode: CalendarViewMode): Boolean = when (mode) {
    CalendarViewMode.MONTH -> today.isSameMonth(date)
    CalendarViewMode.WEEK, CalendarViewMode.AGENDA -> today in rangeFor(date, mode)
  }

  fun periodLabel(date: DayKey, mode: CalendarViewMode): String {
    if (mode == CalendarViewMode.MONTH) return "${MONTHS_LONG[date.month - 1]} ${date.year}"
    val start = rangeFor(date, mode).start
    val last = start.plusDays(6)
    val startShort = "${MONTHS_SHORT[start.month - 1]} ${start.day}"
    val lastShort = "${MONTHS_SHORT[last.month - 1]} ${last.day}"
    return when {
      start.year != last.year -> "$startShort, ${start.year} to $lastShort, ${last.year}"
      start.month != last.month -> "$startShort to $lastShort, ${last.year}"
      else -> "$startShort to ${last.day}, ${last.year}"
    }
  }

  fun monthYearLabel(date: DayKey): String = "${MONTHS_LONG[date.month - 1]} ${date.year}"

  fun longDayLabel(day: DayKey): String =
    "${WEEKDAYS_LONG[day.weekdayIndex()]}, ${MONTHS_LONG[day.month - 1]} ${day.day}"

  fun chipTime(item: CalendarItem, formats: Formats): String? {
    val start = item.start ?: return null
    if (item.allDay || item.continues) return null
    val cal = Calendar.getInstance(formats.zone).apply { timeInMillis = start }
    val hour = cal.get(Calendar.HOUR_OF_DAY)
    val minute = cal.get(Calendar.MINUTE)
    val display = if (hour % 12 == 0) 12 else hour % 12
    val mins = if (minute == 0) "" else String.format(Locale.ROOT, ":%02d", minute)
    return "$display$mins${if (hour < 12) "a" else "p"}"
  }

  fun itemTime(item: CalendarItem, formats: Formats): String {
    val start = item.start ?: return "All day"
    if (item.allDay) return "All day"
    if (item.continues) return "Continues"
    return formats.clockWithPeriod(start)
  }

  fun iconName(item: CalendarItem): String {
    if (item.isExternal && item.icon != null) return "cal:${item.icon}"
    return when (item.kind) {
      CalendarKind.EVENT -> "calendarDays"
      CalendarKind.HOME -> "house"
      CalendarKind.GOOGLE -> "calendarDays"
      CalendarKind.TODO -> "checkSquare"
      CalendarKind.SNOOZED -> "alarmClock"
      CalendarKind.RUN -> "clock"
    }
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
