package com.visor.frame.calendar

import com.visor.frame.data.BadSection
import com.visor.frame.data.Instants
import com.visor.frame.data.JsonFields
import com.visor.frame.data.TodoLink
import com.visor.frame.generated.FrameCalendarIcons
import com.visor.frame.theme.Tokens

enum class CalendarKind(val wire: String, val label: String) {
  EVENT("event", "Event"),
  HOME("home", "Home Assistant"),
  GOOGLE("google", "Google"),
  TODO("todo", "Due todo"),
  SNOOZED("snoozed", "Wakes"),
  RUN("run", "Agent run"),
  ;

  companion object {
    val FILTER_KINDS = listOf(EVENT, TODO, SNOOZED, RUN)

    fun of(wire: String): CalendarKind? = entries.firstOrNull { it.wire == wire }
  }
}

enum class CalendarViewMode(val wire: String) {
  MONTH("month"),
  WEEK("week"),
  AGENDA("agenda"),
  ;

  companion object {
    fun of(wire: String?): CalendarViewMode = entries.firstOrNull { it.wire == wire } ?: MONTH
  }
}

data class CalendarSourceInfo(
  val key: String,
  val source: String,
  val name: String,
  val color: Int,
  val icon: String,
)

data class CalendarSchedule(
  val id: String,
  val name: String,
  val schedule: String,
  val enabled: Boolean,
)

data class CalendarTodo(
  val id: String,
  val due: String?,
  val overdue: Boolean,
  val done: Boolean,
  val repeats: Boolean = false,
  val notes: String? = null,
  val links: List<TodoLink> = emptyList(),
)

data class CalendarChat(
  val key: String,
  val ref: String? = null,
  val readable: Boolean = false,
)

data class CalendarCron(
  val id: String,
  val schedule: String,
  val timeZone: String,
  val nextRun: Long? = null,
  val runsLabel: String? = null,
  val runTimes: List<Long> = emptyList(),
)

data class CalendarItem(
  val id: String,
  val kind: CalendarKind,
  val title: String,
  val day: String,
  val start: Long? = null,
  val end: Long? = null,
  val allDay: Boolean = false,
  val continues: Boolean = false,
  val chipTime: String? = null,
  val color: Int,
  val icon: String? = null,
  val calendarKey: String? = null,
  val calendar: String? = null,
  val location: String? = null,
  val notes: String? = null,
  val reminder: String? = null,
  val reminderLabel: String? = null,
  val reminderOff: Boolean = false,
  val todo: CalendarTodo? = null,
  val chat: CalendarChat? = null,
  val cron: CalendarCron? = null,
) {
  val isEvent: Boolean get() = kind == CalendarKind.EVENT || kind == CalendarKind.HOME || kind == CalendarKind.GOOGLE
  val isExternal: Boolean get() = kind == CalendarKind.HOME || kind == CalendarKind.GOOGLE
}

data class CalendarPayload(
  val range: CalendarRange,
  val anchors: CalendarRange,
  val label: String,
  val showsToday: Boolean,
  val timeZone: String,
  val today: String,
  val kindColors: Map<CalendarKind, Int>,
  val calendars: List<CalendarSourceInfo>,
  val schedules: List<CalendarSchedule>,
  val items: List<CalendarItem>,
  val errors: List<String>,
  val reading: Boolean = false,
)

object CalendarData {
  private val FALLBACK_COLOR = Tokens.DEFAULT["blue"]

  private fun parseColor(raw: String?, fallback: Int = FALLBACK_COLOR): Int =
    raw?.let(Tokens::parse) ?: fallback

  private fun parseIcon(raw: String?): String? =
    raw?.takeIf { "cal:$it" in FrameCalendarIcons.SHAPES }

  fun parse(data: String): CalendarPayload? = try {
    val j = JsonFields.parse(data)
    val anchors = j.objOrNull("anchors") ?: throw BadSection("missing calendar anchors")
    val today = j.string("today")
    if (DayKey.parse(today) == null) throw BadSection("invalid calendar today")
    val rawColors = j.objOrNull("kindColors")
    val kindColors = CalendarKind.entries.associateWith { kind ->
      parseColor(rawColors?.stringOrNull(kind.wire), defaultKindColor(kind))
    }
    CalendarPayload(
      range = parseRange(j),
      anchors = parseRange(anchors),
      label = j.string("label"),
      showsToday = j.booleanOrNull("showsToday") == true,
      timeZone = j.string("timeZone"),
      today = today,
      kindColors = kindColors,
      calendars = j.listOrEmpty("calendars", ::parseSource),
      schedules = j.listOrEmpty("schedules", ::parseSchedule),
      items = j.listOrEmpty("items") { parseItem(it, kindColors) },
      errors = j.stringsOrNull("errors") ?: emptyList(),
      reading = j.booleanOrNull("reading") == true,
    )
  } catch (e: BadSection) {
    null
  }

  private fun parseRange(j: JsonFields): CalendarRange {
    val start = DayKey.parse(j.string("start"))
    val end = DayKey.parse(j.string("end"))
    if (start == null || end == null) throw BadSection("invalid calendar range dates")
    return CalendarRange(start, end)
  }

  private fun defaultKindColor(kind: CalendarKind): Int = when (kind) {
    CalendarKind.EVENT -> Tokens.DEFAULT["blue"]
    CalendarKind.HOME -> Tokens.DEFAULT["orange"]
    CalendarKind.GOOGLE -> Tokens.DEFAULT["purple"]
    CalendarKind.TODO -> Tokens.DEFAULT["yellow"]
    CalendarKind.SNOOZED -> Tokens.DEFAULT["purple"]
    CalendarKind.RUN -> Tokens.DEFAULT["teal"]
  }

  private fun parseSource(j: JsonFields): CalendarSourceInfo? {
    val key = j.stringOrNull("key")?.takeIf { it.isNotBlank() } ?: return null
    val source = j.stringOrNull("source") ?: return null
    val name = j.stringOrNull("name") ?: return null
    return CalendarSourceInfo(
      key = key,
      source = source,
      name = name,
      color = parseColor(j.stringOrNull("color")),
      icon = parseIcon(j.stringOrNull("icon")) ?: "calendar",
    )
  }

  private fun parseSchedule(j: JsonFields): CalendarSchedule? {
    val id = j.stringOrNull("id")?.takeIf { it.isNotBlank() } ?: return null
    val name = j.stringOrNull("name") ?: return null
    return CalendarSchedule(
      id = id,
      name = name,
      schedule = j.stringOrNull("schedule") ?: "",
      enabled = j.booleanOrNull("enabled") != false,
    )
  }

  private fun parseItem(j: JsonFields, kindColors: Map<CalendarKind, Int>): CalendarItem? {
    val id = j.stringOrNull("id")?.takeIf { it.isNotBlank() } ?: return null
    val kind = j.stringOrNull("kind")?.let(CalendarKind::of) ?: return null
    val title = j.stringOrNull("title") ?: return null
    val day = j.stringOrNull("day")?.takeIf { DayKey.parse(it) != null } ?: return null
    return CalendarItem(
      id = id,
      kind = kind,
      title = title,
      day = day,
      start = Instants.parse(j.stringOrNull("start")),
      end = Instants.parse(j.stringOrNull("end")),
      allDay = j.booleanOrNull("allDay") == true,
      continues = j.booleanOrNull("continues") == true,
      chipTime = j.stringOrNull("chipTime"),
      color = parseColor(j.stringOrNull("color"), kindColors[kind] ?: FALLBACK_COLOR),
      icon = parseIcon(j.stringOrNull("icon")),
      calendarKey = j.stringOrNull("calendarKey"),
      calendar = j.stringOrNull("calendar"),
      location = j.stringOrNull("location"),
      notes = j.stringOrNull("notes"),
      reminder = j.stringOrNull("reminder"),
      reminderLabel = j.stringOrNull("reminderLabel"),
      reminderOff = j.booleanOrNull("reminderOff") == true,
      todo = j.objOrNull("todo")?.let(::parseTodo),
      chat = j.objOrNull("chat")?.let(::parseChat),
      cron = j.objOrNull("cron")?.let(::parseCron),
    )
  }

  private fun parseTodo(j: JsonFields): CalendarTodo? {
    val id = j.stringOrNull("id")?.takeIf { it.isNotBlank() } ?: return null
    return CalendarTodo(
      id = id,
      due = j.stringOrNull("due"),
      overdue = j.booleanOrNull("overdue") == true,
      done = j.booleanOrNull("done") == true,
      repeats = j.booleanOrNull("repeats") == true,
      notes = j.stringOrNull("notes"),
      links = j.listOrEmpty("links") { link ->
        val kind = link.stringOrNull("kind") ?: return@listOrEmpty null
        val label = link.stringOrNull("label") ?: return@listOrEmpty null
        TodoLink(kind, label, link.stringOrNull("chat"))
      },
    )
  }

  private fun parseChat(j: JsonFields): CalendarChat? {
    val key = j.stringOrNull("key")?.takeIf { it.isNotBlank() } ?: return null
    return CalendarChat(
      key = key,
      ref = j.stringOrNull("ref"),
      readable = j.booleanOrNull("readable") == true,
    )
  }

  private fun parseCron(j: JsonFields): CalendarCron? {
    val id = j.stringOrNull("id")?.takeIf { it.isNotBlank() } ?: return null
    return CalendarCron(
      id = id,
      schedule = j.stringOrNull("schedule") ?: "Scheduled",
      timeZone = j.stringOrNull("timeZone") ?: "UTC",
      nextRun = Instants.parse(j.stringOrNull("nextRun")),
      runsLabel = j.stringOrNull("runsLabel"),
      runTimes = (j.stringsOrNull("runTimes") ?: emptyList()).mapNotNull { Instants.parse(it) },
    )
  }
}
