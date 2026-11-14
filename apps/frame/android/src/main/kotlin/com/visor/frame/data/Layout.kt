package com.visor.frame.data

import com.visor.frame.generated.FrameIcons
import com.visor.frame.generated.FrameLayoutContract
import com.visor.frame.logic.IdleAfter
import com.visor.frame.logic.LightSteps
import com.visor.frame.logic.Panel
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener

/** The grid every screen is laid out on, `FRAME_GRID`: 16 by 10 cells of 80 px on the 1280 by 800 frame. */
object Grid {
  const val COLUMNS = FrameLayoutContract.COLUMNS
  const val ROWS = FrameLayoutContract.ROWS
}

/**
 * One card on a screen's grid, in cells. `entity` names the Home Assistant entity or camera it
 * shows; `title` and `icon` are the owner's, over the entity's or kind's; `steps` a light's five
 * quick brightness steps.
 */
data class Card(
  val id: String,
  val kind: String,
  val entity: String?,
  val x: Int,
  val y: Int,
  val w: Int,
  val h: Int,
  val title: String? = null,
  val icon: String? = null,
  val steps: List<Int>? = null,
  /** A vacuum's: its start or pause, stop, dock and locate buttons instead of its routines. */
  val controls: Boolean = false,
  /** A camera's: fill the frame while its doorbell rings. Unset means yes. */
  val ring: Boolean = true,
  /** A server card's Beszel system, by its id. */
  val system: String? = null,
) {
  fun overlaps(other: Card) = x < other.x + other.w && other.x < x + w && y < other.y + other.h && other.y < y + h
}

/**
 * A tab: its title and icon, whether Home Assistant's areas show as chips over its cards, its
 * pages of cards, each its own grid, and whether each page's cards sit in the middle of the space
 * they leave; [cards] holds them all, in order.
 */
data class TabLayout(
  val id: String,
  val title: String,
  val areaChips: Boolean,
  val cards: List<Card>,
  val icon: String? = null,
  val pages: List<List<Card>> = listOf(cards),
  val center: Boolean = false,
)

/**
 * The owner's layout, version 2 (`FrameLayoutSchema`): the scale, the tabs in order with their
 * cards on the grid, the cards over the idle photos and their panels' look, and how photos fit.
 * Read tolerantly: a card of a kind this app doesn't know, or without the numbers it needs, is
 * left out; one that spills off the grid is pulled back inside; one that overlaps a card before it
 * is dropped. With no tabs left, the default stands, as it does until Visor sends a layout.
 */
data class Layout(
  val scale: Float = FrameLayoutContract.DEFAULT_SCALE,
  val tabs: List<TabLayout> = emptyList(),
  val idle: List<Card> = DEFAULT_IDLE,
  val fill: Boolean = false,
  /** Seconds from the last touch to the photos, 0 for never: `IdleAfter`. */
  val idleAfter: Int = IdleAfter.DEFAULT,
  /** The idle cards' panels: how opaque, and how far the photo blurs behind them. */
  val panel: Panel = Panel(),
  /** Whether Visor sent it, rather than the frame's own default standing in. */
  val sent: Boolean = false,
) {
  companion object {
    /** The kinds of card this app draws: `FrameCardKindSchema`. */
    val KINDS = FrameLayoutContract.KINDS.toSet()

    /** The kinds that may sit over the idle photos. */
    val IDLE_KINDS = FrameLayoutContract.IDLE_KINDS.toSet()

    /** Visor's default cards over the photos: the clock with the weather, and the next events. */
    val DEFAULT_IDLE = FrameLayoutContract.DEFAULT_IDLE

    /** Visor's default tabs, `DEFAULT_FRAME_LAYOUT`'s, which stand in until Visor sends a layout. */
    val DEFAULT_TABS = FrameLayoutContract.DEFAULT_TABS

    /** The layout in a section's data, or null when it isn't a JSON object with tabs this app can use. */
    fun parse(data: String): Layout? {
      val o = try {
        JSONTokener(data).nextValue() as? JSONObject
      } catch (e: org.json.JSONException) {
        null
      } ?: return null
      val tabs = screens(o.optJSONArray("tabs"))
      if (tabs.isEmpty()) return null
      return Layout(
        scale = (o.opt("scale") as? String)?.let(FrameLayoutContract.SCALES::get) ?: 1f,
        tabs = tabs,
        idle = o.optJSONArray("idle")?.let { cards(it, minRow = 0).filter { card -> card.kind in IDLE_KINDS } } ?: DEFAULT_IDLE,
        fill = o.opt("photoFit") == "fill",
        idleAfter = IdleAfter.parse(o.opt("idleAfter")),
        panel = Panel.parse(o.opt("panelOpacity"), o.opt("panelBlur")),
        sent = true,
      )
    }

    private fun screens(array: JSONArray?): List<TabLayout> {
      array ?: return emptyList()
      val seen = HashSet<String>()
      return (0 until array.length()).mapNotNull { index ->
        val screen = array.optJSONObject(index) ?: return@mapNotNull null
        val id = (screen.opt("id") as? String)?.takeIf { it.isNotEmpty() && seen.add(it) } ?: return@mapNotNull null
        val title = (screen.opt("title") as? String)?.takeIf { it.isNotBlank() } ?: id
        val pages = pages(screen)
        TabLayout(id, title.take(FrameLayoutContract.TITLE_MAX), screen.opt("areaChips") == true, pages.flatten(), icon(screen), pages, screen.opt("center") == true)
      }.take(FrameLayoutContract.TABS_MAX)
    }

    /**
     * A tab's pages, `pages: { cards }[]`, at most `FRAME_PAGES_MAX`; a page that isn't an object
     * is left out. A tab without one reads as having an empty page.
     */
    private fun pages(screen: JSONObject): List<List<Card>> {
      val array = screen.optJSONArray("pages")
      val pages = (0 until (array?.length() ?: 0)).mapNotNull { index ->
        array?.optJSONObject(index)?.let { cards(it.optJSONArray("cards"), minRow = 1) }
      }.take(FrameLayoutContract.PAGES_MAX)
      return pages.ifEmpty { listOf(emptyList()) }
    }

    /**
     * Cards a screen can draw, in order: known kinds with whole numbers, pulled inside the grid
     * (below the header on a tab), each skipped if it overlaps one before it.
     */
    fun cards(array: JSONArray?, minRow: Int): List<Card> {
      array ?: return emptyList()
      val out = mutableListOf<Card>()
      val ids = HashSet<String>()
      for (index in 0 until array.length()) {
        val o = array.optJSONObject(index) ?: continue
        val card = card(o, minRow) ?: continue
        if (!ids.add(card.id) || out.any { it.overlaps(card) }) continue
        out += card
      }
      return out.take(FrameLayoutContract.PAGE_CARDS_MAX)
    }

    private fun whole(o: JSONObject, key: String): Int? = (o.opt(key) as? Number)?.toDouble()?.takeIf { it % 1.0 == 0.0 }?.toInt()

    private fun card(o: JSONObject, minRow: Int): Card? {
      val id = (o.opt("id") as? String)?.takeIf { it.isNotEmpty() } ?: return null
      val kind = (o.opt("kind") as? String)?.takeIf { it in KINDS } ?: return null
      val entity = o.opt("entity") as? String
      if ((kind == "entity" || kind == "camera") && entity.isNullOrEmpty()) return null
      val system = (o.opt("system") as? String)?.takeIf { kind == "server" && it.isNotEmpty() }
      if (kind == "server" && system == null) return null
      val w = (whole(o, "w") ?: return null).coerceIn(1, Grid.COLUMNS)
      val h = (whole(o, "h") ?: return null).coerceIn(1, Grid.ROWS - minRow)
      val x = (whole(o, "x") ?: return null).coerceIn(0, Grid.COLUMNS - w)
      val y = (whole(o, "y") ?: return null).coerceIn(minRow, Grid.ROWS - h)
      val title = (o.opt("title") as? String)?.trim()?.takeIf { it.isNotEmpty() }?.take(FrameLayoutContract.TITLE_MAX)
      val steps = (o.opt("steps") as? JSONArray)?.let { array -> LightSteps.parse((0 until array.length()).map { array.opt(it) }) }
      return Card(id, kind, entity, x, y, w, h, title, icon(o), steps, controls = o.opt("controls") == true, ring = o.opt("ring") != false, system = system)
    }

    /** An icon from the shared list; a name this app doesn't know reads as none. */
    private fun icon(o: JSONObject): String? = (o.opt("icon") as? String)?.takeIf { it in FrameIcons.SHAPES }
  }
}

/** A sensor's or a thermostat's last day: its unit and readings, oldest first, as epoch ms and value. */
data class Series(val unit: String?, val points: List<Pair<Long, Double>>)

object History {
  /** The `history` section, `{ [entityId]: { unit, points: [[epochSeconds, value], ...] } }`, read tolerantly. */
  fun parse(data: String): Map<String, Series>? {
    val o = try {
      JSONTokener(data).nextValue() as? JSONObject
    } catch (e: org.json.JSONException) {
      null
    } ?: return null
    val out = LinkedHashMap<String, Series>()
    for (id in o.keys()) out[id] = series(o.optJSONObject(id) ?: continue) ?: continue
    return out
  }

  /** One sensor's 7 or 30 days, `{ unit, points }` as its view fetches them, or null when it isn't. */
  fun range(data: String): Series? = try {
    (JSONTokener(data).nextValue() as? JSONObject)?.let(::series)
  } catch (e: org.json.JSONException) {
    null
  }

  private fun series(entry: JSONObject): Series? {
    val array = entry.optJSONArray("points") ?: return null
    val points = (0 until array.length()).mapNotNull { index ->
      val point = array.optJSONArray(index) ?: return@mapNotNull null
      val at = (point.opt(0) as? Number)?.toDouble()?.takeIf { it.isFinite() } ?: return@mapNotNull null
      val value = (point.opt(1) as? Number)?.toDouble()?.takeIf { it.isFinite() } ?: return@mapNotNull null
      (at * 1000).toLong() to value
    }.sortedBy { it.first }
    return Series(entry.opt("unit") as? String, points)
  }
}

/** What a speaker plays next: a title, its artist and its length in seconds. */
data class QueueItem(val title: String, val artist: String?, val duration: Double?)

object MediaQueues {
  /** `{ items: [{ title, artist?, duration? }] }`, at most ten, or null when it isn't one. */
  fun parse(data: String): List<QueueItem>? = try {
    JsonFields.parse(data).list("items") { QueueItem(it.string("title"), it.stringOrNull("artist"), it.numberOrNull("duration")) }.take(10)
  } catch (e: BadSection) {
    null
  }
}
