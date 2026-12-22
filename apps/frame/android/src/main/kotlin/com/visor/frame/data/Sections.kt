package com.visor.frame.data

import com.visor.frame.generated.FrameGlyphs
import com.visor.frame.generated.FrameIcons
import com.visor.frame.generated.FrameLayoutContract
import com.visor.frame.generated.FrameWire
import com.visor.frame.theme.Tokens

/*
 * The stream's sections, as packages/frame-shared/src/wire/frame.ts defines them, read from each event's JSON.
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
  val chat: String? = null,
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
  val chat: String? = null,
  val instance: LinkedInstance? = null,
)

/** [on] names the linked instance, whose chats voice can't answer. */
data class Chat(val title: String, val running: Boolean, val messages: List<ChatMessage>, val on: String? = null, val instance: LinkedInstance? = null)

data class ChatMessage(val id: String, val fromOwner: Boolean, val text: String, val instance: LinkedInstance? = null)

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
  LIGHT(FrameWire.ENTITY_KIND_LIGHT),
  SWITCH(FrameWire.ENTITY_KIND_SWITCH),
  FAN(FrameWire.ENTITY_KIND_FAN),
  CLIMATE(FrameWire.ENTITY_KIND_CLIMATE),
  LOCK(FrameWire.ENTITY_KIND_LOCK),
  COVER(FrameWire.ENTITY_KIND_COVER),
  MEDIA(FrameWire.ENTITY_KIND_MEDIA),
  SCENE(FrameWire.ENTITY_KIND_SCENE),
  SENSOR(FrameWire.ENTITY_KIND_SENSOR),
  BINARY_SENSOR(FrameWire.ENTITY_KIND_BINARY_SENSOR),
  VACUUM(FrameWire.ENTITY_KIND_VACUUM),
  ALARM(FrameWire.ENTITY_KIND_ALARM),
  PERSON(FrameWire.ENTITY_KIND_PERSON),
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
  val mediaAlbum: String? = null,
  /** Track duration and position in seconds; [mediaPositionAt] in epoch ms. */
  val mediaDuration: Double? = null,
  val mediaPosition: Double? = null,
  val mediaPositionAt: Long? = null,
  val mediaSource: String? = null,
  /** Artwork cache version for `/home/media-art/:id/:version`. */
  val mediaArt: String? = null,
  /** Volume percent. */
  val volume: Double? = null,
  val muted: Boolean? = null,
  val shuffle: Boolean? = null,
  /** `off`, `all` or `one`. */
  val repeat: String? = null,
  val groupMembers: List<String> = emptyList(),
  /** Allowed controls: `seek`, `volume`, `shuffle`, `repeat`, `group`. */
  val mediaControls: List<String> = emptyList(),
  val deviceClass: String? = null,
  /** Cover position and tilt: 0 closed to 100 open. */
  val position: Double? = null,
  val tilt: Double? = null,
  val percentage: Double? = null,
  val speeds: Int? = null,
  val oscillating: Boolean? = null,
  val direction: String? = null,
  val doorOpen: Boolean? = null,
  /** Unsent by an older Visor. */
  val dimmable: Boolean? = null,
  /** Unsent by an older Visor, which reads as false. */
  val canStop: Boolean? = null,
  val shortName: String? = null,
  val battery: Double? = null,
  val fanSpeed: String? = null,
  val fanSpeeds: List<String>? = null,
  val rooms: List<Room> = emptyList(),
  val routines: List<Routine> = emptyList(),
  val choices: List<Choice> = emptyList(),
  val mapVersion: String? = null,
  /** Epoch ms when state last changed; unsent by an older Visor. */
  val since: Long? = null,
  val power: Power? = null,
  val members: List<SceneMember> = emptyList(),
  /** Ways to arm: `home`, `away`, `night`, `vacation`. */
  val armModes: List<String> = emptyList(),
  /** `"number"` (keypad supported) or `"text"` (keypad cannot enter). */
  val code: String? = null,
  val codeToArm: Boolean = false,
)

data class Power(val value: Double, val unit: String)

data class SceneMember(val name: String, val state: String)

data class Room(val id: String, val name: String)

data class Routine(val id: String, val name: String, val icon: String?)

data class Choice(val id: String, val name: String, val option: String, val options: List<String>)

/** [ring], [motion], and [quiet] (doorbell muted until) are epoch ms. */
data class Camera(val name: String, val area: String?, val ring: Long? = null, val motion: Long? = null, val quiet: Long? = null)

data class Area(val id: String, val name: String, val icon: String? = null)

data class Home(val connected: Boolean, val areas: List<Area>, val entities: List<Entity>)

enum class Phase(val wire: String) {
  IDLE(FrameWire.VOICE_PHASE_IDLE),
  LISTENING(FrameWire.VOICE_PHASE_LISTENING),
  THINKING(FrameWire.VOICE_PHASE_THINKING),
  SPEAKING(FrameWire.VOICE_PHASE_SPEAKING),
  ;

  companion object {
    fun of(wire: String) = entries.firstOrNull { it.wire == wire }
  }
}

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

data class Photos(
  val album: String?,
  val seconds: Double,
  val ids: List<String>,
  val order: String = FrameWire.PHOTO_ORDER_ALBUM,
  val focus: Map<String, Focus> = emptyMap(),
)

/** Local 24-hour `HH:MM`; equal times mean no night. */
data class Night(val start: String, val end: String)

// oxlint-disable-next-line visor/comments -- null day means hardware keeps own brightness
/** Whole percent, within `BRIGHTNESS_DAY` and `BRIGHTNESS_NIGHT`; null [day] keeps the frame's own brightness. */
data class Brightness(val day: Int?, val night: Int) {
  companion object {
    val DEFAULT = Brightness(null, FrameLayoutContract.BRIGHTNESS_NIGHT_DEFAULT)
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

  fun parse(section: Section, data: String): Any? = try {
    when (section) {
      Section.CAMERAS -> cameras(data)
      Section.LAYOUT -> Layout.parse(data)
      Section.HISTORY -> History.parse(data)
      else -> parseObject(section, data)
    }
  } catch (e: BadSection) {
    null
  }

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
      repeat = j.stringOrNull("repeat")?.takeIf { it in FrameWire.MEDIA_REPEATS },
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
    val phase = Phase.of(j.string("phase")) ?: throw BadSection("unknown voice phase")
    return Voice(phase, j.stringOrNull("satellite"), j.stringOrNull("heard"), j.stringOrNull("reply"), j.string("at"))
  }

  fun photos(j: JsonFields): Photos {
    val photos = j.list("photos") { it.string("id") to focus(it) }
    return Photos(
      album = j.stringOrNull("album"),
      seconds = j.number("seconds"),
      ids = photos.map { it.first },
      order = j.stringOrNull("order")?.takeIf { it == FrameWire.PHOTO_ORDER_SHUFFLE } ?: FrameWire.PHOTO_ORDER_ALBUM,
      focus = photos.mapNotNull { (id, focus) -> focus?.let { id to it } }.toMap(),
    )
  }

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

  fun brightness(j: JsonFields): Brightness {
    val level = { value: Double, range: IntRange -> value.takeIf { it % 1.0 == 0.0 && it.toInt() in range }?.toInt() }
    val night = level(j.number("night"), FrameLayoutContract.BRIGHTNESS_NIGHT) ?: throw BadSection("night is out of range")
    val day = j.numberOrNull("day")
    return Brightness(day?.let { level(it, FrameLayoutContract.BRIGHTNESS_DAY) ?: throw BadSection("day is out of range") }, night)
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
