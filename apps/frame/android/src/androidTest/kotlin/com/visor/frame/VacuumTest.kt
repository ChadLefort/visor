package com.visor.frame

import androidx.test.ext.junit.runners.AndroidJUnit4
import com.visor.frame.Device.described
import com.visor.frame.Device.onMain
import com.visor.frame.Device.tapDescribed
import com.visor.frame.Device.tapText
import com.visor.frame.Device.text
import com.visor.frame.Device.waitFor
import com.visor.frame.theme.Tokens
import com.visor.frame.ui.PhotosView
import com.visor.frame.ui.VacuumMapView
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * A Roborock: a routine or its buttons from its card, and rooms, a drawn area, suction
 * and mode from its screen.
 */
@RunWith(AndroidJUnit4::class)
class VacuumTest {
  private val scooter = "vacuum.roborock_s8_maxv_ultra"

  private fun card(controls: Boolean = false) = JSONObject().put("id", "vac").put("kind", "entity").put("entity", scooter)
    .put("x", 0).put("y", 1).put("w", 5).put("h", 2).apply { if (controls) put("controls", true) }

  private fun showCard(card: JSONObject) {
    val home = JSONObject().put("id", "home").put("title", "Home").put("areaChips", false)
      .put("pages", JSONArray().put(JSONObject().put("cards", JSONArray().put(card))))
    Fake.layout(JSONObject().put("scale", "standard").put("photoFit", "fill").put("tabs", JSONArray().put(home)).put("idle", JSONArray()))
  }

  @Before
  fun pair() {
    Fake.reset()
    Device.setup(Fake.setup())
    waitFor("the photos and the clock") {
      described("Time")?.isShown == true && Device.views(Device.rootView()).filterIsInstance<PhotosView>().any { it.alive >= 1 }
    }
    showCard(card())
    tapDescribed("Show today")
    waitFor("Scooter's routines") { described("Feeding Area")?.isShown == true }
  }

  private fun calls() = (0 until Fake.calls().length()).map { Fake.calls().getJSONObject(it) }
    .mapNotNull { it.optJSONObject("body") }
    .filter { it.optString("entity") == scooter }
    .map { body -> body.getString("service") + (body.optJSONObject("data")?.toString() ?: "") }

  @Test
  fun runsARoutineFromItsCard() {
    tapDescribed("Feeding Area")
    Device.waitOff("the routine's press") { calls() == listOf("press{\"part\":\"button.scooter_feeding_area\"}") }
  }

  @Test
  fun cleansThePickedRoomsAndSetsSuctionAndMode() {
    tapDescribed("Scooter settings")
    // Its map, the fixture home's: the rooms are picked where their names are drawn.
    waitFor("Scooter's map") { Device.find<VacuumMapView>()?.let { onMain { it.nameAt("Kitchen") } } != null }
    for (name in listOf("Kitchen", "Office")) {
      val (x, y) = checkNotNull(onMain { Device.find<VacuumMapView>()?.nameAt(name) })
      Device.tapAt(x, y)
    }
    tapText("Clean 2 rooms")
    tapDescribed("Turbo")
    tapDescribed("Mop")
    val expected = listOf(
      "clean_area{\"areas\":[\"kitchen\",\"office\"]}",
      "set_fan_speed{\"mode\":\"turbo\"}",
      "select_option{\"mode\":\"mop\",\"part\":\"select.studio_scooter_cleaning_mode\"}",
    )
    runCatching { Device.waitOff("the three calls") { calls().size >= expected.size } }
    assertEquals(expected, calls())
  }

  @Test
  fun aCardSetToItsButtonsStartsStopsAndFindsTheRobot() {
    showCard(card(controls = true))
    waitFor("Scooter's buttons") { described("Locate Scooter")?.isShown == true }
    tapDescribed("Locate Scooter")
    tapDescribed("Start Scooter")
    waitFor("Pause in Start's place") { described("Pause Scooter")?.isShown == true }
    tapDescribed("Stop Scooter")
    runCatching { Device.waitOff("the three calls") { calls().size >= 3 } }
    assertEquals(listOf("locate", "start", "stop"), calls())
  }

  @Test
  fun aDragOnItsMapMarksAnAreaToClean() {
    tapDescribed("Scooter settings")
    waitFor("Scooter's map") { Device.find<VacuumMapView>()?.let { onMain { it.nameAt("Kitchen") } } != null }
    tapText("Draw an area")
    // The hint shown and the screen laid out again around it, so the map is where it'll be dragged.
    waitFor("the hint, laid out") {
      Device.text("Drag across the map to mark an area")?.isShown == true &&
        onMain { Device.rootView()?.isLayoutRequested == false }
    }
    // From cell (4, 3) to (14, 9) of the fixture's 40 by 23 home.
    val (fromX, fromY) = checkNotNull(onMain { Device.find<VacuumMapView>()?.screenAt(4f, 3f) })
    val (toX, toY) = checkNotNull(onMain { Device.find<VacuumMapView>()?.screenAt(14f, 9f) })
    Device.drag(fromX, fromY, toX, toY, rest = true)
    waitFor("the marked area") { Device.text("Area marked")?.isShown == true }
    tapText("Clean this area")
    runCatching { Device.waitOff("the call") { calls().isNotEmpty() } }
    val call = calls().single()
    assertEquals("clean_zone", call.substringBefore("{"))
    val zone = JSONObject(call.substring(call.indexOf("{"))).getJSONArray("zone")
    listOf(4.0, 3.0, 14.0, 9.0).forEachIndexed { i, cell -> assertEquals("zone $zone", cell, zone.getDouble(i), 0.5) }
  }

  @Test
  fun itsButtonsKeepTheirSidesWhenTheThemeChanges() {
    tapDescribed("Scooter settings")
    waitFor("Scooter's screen") { text("Upkeep") != null && text("Pick all") != null }
    fun sides() = onMain { listOf("Upkeep", "Pick all", "Clear").map { label -> checkNotNull(text(label)).let { it.paddingLeft to it.paddingRight } } }
    val before = sides()
    assertTrue("sides $before", before.all { (left, right) -> left > 0 && right > 0 })
    Fake.theme("github-light")
    val light = Tokens.parse(Fake.section("theme").getJSONObject("tokens").getString("text")) ?: 0
    waitFor("the light theme's text") { text("Upkeep")?.currentTextColor == light }
    assertEquals(before, sides())
  }

  @Test
  fun upkeepShowsItsPartsDockAndHistoryAndSetsDoNotDisturb() {
    tapDescribed("Scooter settings")
    tapText("Upkeep")
    waitFor("Scooter's upkeep") { text("Upkeep and history") != null && described("Main brush, 212 h left") != null }
    assertTrue(described("Sensors, Clean soon") != null)
    assertTrue(text("None right now") != null)
    assertTrue(text("10:00 PM to 8:00 AM") != null)
    assertTrue(text("6,240 m²") != null)
    Device.shell("mkdir -p /sdcard/Download/visor-contact-sheets")
    Device.shell("screencap -p /sdcard/Download/visor-contact-sheets/vacuum-upkeep.png")

    // Do Not Disturb goes to the vacuum's own switch.
    tapDescribed("Do Not Disturb")
    Device.waitOff("the switch's call") { calls() == listOf("turn_off{\"part\":\"switch.scooter_do_not_disturb\"}") }

    // Back goes to the vacuum's screen.
    tapDescribed("Back to Scooter")
    waitFor("Scooter's screen") { text("Upkeep") != null && text("Upkeep and history") == null }
  }
}
