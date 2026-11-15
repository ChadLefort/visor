package com.visor.frame

import android.view.View
import android.widget.TextView
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.visor.frame.Device.described
import com.visor.frame.Device.onMain
import com.visor.frame.Device.tapDescribed
import com.visor.frame.Device.tapText
import com.visor.frame.Device.text
import com.visor.frame.Device.waitFor
import com.visor.frame.ui.IconView
import com.visor.frame.ui.PhotosView
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * What the owner found on the real frame: pairing behind LAN sharing (writes need an Origin, which
 * the fake Visor now checks), pairing twice, photo fit and swipes, the thermostat's choices, the
 * desk lift's icon, and the dashboard layout applied live.
 */
@RunWith(AndroidJUnit4::class)
class OwnerTest {
  @Before
  fun pair() {
    Fake.reset()
    Device.setup(Fake.setup())
    waitFor("the photos and the clock") {
      described("Time")?.isShown == true && Device.views(Device.rootView()).filterIsInstance<PhotosView>().any { it.alive >= 1 }
    }
  }

  private fun wake() {
    tapDescribed("Show today")
    waitFor("the dashboard") { described("Back to photos")?.isShown == true }
  }

  private val frame get() = onMain { Device.activity?.nativeFrame }

  @Test
  fun pairsOnceEvenWhenTheSetupArrivesWhileAway() {
    // The real frame paired, then a second request for the same code came back 400.
    assertEquals(1, Fake.pairs())
    Fake.reset()
    Device.shell("input keyevent 3")
    Device.setup(Fake.setup())
    waitFor("the photos again") { described("Time")?.isShown == true }
    // The stream opens again only once the frame has heard pairing's answer, so any second request
    // for the code would have gone by then.
    Device.waitOff("the pairing and the stream after it") { Fake.pairs() >= 1 && Fake.streams() >= 1 }
    waitFor("the pairing settled") { frame?.store?.pairing == null }
    assertEquals(1, Fake.pairs())
    assertEquals(null, onMain { text { it.startsWith("This setup code didn't work") } })
  }

  private fun photos(vararg ids: String) =
    Fake.push("photos", JSONObject().put("album", "Family").put("seconds", 120).put("photos", JSONArray(ids.map { JSONObject().put("id", it) })))

  @Test
  fun swipesBetweenPhotosAndTapsOpenTheDashboard() {
    photos("one", "two", "three")
    // The new album, not the fixture's, whose first photo is "one" too.
    waitFor("the new album's first photo") { frame?.store?.photos?.ids == listOf("one", "two", "three") && frame?.photo?.first == 0 }
    photoIn()
    Device.swipe(1000f, 300f)
    waitFor("the next photo") { frame?.photo?.first == 1 }
    photoIn()
    Device.swipe(300f, 1000f)
    waitFor("the one before") { frame?.photo?.first == 0 }
    // A swipe never opens the dashboard; a tap does.
    assertEquals(false, onMain { described("Back to photos")?.isShown == true })
    wake()
  }

  /** Waits for the slide to finish coming in, as a swipe before then does nothing. */
  private fun photoIn() = waitFor("the photo in") { Device.views(Device.rootView()).filterIsInstance<PhotosView>().none { it.busy || it.fading } }

  @Test
  fun showsTwoPortraitPhotosSideBySide() {
    // Without the photo on screen ("one"), the new album starts at its first.
    photos("portrait-a", "portrait-b", "two")
    waitFor("the pair as one slide") { frame?.photo == (0 to 2) }
  }

  @Test
  fun saysTheThermostatInFullWords() {
    wake()
    tapText("Home")
    waitFor("the thermostat's status") { text { it.startsWith("Idle, cool at 71°") } != null }
    // Idle in cool mode: the snowflake, not a flame.
    assertEquals("snowflake", onMain { iconIn(described("Thermostat")?.parent as? View)?.name })
    tapDescribed("Thermostat")
    waitFor("the thermostat's screen") { text("Preset") != null }
    for (label in listOf("No hold", "Hold until", "Permanent hold", "Temporary hold", "Vacation hold", "Diffuse", "Heat", "Cool")) {
      waitFor("$label in full") {
        val choice = text(label) ?: return@waitFor false
        (choice.layout?.getEllipsisCount(0) ?: 1) == 0
      }
    }
  }

  private fun iconIn(view: View?): IconView? =
    view?.let { root -> Device.views(root).filterIsInstance<IconView>().firstOrNull() }

  @Test
  fun drawsADeskLiftAsUpAndDownArrows() {
    wake()
    tapText("Home")
    waitFor("Pig's Desk with arrows") { iconIn(described("Pig's Desk"))?.name == "arrowUpDown" }
    waitFor("the garage door still a garage") { iconIn(described("Garage door"))?.name == "garage" }
  }

  @Test
  fun movesACoverWhateverItsStateSays() {
    wake()
    tapText("Home")
    // The desk says it's open (a template cover's guess), and up still opens it: one call each,
    // stop between them as it can stop, and nothing shown ahead of Home Assistant.
    waitFor("the desk's buttons") { described("Open Pig's Desk")?.isEnabled == true && described("Stop Pig's Desk") != null }
    fun calls() = (0 until Fake.calls().length()).map { Fake.calls().getJSONObject(it) }
      .mapNotNull { it.optJSONObject("body") }
      // The default Home's desk is the web fixture's own.
      .filter { it.optString("entity") == "cover.pigs_desk" }
      .map { it.getString("service") }
    tapDescribed("Open Pig's Desk")
    Device.waitOff("the open call") { calls() == listOf("open_cover") }
    tapDescribed("Stop Pig's Desk")
    tapDescribed("Close Pig's Desk")
    Device.waitOff("stop and close") { calls() == listOf("open_cover", "stop_cover", "close_cover") }
  }

  private fun card(id: String, kind: String, x: Int, y: Int, w: Int, h: Int, entity: String? = null) =
    JSONObject().put("id", id).put("kind", kind).put("x", x).put("y", y).put("w", w).put("h", h).apply { entity?.let { put("entity", it) } }

  private fun tab(id: String, title: String, vararg cards: JSONObject, chips: Boolean = false) =
    JSONObject().put("id", id).put("title", title).put("areaChips", chips).put("pages", JSONArray().put(JSONObject().put("cards", JSONArray(cards.toList()))))

  /** A custom layout: the thermostat as a dial, the office light with its bar, the sensors with graphs. */
  private fun custom(scale: String = "standard") = JSONObject()
    .put("scale", scale)
    .put("photoFit", "fit")
    .put(
      "tabs",
      JSONArray(
        listOf(
          tab(
            "home", "House",
            card("dial", "entity", 0, 1, 6, 9, "climate.thermostat"),
            card("light", "entity", 6, 1, 3, 5, "light.office_lights_template"),
            card("temp", "entity", 9, 1, 7, 2, "sensor.living_temperature"),
            card("humidity", "entity", 9, 3, 7, 2, "sensor.living_humidity"),
            card("small", "entity", 9, 5, 3, 2, "sensor.living_temperature"),
            card("door", "entity", 12, 5, 4, 2, "lock.front_door"),
            chips = true,
          ),
          tab("tab-1", "Day", card("needs", "needs", 0, 1, 8, 9), card("now", "weather-now", 8, 1, 8, 9)),
        ),
      ),
    )
    .put("idle", JSONArray(listOf(card("clock", "clock", 0, 7, 5, 3))))

  @Test
  fun followsTheLayoutLive() {
    wake()
    Fake.layout(custom())
    // The owner's tabs, in order: no Today, House first.
    waitFor("the owner's tabs") { text("House") != null && text("Day") != null && text("Today") == null }
    waitFor("the dial, the light's bar and two graphs") {
      Device.views(Device.rootView()).filterIsInstance<com.visor.frame.ui.DialView>().any { it.isShown } &&
        described("Office lights brightness")?.isShown == true &&
        Device.views(Device.rootView()).filterIsInstance<com.visor.frame.ui.GraphView>().count { it.isShown } == 2
    }
    // Cards at their places: the dial six cells by nine under the header.
    val (dialWidth, dialHeight) = onMain {
      val dial = Device.views(Device.rootView()).filterIsInstance<com.visor.frame.ui.DialView>().first { it.isShown }
      (dial.parent.parent as View).width to (dial.parent.parent as View).height
    }
    // Six of sixteen columns across; nine rows, less the area chips' row, down.
    assertTrue("a 6 by 9 card: $dialWidth by $dialHeight", dialWidth in 440..480 && dialHeight in 560..710)
    // A small sensor shows its value, under the shared header, and no graph.
    waitFor("the small sensor's value") { Device.views(Device.rootView()).filterIsInstance<TextView>().any { it.isShown && it.text.toString().matches(Regex("^\\d+(\\.\\d)?°$")) } }
    tapText("Day")
    waitFor("the second tab") { text("Needs you") != null && described("Temperature now")?.isShown == true }
    // Compact: everything smaller, but body text never under 16 px.
    val standard = onMain { (text("Needs you") as TextView).textSize }
    Fake.layout(custom("compact"))
    waitFor("compact text") {
      val title = text("Needs you") ?: return@waitFor false
      val density = title.resources.displayMetrics.density
      title.textSize < standard && title.textSize >= 16 * density
    }
  }

  @Test
  fun dragsTheDialToSetTheTarget() {
    wake()
    Fake.layout(custom())
    waitFor("the dial") { Device.views(Device.rootView()).filterIsInstance<com.visor.frame.ui.DialView>().any { it.isShown && it.width > 0 } }
    val (cx, cy, r) = onMain {
      val dial = Device.views(Device.rootView()).filterIsInstance<com.visor.frame.ui.DialView>().first { it.isShown }
      val at = IntArray(2).also { dial.getLocationOnScreen(it) }
      // The ring round the box's top centre, 0.4 of its width out, as the web's dial.
      Triple(at[0] + dial.width / 2f, at[1] + dial.width / 2f, dial.width * 0.4f)
    }
    // Along the ring from the top (70) clockwise to the right (83), a step at a time.
    val down = android.os.SystemClock.uptimeMillis()
    val inst = androidx.test.platform.app.InstrumentationRegistry.getInstrumentation()
    fun at(degrees: Double) = (cx + r * Math.cos(Math.toRadians(degrees))).toFloat() to (cy + r * Math.sin(Math.toRadians(degrees))).toFloat()
    val (x0, y0) = at(270.0)
    inst.sendPointerSync(android.view.MotionEvent.obtain(down, down, android.view.MotionEvent.ACTION_DOWN, x0, y0, 0))
    for (step in 1..12) {
      val (x, y) = at(270.0 + step * 7.5)
      inst.sendPointerSync(android.view.MotionEvent.obtain(down, down + step * 40L, android.view.MotionEvent.ACTION_MOVE, x, y, 0))
    }
    val (x1, y1) = at(360.0)
    inst.sendPointerSync(android.view.MotionEvent.obtain(down, down + 600, android.view.MotionEvent.ACTION_UP, x1, y1, 0))
    // At most every 250 ms while dragging, and where the finger lifted on release, which Visor's
    // thermostat ends on.
    fun sets() = (0 until Fake.calls().length()).map { Fake.calls().getJSONObject(it) }
      .filter { it.optJSONObject("body")?.optString("service") == "set_temperature" }
      .map { it.getJSONObject("body").getJSONObject("data").getDouble("temperature") }
    fun target() = Fake.section("home").getJSONArray("entities").let { list ->
      (0 until list.length()).map { list.getJSONObject(it) }.first { it.getString("id") == "climate.thermostat" }.getDouble("target")
    }
    Device.waitOff("a target past 80 at Visor") { sets().lastOrNull()?.let { it >= 80.0 && target() == it } == true }
    val sets = sets().size
    assertTrue("a drag sends a few targets, not one per step: $sets", sets in 1..8)
  }

  /** Office lights as a small 4 by 2 card on the first of two tabs. */
  private fun smallLight() = JSONObject()
    .put("scale", "standard")
    .put("tabs", JSONArray(listOf(tab("home", "House", card("light", "entity", 0, 1, 4, 2, "light.office_lights_template")), tab("tab-1", "Day", card("needs", "needs", 0, 1, 8, 9)))))

  /** The brightness of each call Office lights got, in order. */
  private fun brightnesses() = (0 until Fake.calls().length()).map { Fake.calls().getJSONObject(it) }
    .mapNotNull { it.optJSONObject("body") }
    .filter { it.optString("entity") == "light.office_lights_template" && it.optString("service") == "turn_on" }
    .mapNotNull { it.optJSONObject("data")?.takeIf { data -> data.has("brightness") }?.getInt("brightness") }

  /** The small light's slider on screen: its left edge, width and middle. */
  private fun slider(): Triple<Float, Float, Float> {
    waitFor("the small light's slider") { described("Office lights brightness")?.let { it.isShown && it.width > 0 } == true }
    return onMain {
      val view = checkNotNull(described("Office lights brightness"))
      val at = IntArray(2).also { view.getLocationOnScreen(it) }
      Triple(at[0].toFloat(), view.width.toFloat(), at[1] + view.height / 2f)
    }
  }

  @Test
  fun tapsAStepOnASmallLight() {
    wake()
    Fake.layout(smallLight())
    val (left, width, y) = slider()
    val before = brightnesses().size
    // A tap a little off the 30 mark lands on it exactly.
    val down = android.os.SystemClock.uptimeMillis()
    val inst = androidx.test.platform.app.InstrumentationRegistry.getInstrumentation()
    val x = left + width * 0.30f + 10
    inst.sendPointerSync(android.view.MotionEvent.obtain(down, down, android.view.MotionEvent.ACTION_DOWN, x, y, 0))
    inst.sendPointerSync(android.view.MotionEvent.obtain(down, down + 60, android.view.MotionEvent.ACTION_UP, x, y, 0))
    Device.waitOff("a brightness call") { brightnesses().size > before }
    // A second level would go once the first is answered: none is waiting once every call is.
    waitFor("the light's calls answered") { frame?.homeCalls == 0 }
    assertEquals(listOf(30), brightnesses().drop(before))
  }

  @Test
  fun dragsTheSmallLightsSliderWithoutSwipingTabs() {
    wake()
    Fake.layout(smallLight())
    waitFor("the House tab") { text("House")?.isSelected == true }
    val (left, width, y) = slider()
    val before = brightnesses().size
    // From 10% to 88% over about a second and a half, a move every 50 ms.
    val down = android.os.SystemClock.uptimeMillis()
    val inst = androidx.test.platform.app.InstrumentationRegistry.getInstrumentation()
    fun at(share: Float) = left + width * share
    val started = android.os.SystemClock.uptimeMillis()
    inst.sendPointerSync(android.view.MotionEvent.obtain(down, down, android.view.MotionEvent.ACTION_DOWN, at(0.10f), y, 0))
    for (step in 1..30) {
      Thread.sleep(50)
      inst.sendPointerSync(android.view.MotionEvent.obtain(down, android.os.SystemClock.uptimeMillis(), android.view.MotionEvent.ACTION_MOVE, at(0.10f + 0.78f * step / 30), y, 0))
    }
    inst.sendPointerSync(android.view.MotionEvent.obtain(down, android.os.SystemClock.uptimeMillis(), android.view.MotionEvent.ACTION_UP, at(0.88f), y, 0))
    val held = android.os.SystemClock.uptimeMillis() - started
    Device.waitOff("the release's brightness") { brightnesses().lastOrNull() == 88 }
    waitFor("the light's calls answered") { frame?.homeCalls == 0 }
    val sent = brightnesses().drop(before)
    // At most one every 250 ms while held, plus the first and the release, one at a time, so in order.
    assertTrue("a ${held} ms drag sends a few levels, not one per move: $sent", sent.size in 2..(held / 250 + 2).toInt())
    assertEquals(sent.sorted(), sent)
    assertEquals(88, sent.last())
    // The drag stayed on the slider: the tabs didn't swipe.
    assertTrue(onMain { text("House")?.isSelected == true })
  }

  @Test
  fun swipesPagesThenTabs() {
    wake()
    val page = { id: String, kind: String, entity: String -> JSONArray(listOf(card(id, "entity", 0, 1, 4, 2, entity))) }
    Fake.layout(
      JSONObject().put("scale", "standard").put(
        "tabs",
        JSONArray(
          listOf(
            JSONObject().put("id", "home").put("title", "House").put("areaChips", false)
              .put("pages", JSONArray(listOf(JSONObject().put("cards", page("a", "entity", "light.office_lights_template")), JSONObject().put("cards", page("b", "entity", "cover.pigs_desk"))))),
            tab("tab-1", "Day", card("needs", "needs", 0, 1, 8, 9)),
          ),
        ),
      ),
    )
    fun dots() = Device.views(Device.rootView()).filter { it.isShown && it.contentDescription?.startsWith("Page ") == true }.toList()
    fun onScreen(label: String) = Device.described(label)?.let { view ->
      val at = IntArray(2).also(view::getLocationOnScreen)
      at[0] >= 0 && at[0] < (Device.rootView()?.width ?: 1280)
    } == true
    waitFor("two dots, the first lit") { dots().size == 2 && dots()[0].isSelected && text("House")?.isSelected == true }
    waitFor("the light on screen") { onScreen("Office lights brightness") }
    Device.swipe(1000f, 300f, 500f)
    waitFor("the second page") { dots().getOrNull(1)?.isSelected == true && onScreen("Pig's Desk") && text("House")?.isSelected == true }
    Device.swipe(1000f, 300f, 500f)
    waitFor("the next tab") { text("Day")?.isSelected == true }
    // Back from the next tab: the last page of the one before.
    Device.swipe(300f, 1000f, 500f)
    waitFor("back on the second page") { text("House")?.isSelected == true && dots().getOrNull(1)?.isSelected == true }
  }

  @Test
  fun packsTheHomeRoomsThermostatAndCamera() {
    wake()
    Fake.ownerLayout("standard", 2)
    waitFor("the owner's cards") { described("Pig's Desk")?.isShown == true }
    // The Home chip: the lower of the two "Home"s, as the tab is called Home too.
    Device.tap {
      Device.views(Device.rootView())
        .filter { it.isShown && it.isClickable && it.contentDescription == "Home" }
        .maxByOrNull { IntArray(2).also(it::getLocationOnScreen)[1] }
        ?.takeIf { IntArray(2).also(it::getLocationOnScreen)[1] >= 80 }
    }
    fun shown() = Device.views(Device.rootView())
      .filter { it.isShown && it.getTag(com.visor.frame.R.id.grid_card) is com.visor.frame.data.Card }
      .filter { IntArray(2).also(it::getLocationOnScreen)[0] in 0 until (Device.rootView()?.width ?: 1280) }
      .map { it.getTag(com.visor.frame.R.id.grid_card) as com.visor.frame.data.Card }
      .map { Triple(it.entity, it.x, it.y) }
      .toList()
    // Only the room's thermostat and camera, packed from the top left at their own sizes.
    waitFor("the Home room packed") { shown() == listOf(Triple("climate.thermostat", 0, 1), Triple("camera.front_door_doorbell", 6, 1)) }
  }
}
