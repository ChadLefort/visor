package com.visor.frame.data

/**
 * Where the stream stands. `since` is when the last section arrived, so a frame that lost Visor
 * can say how old what it shows is.
 */
sealed class Connection {
  data class Connecting(val since: Long?) : Connection()
  data class Live(val since: Long?) : Connection()
  data class Offline(val since: Long?) : Connection()
  object Unpaired : Connection()
  /** Visor answered with a certificate other than the pinned one; retrying won't change it. */
  object CertificateChanged : Connection()
}

/** A sensitive Home Assistant call waiting on the owner's yes. */
data class PendingConfirm(
  val token: String,
  val title: String,
  val body: String,
  val label: String,
  val call: HomeCall,
  /** The entity's name, for saying what failed. */
  val name: String,
)

/** A call to `POST /api/frame/home/call`, as `FrameHomeCallSchema` takes it. */
data class HomeCall(
  val entity: String,
  val service: String,
  val brightness: Int? = null,
  val colorTemp: Int? = null,
  val temperature: Double? = null,
  val mode: String? = null,
  val confirm: String? = null,
  /** The device's button, select, switch or number a `press`, `select_option`, `turn_on` or `set_value` uses. */
  val part: String? = null,
  /** The areas a vacuum's `clean_area` cleans. */
  val areas: List<String>? = null,
  /** The rectangle a vacuum's `clean_zone` cleans, in its map's cells: x, y, x, y. */
  val zone: List<Float>? = null,
  /** What a vacuum's `set_value` sets its [part], its volume number, to. */
  val value: Double? = null,
  /**
   * Where a cover's `set_cover_position` or `set_cover_tilt_position` moves it, 0 to 100, or where a
   * speaker's `media_seek` goes, in seconds.
   */
  val position: Double? = null,
  /** A fan's speed for `set_percentage`. */
  val percentage: Int? = null,
  /** Whether a fan's `oscillate` sets it swinging. */
  val oscillating: Boolean? = null,
  /** A speaker's volume for `volume_set`, a percent. */
  val volume: Int? = null,
  /** Whether `shuffle_set` shuffles. */
  val shuffle: Boolean? = null,
  /** The pinned speakers `join` adds to this one's group. */
  val members: List<String>? = null,
  /** An alarm's code from its keypad, to arm or disarm. */
  val code: String? = null,
)

data class Notice(val text: String, val at: Long)

/** The keys of the frame's state, each with listeners of its own. */
enum class Key {
  TODAY, HOME, VOICE, PHOTOS, NIGHT, BRIGHTNESS, THEME, WEATHER, LAYOUT, HISTORY, CAMERAS, SERVERS, CONNECTION, PAIRING, NOTICE, CONFIRM,

  /** This frame's own, from its quick controls: Stay awake's end, the night clock now, the pause and a dragged level. */
  AWAKE, NIGHT_NOW, PAUSED, PREVIEW,
}

/** A pairing code from a setup that is on its way, or Visor refused. */
enum class Pairing { PENDING, FAILED }

/**
 * The frame's state, one value per key. A key that changes calls only its own listeners, so a
 * section that changes redraws only what shows that section, and a photo swap or a clock tick
 * touches none of it. Main thread only.
 */
class Store {
  private val values = HashMap<Key, Any?>()
  private val listeners = HashMap<Key, MutableList<() -> Unit>>()

  init {
    values[Key.CONNECTION] = Connection.Connecting(null)
  }

  @Suppress("UNCHECKED_CAST")
  private fun <T> read(key: Key): T? = values[key] as T?

  val today: Today? get() = read(Key.TODAY)
  val home: Home? get() = read(Key.HOME)
  val voice: Voice? get() = read(Key.VOICE)
  val photos: Photos? get() = read(Key.PHOTOS)
  val night: Night? get() = read(Key.NIGHT)

  /** The owner's brightness, or the default until Visor sends it. */
  val brightness: Brightness get() = read(Key.BRIGHTNESS) ?: Brightness.DEFAULT
  val theme: Theme? get() = read(Key.THEME)
  val weather: Forecast? get() = read(Key.WEATHER)

  /** The owner's layout, or the default one (today's screens) until Visor sends it. */
  val layout: Layout get() = read(Key.LAYOUT) ?: Layout()

  /** The tabs to draw: the owner's, or Visor's default three screens. */
  val screens: List<TabLayout> get() = layout.tabs.ifEmpty { Layout.DEFAULT_TABS }

  @Suppress("UNCHECKED_CAST")
  val history: Map<String, Series> get() = read(Key.HISTORY) ?: emptyMap()

  /** The cameras the cards name, by id, from the `cameras` section. */
  val cameras: Map<String, Camera> get() = read(Key.CAMERAS) ?: emptyMap()

  /** Beszel's systems, once Visor has sent them. */
  val servers: Servers? get() = read(Key.SERVERS)
  val connection: Connection get() = read(Key.CONNECTION) ?: Connection.Connecting(null)
  val pairing: Pairing? get() = read(Key.PAIRING)
  val notice: Notice? get() = read(Key.NOTICE)
  val confirm: PendingConfirm? get() = read(Key.CONFIRM)

  /** When Stay awake ends, while it runs. */
  val awake: Long? get() = read(Key.AWAKE)

  /** Whether the night clock shows now, asked for from the quick controls, until a touch. */
  val nightNow: Boolean get() = read(Key.NIGHT_NOW) ?: false

  /** Whether the photos stay on the one showing. */
  val paused: Boolean get() = read(Key.PAUSED) ?: false

  /** The brightness a finger is dragging in the quick controls, before it's posted. */
  val preview: Int? get() = read(Key.PREVIEW)

  /** The brightness as Visor last streamed it, for going back to when it refuses a change. */
  var streamedBrightness: Brightness? = null

  /** Sets a key; an equal value changes nothing and calls no one. */
  fun set(key: Key, value: Any?) {
    if (values[key] == value) return
    values[key] = value
    listeners[key]?.toList()?.forEach { it() }
  }

  fun subscribe(key: Key, listener: () -> Unit): () -> Unit {
    val list = listeners.getOrPut(key) { mutableListOf() }
    list += listener
    return { list -= listener }
  }

  fun showNotice(text: String, now: Long) = set(Key.NOTICE, Notice(text, now))

  companion object {
    fun keyOf(section: Section) = when (section) {
      Section.TODAY -> Key.TODAY
      Section.HOME -> Key.HOME
      Section.VOICE -> Key.VOICE
      Section.PHOTOS -> Key.PHOTOS
      Section.NIGHT -> Key.NIGHT
      Section.BRIGHTNESS -> Key.BRIGHTNESS
      Section.THEME -> Key.THEME
      Section.WEATHER -> Key.WEATHER
      Section.LAYOUT -> Key.LAYOUT
      Section.HISTORY -> Key.HISTORY
      Section.CAMERAS -> Key.CAMERAS
      Section.SERVERS -> Key.SERVERS
    }

    const val NOTICE_MS = 6000L
  }
}
