package com.visor.frame.data

import com.visor.frame.generated.FrameGlyphs
import com.visor.frame.generated.FrameIcons
import com.visor.frame.generated.FrameWire
import com.visor.frame.theme.Tokens

/*
 * The stream's sections, as packages/shared/src/frame.ts defines them, read from each event's JSON.
 * Instants become epoch milliseconds. Unknown fields are ignored; a list item the frame can't use
 * (an instant it can't read, an entity kind newer than this app) is left out rather than losing the
 * whole section, and a section missing a required field is dropped so the last good one stays.
 */

data class Weather(
  val temperature: Double,
  val unit: String,
  /** Home Assistant's condition, like `partlycloudy`. */
  val condition: String,
  val high: Double?,
  val low: Double?,
)

/** An event; its calendar, place and notes are for its details screen. */
data class Event(
  val id: String,
  val title: String,
  val start: Long,
  val end: Long?,
  val allDay: Boolean,
  val calendar: String? = null,
  val location: String? = null,
  val notes: String? = null,
)

/** A to-do; its notes and whether it repeats are for its details screen. */
data class Todo(
  val id: String,
  val title: String,
  val due: String?,
  val overdue: Boolean,
  val done: Boolean,
  val notes: String? = null,
  val repeats: Boolean = false,
  val links: List<TodoLink> = emptyList(),
)

/** One of a to-do's links: a web page by its site, or a chat or ticket by its title, with the chat's key when the frame can show it. */
data class TodoLink(val kind: String, val label: String, val chat: String?)

data class NeedAction(val id: String, val label: String, val primary: Boolean)

data class Need(
  val id: String,
  val kind: String,
  val title: String,
  val ref: String?,
  val detail: String?,
  val at: Long?,
  val actions: List<NeedAction>,
  /** The chat a tap opens, as Working's; none for what the frame can't show. */
  val chat: String? = null,
  /** The linked instance it waits on, whose badge its row shows. */
  val instance: LinkedInstance? = null,
)

data class Work(
  val id: String,
  val title: String,
  val ref: String?,
  val stage: String?,
  val detail: String?,
  val running: Boolean,
  val next: Long?,
  /** A chat outside every project's key, when the frame may open its conversation. */
  val chat: String? = null,
  /** The linked instance it runs on, whose badge its row shows. */
  val instance: LinkedInstance? = null,
)

/** A chat's latest messages, read-only: what the owner said, Visor's answers and linked instances' reports. */
/** A chat read only; [on] names the linked instance it's on, whose chats voice can't answer, and [instance] is its badge. */
data class Chat(val title: String, val running: Boolean, val messages: List<ChatMessage>, val on: String? = null, val instance: LinkedInstance? = null)

/** A message; [instance] is the linked instance whose report it is, drawn under its own badge. */
data class ChatMessage(val id: String, val fromOwner: Boolean, val text: String, val instance: LinkedInstance? = null)

/** A linked instance's badge: its [color] with [ink] on it, and its [icon] when the frame has it, else its name's first letter. */
data class LinkedInstance(val name: String, val color: Int, val ink: Int, val icon: String?)

data class Today(
  val weather: Weather?,
  val events: List<Event>,
  val tomorrow: Event?,
  val todos: List<Todo>,
  val needs: List<Need>,
  val needsCount: Int,
  val working: List<Work>,
)

enum class EntityKind(val wire: String) {
  LIGHT("light"),
  SWITCH("switch"),
  FAN("fan"),
  CLIMATE("climate"),
  LOCK("lock"),
  COVER("cover"),
  MEDIA("media"),
  SCENE("scene"),
  SENSOR("sensor"),
  BINARY_SENSOR("binary_sensor"),
  VACUUM("vacuum"),
  ALARM("alarm"),
  PERSON("person"),
  ;

  companion object {
    fun of(wire: String) = entries.firstOrNull { it.wire == wire }
  }
}

data class Entity(
  val id: String,
  val kind: EntityKind,
  val name: String,
  val area: String?,
  val state: String,
  val sensitive: Boolean,
  val brightness: Double? = null,
  val colorTemp: Double? = null,
  val minColorTemp: Double? = null,
  val maxColorTemp: Double? = null,
  val rgb: List<Double>? = null,
  val current: Double? = null,
  val target: Double? = null,
  val unit: String? = null,
  val humidity: Double? = null,
  val hvacAction: String? = null,
  val hvacModes: List<String>? = null,
  val fanMode: String? = null,
  val fanModes: List<String>? = null,
  val preset: String? = null,
  val presets: List<String>? = null,
  val mediaTitle: String? = null,
  val mediaArtist: String? = null,
  /** A speaker's album, its track's length and where it was, in seconds, and when it was there (epoch ms). */
  val mediaAlbum: String? = null,
  val mediaDuration: Double? = null,
  val mediaPosition: Double? = null,
  val mediaPositionAt: Long? = null,
  /** What it plays from, like "Spotify". */
  val mediaSource: String? = null,
  /** Its artwork's version, for `/home/media-art/:id/:version`. */
  val mediaArt: String? = null,
  /** Its volume as a percent, and whether it's muted. */
  val volume: Double? = null,
  val muted: Boolean? = null,
  val shuffle: Boolean? = null,
  /** `off`, `all` or `one`. */
  val repeat: String? = null,
  /** The speakers playing with it, from Home Assistant's group. */
  val groupMembers: List<String> = emptyList(),
  /** What its view may change: `seek`, `volume`, `shuffle`, `repeat` and `group`. */
  val mediaControls: List<String> = emptyList(),
  val deviceClass: String? = null,
  /** A cover's position and tilt, 0 closed to 100 open, only when it reports and can set them. */
  val position: Double? = null,
  val tilt: Double? = null,
  /** A fan's speed in percent and how many speeds it has, when it sets its speed. */
  val percentage: Double? = null,
  val speeds: Int? = null,
  /** A fan's swing and direction (`forward` or `reverse`), only when it reports them. */
  val oscillating: Boolean? = null,
  val direction: String? = null,
  /** A lock's door, from a door sensor on its device: whether it's open. */
  val doorOpen: Boolean? = null,
  /** Whether a light dims, from Home Assistant's color modes; unsent by an older Visor. */
  val dimmable: Boolean? = null,
  /** Whether a cover can stop where it is; unsent by an older Visor, which reads as no. */
  val canStop: Boolean? = null,
  /** A shorter name Visor offers for a card's header, like "Temperature" for "Office Multisensor Temperature". */
  val shortName: String? = null,
  /** A vacuum's or a lock's battery percent. */
  val battery: Double? = null,
  /** A vacuum's suction and the levels it offers. */
  val fanSpeed: String? = null,
  val fanSpeeds: List<String>? = null,
  /** The areas a vacuum cleans by name, once Home Assistant maps its rooms. */
  val rooms: List<Room> = emptyList(),
  /** Its device's everyday buttons, like a vacuum's saved routines. */
  val routines: List<Routine> = emptyList(),
  /** Its device's selects with a real choice, like a vacuum's mop mode. */
  val choices: List<Choice> = emptyList(),
  /** A vacuum's map version, when Home Assistant draws one; a new one means a new map. */
  val mapVersion: String? = null,
  /** When its state last changed, for "On for 12 m" on its sheet; unsent by an older Visor. */
  val since: Long? = null,
  /** A switch's draw now, from its device's power sensor. */
  val power: Power? = null,
  /** A scene's entities as they are now. */
  val members: List<SceneMember> = emptyList(),
  /** An alarm's ways to arm: home, away, night, vacation. */
  val armModes: List<String> = emptyList(),
  /** An alarm's code: "number", which the keypad types, or "text", which it can't. */
  val code: String? = null,
  /** Whether an alarm wants its code to arm as well as to disarm. */
  val codeToArm: Boolean = false,
)

/** A reading and its unit, like a switch's 1200 W. */
data class Power(val value: Double, val unit: String)

/** One of a scene's entities, by name, and its state now. */
data class SceneMember(val name: String, val state: String)

/** An area a vacuum cleans by name. */
data class Room(val id: String, val name: String)

/** A button on an entity's device, like a vacuum's saved routine; its icon from the shared set, if any. */
data class Routine(val id: String, val name: String, val icon: String?)

/** A select on an entity's device, like a vacuum's mop mode, and the options it offers. */
data class Choice(val id: String, val name: String, val option: String, val options: List<String>)

/** A Home Assistant area, with the icon Visor resolved for it: a name from the shared list, or none. */
/**
 * A camera a card names: Home Assistant's name, its area when it has one, and in epoch ms when its
 * doorbell last rang, when it last saw motion, and until when its doorbell stays quiet.
 */
data class Camera(val name: String, val area: String?, val ring: Long? = null, val motion: Long? = null, val quiet: Long? = null)

data class Area(val id: String, val name: String, val icon: String? = null)

data class Home(val connected: Boolean, val areas: List<Area>, val entities: List<Entity>)

enum class Phase { IDLE, LISTENING, THINKING, SPEAKING }

data class Voice(
  val phase: Phase,
  val satellite: String?,
  val heard: String?,
  val reply: String?,
  /** The wire's `at`, as sent: it names one exchange, so it's compared, never parsed. */
  val at: String,
)

/** Where in a photo to keep in view when it's cropped, 0 to 1 across and down: the faces Immich found. */
data class Focus(val x: Float, val y: Float)

/**
 * An album: `order` is `album`, `shuffle` or `random`; anything else reads as `album`. `focus` holds
 * the photos that have a focus point, by id.
 */
data class Photos(
  val album: String?,
  val seconds: Double,
  val ids: List<String>,
  val order: String = "album",
  val focus: Map<String, Focus> = emptyMap(),
)

/** Local 24-hour `HH:MM`; equal times mean no night. */
data class Night(val start: String, val end: String)

/**
 * The screen's backlight in whole percent: `day` while awake or on the photos, null to keep the
 * frame's own brightness, and `night` on the night clock.
 */
data class Brightness(val day: Int?, val night: Int) {
  companion object {
    /** `FRAME_BRIGHTNESS_DEFAULT`: the frame's own by day, and low at night. */
    val DEFAULT = Brightness(null, com.visor.frame.generated.FrameLayoutContract.BRIGHTNESS_NIGHT_DEFAULT)
  }
}

data class Theme(val id: String, val name: String, val dark: Boolean, val tokens: Map<String, String>)

data class WeatherNow(
  val temperature: Double,
  val unit: String,
  val condition: String,
  val high: Double?,
  val low: Double?,
  val apparent: Double?,
  val humidity: Double?,
  val windSpeed: Double?,
  /** Degrees, where the wind comes from. */
  val windBearing: Double?,
  val windUnit: String?,
  val uv: Double?,
  /** For the full weather screen, when Home Assistant gives them. */
  val dewPoint: Double? = null,
  val pressure: Double? = null,
  val pressureUnit: String? = null,
  val visibility: Double? = null,
  val visibilityUnit: String? = null,
  val cloudCoverage: Double? = null,
)

data class ForecastHour(
  val at: Long,
  val temperature: Double,
  val condition: String,
  val precipitation: Double?,
  val windSpeed: Double? = null,
)

data class ForecastDay(
  /** Local date, `YYYY-MM-DD`. */
  val date: String,
  val high: Double,
  val low: Double?,
  val condition: String,
  val precipitation: Double?,
)

data class Forecast(
  val now: WeatherNow?,
  val hourly: List<ForecastHour>,
  val daily: List<ForecastDay>,
  val sunrise: Long?,
  val sunset: Long?,
)

/** The stream's event names, each with its parser. `ping` is the stream's own and carries nothing. */
enum class Section(val wire: String) {
  TODAY(FrameWire.SECTION_TODAY),
  HOME(FrameWire.SECTION_HOME),
  VOICE(FrameWire.SECTION_VOICE),
  PHOTOS(FrameWire.SECTION_PHOTOS),
  NIGHT(FrameWire.SECTION_NIGHT),
  BRIGHTNESS(FrameWire.SECTION_BRIGHTNESS),
  THEME(FrameWire.SECTION_THEME),
  WEATHER(FrameWire.SECTION_WEATHER),
  LAYOUT(FrameWire.SECTION_LAYOUT),
  HISTORY(FrameWire.SECTION_HISTORY),
  CAMERAS(FrameWire.SECTION_CAMERAS),
  SERVERS(FrameWire.SECTION_SERVERS),
  ;

  companion object {
    fun of(wire: String) = entries.firstOrNull { it.wire == wire }
  }
}

object Sections {
  /** A chat from `GET /api/frame/chats/:key`, or null when it isn't one. */
  fun chat(data: String): Chat? = try {
    val j = JsonFields.parse(data)
    Chat(
      title = j.string("title"),
      running = j.boolean("running"),
      messages = j.list("messages") { ChatMessage(it.string("id"), it.string("from") == "owner", it.string("text"), it.objOrNull("instance")?.let(::linkedInstance)) },
      on = j.stringOrNull("on"),
      instance = j.objOrNull("instance")?.let(::linkedInstance),
    )
  } catch (e: BadSection) {
    null
  }

  // A badge that doesn't read leaves the report as one of Visor's answers, and a row or a chat
  // without one, rather than losing it.
  private fun linkedInstance(j: JsonFields): LinkedInstance? {
    val name = j.stringOrNull("name")?.takeIf { it.isNotBlank() } ?: return null
    val color = j.stringOrNull("color")?.let(Tokens::parse) ?: return null
    val ink = j.stringOrNull("ink")?.let(Tokens::parse) ?: return null
    return LinkedInstance(name, color, ink, j.stringOrNull("icon")?.takeIf { it in FrameGlyphs.SHAPES })
  }

  /** A section's data from its event, or null when it isn't valid. */
  fun parse(section: Section, data: String): Any? = try {
    // The layout and the history read their own JSON, once.
    when (section) {
      Section.CAMERAS -> cameras(data)
      Section.LAYOUT -> Layout.parse(data)
      Section.HISTORY -> History.parse(data)
      else -> parseObject(section, data)
    }
  } catch (e: BadSection) {
    null
  }

  /** The `cameras` section: each camera a card names, by id, with Home Assistant's name as it comes and its area. */
  private fun cameras(data: String): Map<String, Camera> {
    val array = try {
      org.json.JSONTokener(data).nextValue() as? org.json.JSONArray
    } catch (e: org.json.JSONException) {
      null
    } ?: throw BadSection("cameras isn't a list")
    return (0 until array.length()).mapNotNull { index ->
      val camera = array.optJSONObject(index) ?: return@mapNotNull null
      val id = camera.opt("id") as? String ?: return@mapNotNull null
      val name = camera.opt("name") as? String ?: return@mapNotNull null
      val at = { key: String -> Instants.parse(camera.opt(key) as? String) }
      id to Camera(name, camera.opt("area") as? String, at("ring"), at("motion"), at("quiet"))
    }.toMap()
  }

  private fun parseObject(section: Section, data: String): Any? {
    val json = JsonFields.parse(data)
    return when (section) {
      Section.TODAY -> today(json)
      Section.HOME -> home(json)
      Section.VOICE -> voice(json)
      Section.PHOTOS -> photos(json)
      Section.NIGHT -> night(json)
      Section.BRIGHTNESS -> brightness(json)
      Section.THEME -> theme(json)
      Section.WEATHER -> forecast(json)
      Section.SERVERS -> ServersSection.parse(json)
      Section.LAYOUT, Section.HISTORY, Section.CAMERAS -> null
    }
  }

  fun weather(j: JsonFields) = Weather(
    temperature = j.number("temperature"),
    unit = j.string("unit"),
    condition = j.string("condition"),
    high = j.numberOrNull("high"),
    low = j.numberOrNull("low"),
  )

  private fun event(j: JsonFields): Event? {
    val start = Instants.parse(j.string("start")) ?: return null
    return Event(
      j.string("id"),
      j.string("title"),
      start,
      Instants.parse(j.stringOrNull("end")),
      j.boolean("allDay"),
      calendar = j.stringOrNull("calendar"),
      location = j.stringOrNull("location"),
      notes = j.stringOrNull("notes"),
    )
  }

  private fun need(j: JsonFields) = Need(
    id = j.string("id"),
    kind = j.string("kind"),
    title = j.string("title"),
    ref = j.stringOrNull("ref"),
    detail = j.stringOrNull("detail"),
    at = Instants.parse(j.stringOrNull("at")),
    actions = j.list("actions") { NeedAction(it.string("id"), it.string("label"), it.booleanOrNull("primary") == true) },
    chat = j.stringOrNull("chat"),
    instance = j.objOrNull("instance")?.let(::linkedInstance),
  )

  fun today(j: JsonFields) = Today(
    weather = j.objOrNull("weather")?.let(::weather),
    events = j.list("events", ::event).filterNotNull(),
    tomorrow = j.objOrNull("tomorrow")?.let(::event),
    todos = j.list("todos") {
      Todo(
        it.string("id"),
        it.string("title"),
        it.stringOrNull("due"),
        it.boolean("overdue"),
        it.boolean("done"),
        notes = it.stringOrNull("notes"),
        repeats = it.booleanOrNull("repeats") == true,
        links = it.listOrEmpty("links") { link -> TodoLink(link.string("kind"), link.string("label"), link.stringOrNull("chat")) },
      )
    },
    needs = j.list("needs", ::need),
    needsCount = j.number("needsCount").toInt(),
    working = j.list("working") {
      Work(
        id = it.string("id"),
        title = it.string("title"),
        ref = it.stringOrNull("ref"),
        stage = it.stringOrNull("stage"),
        detail = it.stringOrNull("detail"),
        running = it.boolean("running"),
        next = Instants.parse(it.stringOrNull("next")),
        chat = it.stringOrNull("chat"),
        instance = it.objOrNull("instance")?.let(::linkedInstance),
      )
    },
  )

  private val ART = Regex("^[a-z0-9]{1,40}$")
  private val REPEATS = setOf("off", "all", "one")

  private fun entity(j: JsonFields): Entity? {
    val kind = EntityKind.of(j.string("kind")) ?: return null
    return Entity(
      id = j.string("id"),
      kind = kind,
      name = j.string("name"),
      area = j.stringOrNull("area"),
      state = j.string("state"),
      sensitive = j.boolean("sensitive"),
      brightness = j.numberOrNull("brightness"),
      colorTemp = j.numberOrNull("colorTemp"),
      minColorTemp = j.numberOrNull("minColorTemp"),
      maxColorTemp = j.numberOrNull("maxColorTemp"),
      rgb = j.numbersOrNull("rgb")?.takeIf { it.size == 3 },
      current = j.numberOrNull("current"),
      target = j.numberOrNull("target"),
      unit = j.stringOrNull("unit"),
      humidity = j.numberOrNull("humidity"),
      hvacAction = j.stringOrNull("hvacAction"),
      hvacModes = j.stringsOrNull("hvacModes"),
      fanMode = j.stringOrNull("fanMode"),
      fanModes = j.stringsOrNull("fanModes"),
      preset = j.stringOrNull("preset"),
      presets = j.stringsOrNull("presets"),
      mediaTitle = j.stringOrNull("mediaTitle"),
      mediaArtist = j.stringOrNull("mediaArtist"),
      mediaAlbum = j.stringOrNull("mediaAlbum"),
      mediaDuration = j.numberOrNull("mediaDuration"),
      mediaPosition = j.numberOrNull("mediaPosition"),
      mediaPositionAt = Instants.parse(j.stringOrNull("mediaPositionAt")),
      mediaSource = j.stringOrNull("mediaSource"),
      mediaArt = j.stringOrNull("mediaArt")?.takeIf { ART.matches(it) },
      volume = j.numberOrNull("volume"),
      muted = j.booleanOrNull("muted"),
      shuffle = j.booleanOrNull("shuffle"),
      repeat = j.stringOrNull("repeat")?.takeIf { it in REPEATS },
      groupMembers = j.stringsOrNull("groupMembers") ?: emptyList(),
      mediaControls = j.stringsOrNull("mediaControls") ?: emptyList(),
      deviceClass = j.stringOrNull("deviceClass"),
      position = j.numberOrNull("position"),
      tilt = j.numberOrNull("tilt"),
      percentage = j.numberOrNull("percentage"),
      speeds = j.numberOrNull("speeds")?.toInt(),
      oscillating = j.booleanOrNull("oscillating"),
      direction = j.stringOrNull("direction")?.takeIf { it == "forward" || it == "reverse" },
      doorOpen = j.booleanOrNull("doorOpen"),
      dimmable = j.booleanOrNull("dimmable"),
      canStop = j.booleanOrNull("canStop"),
      shortName = j.stringOrNull("shortName")?.trim()?.takeIf { it.isNotEmpty() },
      battery = j.numberOrNull("battery"),
      fanSpeed = j.stringOrNull("fanSpeed"),
      fanSpeeds = j.stringsOrNull("fanSpeeds"),
      rooms = j.listOrEmpty("rooms") { Room(it.string("id"), it.string("name")) },
      routines = j.listOrEmpty("routines") { Routine(it.string("id"), it.string("name"), it.stringOrNull("icon")?.takeIf { name -> name in FrameIcons.SHAPES }) },
      mapVersion = j.stringOrNull("mapVersion"),
      choices = j.listOrEmpty("choices") { Choice(it.string("id"), it.string("name"), it.string("option"), it.stringsOrNull("options") ?: emptyList()) },
      since = Instants.parse(j.stringOrNull("since")),
      power = j.objOrNull("power")?.let { power -> power.numberOrNull("value")?.let { Power(it, power.stringOrNull("unit") ?: "") } },
      members = j.listOrEmpty("members") { SceneMember(it.string("name"), it.string("state")) },
      armModes = j.stringsOrNull("armModes") ?: emptyList(),
      code = j.stringOrNull("code")?.takeIf { it == "number" || it == "text" },
      codeToArm = j.booleanOrNull("codeToArm") ?: false,
    )
  }

  fun home(j: JsonFields) = Home(
    connected = j.boolean("connected"),
    areas = j.list("areas") { Area(it.string("id"), it.string("name"), it.stringOrNull("icon")?.takeIf { name -> name in FrameIcons.SHAPES }) },
    entities = j.list("entities", ::entity).filterNotNull(),
  )

  fun voice(j: JsonFields): Voice {
    val phase = when (j.string("phase")) {
      "idle" -> Phase.IDLE
      "listening" -> Phase.LISTENING
      "thinking" -> Phase.THINKING
      "speaking" -> Phase.SPEAKING
      else -> throw BadSection("unknown voice phase")
    }
    return Voice(phase, j.stringOrNull("satellite"), j.stringOrNull("heard"), j.stringOrNull("reply"), j.string("at"))
  }

  fun photos(j: JsonFields): Photos {
    val photos = j.list("photos") { it.string("id") to focus(it) }
    return Photos(
      album = j.stringOrNull("album"),
      seconds = j.number("seconds"),
      ids = photos.map { it.first },
      order = j.stringOrNull("order")?.takeIf { it == "shuffle" || it == "random" } ?: "album",
      focus = photos.mapNotNull { (id, focus) -> focus?.let { id to it } }.toMap(),
    )
  }

  /** A photo's `[x, y]` focus, each 0 to 1; anything else reads as none. */
  private fun focus(j: JsonFields): Focus? {
    val (x, y) = j.numbersOrNull("focus")?.takeIf { it.size == 2 && it.all { n -> n in 0.0..1.0 } } ?: return null
    return Focus(x.toFloat(), y.toFloat())
  }

  private val CLOCK = Regex("^(?:[01]\\d|2[0-3]):[0-5]\\d$")

  fun night(j: JsonFields): Night {
    val start = j.string("start")
    val end = j.string("end")
    if (!CLOCK.matches(start) || !CLOCK.matches(end)) throw BadSection("night isn't HH:MM")
    return Night(start, end)
  }

  /** Whole percents of the backlight, 1 to 100; `day` left out keeps the frame's own. */
  fun brightness(j: JsonFields): Brightness {
    val level = { value: Double? -> value?.takeIf { it % 1.0 == 0.0 && it in 1.0..100.0 }?.toInt() }
    val night = level(j.number("night")) ?: throw BadSection("night isn't 1 to 100")
    val day = j.numberOrNull("day")
    return Brightness(day?.let { level(it) ?: throw BadSection("day isn't 1 to 100") }, night)
  }

  fun theme(j: JsonFields): Theme {
    val dark = when (j.string("scheme")) {
      "dark" -> true
      "light" -> false
      else -> throw BadSection("unknown scheme")
    }
    return Theme(j.string("id"), j.string("name"), dark, j.stringMap("tokens"))
  }

  private fun now(j: JsonFields) = WeatherNow(
    temperature = j.number("temperature"),
    unit = j.string("unit"),
    condition = j.string("condition"),
    high = j.numberOrNull("high"),
    low = j.numberOrNull("low"),
    apparent = j.numberOrNull("apparent"),
    humidity = j.numberOrNull("humidity"),
    windSpeed = j.numberOrNull("windSpeed"),
    windBearing = j.numberOrNull("windBearing"),
    windUnit = j.stringOrNull("windUnit"),
    uv = j.numberOrNull("uv"),
    dewPoint = j.numberOrNull("dewPoint"),
    pressure = j.numberOrNull("pressure"),
    pressureUnit = j.stringOrNull("pressureUnit"),
    visibility = j.numberOrNull("visibility"),
    visibilityUnit = j.stringOrNull("visibilityUnit"),
    cloudCoverage = j.numberOrNull("cloudCoverage"),
  )

  fun forecast(j: JsonFields) = Forecast(
    now = j.objOrNull("now")?.let(::now),
    hourly = j.list("hourly") { hour ->
      Instants.parse(hour.string("at"))?.let {
        ForecastHour(it, hour.number("temperature"), hour.string("condition"), hour.numberOrNull("precipitation"), hour.numberOrNull("windSpeed"))
      }
    }.filterNotNull().take(24),
    daily = j.list("daily") {
      ForecastDay(it.string("date"), it.number("high"), it.numberOrNull("low"), it.string("condition"), it.numberOrNull("precipitation"))
    }.take(7),
    sunrise = Instants.parse(j.stringOrNull("sunrise")),
    sunset = Instants.parse(j.stringOrNull("sunset")),
  )
}
