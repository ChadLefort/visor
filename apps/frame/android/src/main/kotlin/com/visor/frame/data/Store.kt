package com.visor.frame.data

/** Stream state; `since` is epoch ms of the last received section for offline staleness display. */
sealed class Connection {
  data class Connecting(val since: Long?) : Connection()
  data class Live(val since: Long?) : Connection()
  data class Offline(val since: Long?) : Connection()
  object Unpaired : Connection()
  object CertificateChanged : Connection()
}

data class PendingConfirm(
  val token: String,
  val title: String,
  val body: String,
  val label: String,
  val call: HomeCall,
  val name: String,
)

data class HomeCall(
  val entity: String,
  val service: String,
  val brightness: Int? = null,
  val colorTemp: Int? = null,
  val temperature: Double? = null,
  val mode: String? = null,
  val confirm: String? = null,
  val part: String? = null,
  val areas: List<String>? = null,
  val zone: List<Float>? = null,
  val value: Double? = null,
  val position: Double? = null,
  val percentage: Int? = null,
  val oscillating: Boolean? = null,
  val volume: Int? = null,
  val shuffle: Boolean? = null,
  val members: List<String>? = null,
  val code: String? = null,
)

data class Notice(val text: String, val at: Long)

enum class Key {
  TODAY, HOME, VOICE, PHOTOS, NIGHT, BRIGHTNESS, THEME, WEATHER, LAYOUT, HISTORY, CAMERAS, SERVERS, CONNECTION, PAIRING, NOTICE, CONFIRM,

  AWAKE, NIGHT_NOW, PAUSED, PREVIEW,
}

enum class Pairing { PENDING, FAILED }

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
  val brightness: Brightness get() = read(Key.BRIGHTNESS) ?: Brightness.DEFAULT
  val theme: Theme? get() = read(Key.THEME)
  val weather: Forecast? get() = read(Key.WEATHER)
  val layout: Layout get() = read(Key.LAYOUT) ?: Layout()
  val screens: List<TabLayout> get() = layout.tabs.ifEmpty { Layout.DEFAULT_TABS }

  @Suppress("UNCHECKED_CAST")
  val history: Map<String, Series> get() = read(Key.HISTORY) ?: emptyMap()
  val cameras: Map<String, Camera> get() = read(Key.CAMERAS) ?: emptyMap()
  val servers: Servers? get() = read(Key.SERVERS)
  val connection: Connection get() = read(Key.CONNECTION) ?: Connection.Connecting(null)
  val pairing: Pairing? get() = read(Key.PAIRING)
  val notice: Notice? get() = read(Key.NOTICE)
  val confirm: PendingConfirm? get() = read(Key.CONFIRM)

  val awake: Boolean get() = read(Key.AWAKE) ?: false
  val nightNow: Boolean get() = read(Key.NIGHT_NOW) ?: false
  val paused: Boolean get() = read(Key.PAUSED) ?: false
  val preview: Int? get() = read(Key.PREVIEW)

  /** The brightness as Visor last streamed it, for reverting when Visor refuses a change. */
  var streamedBrightness: Brightness? = null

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

  fun entity(id: String?) = home?.entities?.firstOrNull { it.id == id }

  fun areaName(entity: Entity?) = home?.areas?.firstOrNull { it.id == entity?.area }?.name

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
  }
}
