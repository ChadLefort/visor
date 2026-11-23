package com.visor.frame

import android.widget.TextView
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.visor.frame.Device.described
import com.visor.frame.Device.onMain
import com.visor.frame.Device.shell
import com.visor.frame.Device.tapDescribed
import com.visor.frame.Device.tapText
import com.visor.frame.Device.text
import com.visor.frame.Device.waitFor
import com.visor.frame.ui.PhotosView
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The smaller kinds open as a sheet over Home: a switch with its power, a door, a scene, an alarm
 * with its keypad, a garage door and a person. Each sheet is captured to
 * /sdcard/Download/visor-sheets for a look at the real layout.
 */
@RunWith(AndroidJUnit4::class)
class SheetsTest {
  private val ids = listOf("switch.coffee", "binary_sensor.mudroom_door", "scene.movie_night", "alarm.home", "cover.garage", "person.resident")

  @Before
  fun pair() {
    Fake.reset()
    Device.setup(Fake.setup())
    waitFor("the photos and the clock") {
      described("Time")?.isShown == true && Device.views(Device.rootView()).filterIsInstance<PhotosView>().any { it.alive >= 1 }
    }
    val cards = JSONArray()
    for ((index, id) in ids.withIndex()) {
      cards.put(JSONObject().put("id", id).put("kind", "entity").put("entity", id).put("x", index % 3 * 5).put("y", 1 + index / 3 * 2).put("w", 5).put("h", 2))
    }
    val home = JSONObject().put("id", "home").put("title", "Home").put("areaChips", false).put("pages", JSONArray().put(JSONObject().put("cards", cards)))
    Fake.layout(JSONObject().put("scale", "standard").put("photoFit", "fit").put("tabs", JSONArray().put(home)).put("idle", JSONArray()))
    tapDescribed("Show today")
    waitFor("the smaller kinds' cards") { text("Coffee Maker") != null && text("Home Alarm") != null }
  }

  private fun capture(name: String) {
    Device.settle()
    shell("mkdir -p $SHOTS")
    shell("screencap -p $SHOTS/$name.png")
  }

  /** Every clickable view on screen is at least 48 px each way, as the frame's touch targets are. */
  private fun targetsFit() = onMain {
    Device.views(Device.rootView()).filter { it.isShown && it.isClickable && it.width > 0 }
      .filter { it.width < 48 || it.height < 48 }
      .map { "${it.javaClass.simpleName} ${it.contentDescription} ${it.width}x${it.height}" }
      .toList()
  }

  private fun calls(entity: String) = (0 until Fake.calls().length()).map { Fake.calls().getJSONObject(it) }
    .mapNotNull { it.optJSONObject("body") }
    .filter { it.optString("entity") == entity }
    .map { body -> body.getString("service") + (body.optJSONObject("data")?.toString() ?: "") + (if (body.has("confirm")) " confirmed" else "") }

  /** Taps the last shown view that matches: the sheet's over the card's, the question's over both. */
  private fun tapLast(match: (android.view.View) -> Boolean) = Device.tap { Device.views(Device.rootView()).lastOrNull { it.isShown && match(it) } }

  private fun close() {
    tapDescribed("Close")
    waitFor("the sheet to close") { described("Close, outside the card")?.isShown != true }
  }

  @Test
  fun aSwitchShowsItsPowerAndTogglesThere() {
    tapDescribed("Coffee Maker settings")
    // The fake's entities changed as it started, so how long ago depends on when that was.
    waitFor("the switch's sheet") { text { it.startsWith("Kitchen, on for ") } != null && text("1.2 kW") != null }
    assertEquals(emptyList<String>(), targetsFit())
    capture("switch")
    // The sheet's toggle, over the card's.
    tapLast { it.contentDescription?.toString() == "Coffee Maker power" }
    Device.waitOff("the switch's call") { calls("switch.coffee") == listOf("turn_off") }
    waitFor("the switch off") { text("Off") != null }
    close()
  }

  @Test
  fun aDoorAPersonAndASceneShowTheirState() {
    tapDescribed("Back Door settings")
    waitFor("the door's sheet") { text { it.startsWith("Outside, open for ") } != null }
    capture("door")
    close()
    tapDescribed("Chell settings")
    waitFor("the person's sheet") { text("76% battery") != null && text { it.startsWith("Home since ") } != null }
    capture("person")
    close()
    tapDescribed("Movie Night settings")
    waitFor("the scene's sheet") { text("Living room, scene, 4 devices") != null && text("Living room lights") != null }
    capture("scene")
    tapLast { (it as? TextView)?.text?.toString() == "Run" }
    Device.waitOff("the scene's call") { calls("scene.movie_night") == listOf("turn_on") }
  }

  @Test
  fun anAlarmArmsAtOnceAndDisarmsWithItsCodeAfterAsking() {
    tapDescribed("Arm away Home Alarm")
    waitFor("the alarm armed") { text("Armed away") != null }
    // Disarming wants the code, so the card opens the sheet and its keypad.
    tapDescribed("Disarm Home Alarm")
    waitFor("the keypad") { text("None yet") != null }
    for (digit in listOf("1", "2", "3", "5")) tapText(digit)
    tapDescribed("Erase a digit")
    tapText("4")
    waitFor("the code as dots") { text("••••") != null }
    assertEquals(emptyList<String>(), targetsFit())
    capture("alarm")
    tapDescribed("Disarm")
    waitFor("the question") { text("Disarm Home Alarm?") != null }
    capture("alarm-asks")
    // The question's Disarm, over the sheet's.
    tapLast { (it as? TextView)?.text?.toString() == "Disarm" }
    Device.waitOff("the alarm's calls") {
      calls("alarm.home") == listOf("alarm_arm_away", "alarm_disarm{\"code\":\"1234\"}", "alarm_disarm{\"code\":\"1234\"} confirmed")
    }
    waitFor("the alarm disarmed") { described("Arm home") != null }
  }

  @Test
  fun aGarageDoorOffersTheMoveItsStateCallsFor() {
    tapDescribed("Garage door settings")
    waitFor("the garage's sheet") { described("Open") != null && described("Close") != null }
    capture("garage")
    tapDescribed("Open")
    waitFor("the question") { text("Open Garage door?") != null }
  }

  private companion object {
    const val SHOTS = "/sdcard/Download/visor-sheets"
  }
}
