package com.visor.frame

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.visor.frame.Device.described
import com.visor.frame.Device.tapDescribed
import com.visor.frame.Device.tapText
import com.visor.frame.Device.text
import com.visor.frame.Device.waitFor
import com.visor.frame.ui.CoverWindow
import com.visor.frame.ui.PhotosView
import java.io.File
import java.io.FileOutputStream
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The cover's, lock's and fan's screens against the fake Visor, as the web frame's
 * `home/devices.browser.ts` has them: a card's arrow opens each, and each sends what it shows.
 */
@RunWith(AndroidJUnit4::class)
class DevicesTest {
  private val cards = listOf("cover.living_blinds", "cover.study_desk", "cover.garage", "lock.front_door", "fan.bedroom", "switch.fan")

  @Before
  fun pair() {
    Fake.reset()
    // Each 5 by 2, three to a row under the header.
    val list = JSONArray()
    cards.forEachIndexed { index, entity ->
      list.put(JSONObject().put("id", entity).put("kind", "entity").put("entity", entity).put("x", index % 3 * 5).put("y", 1 + index / 3 * 2).put("w", 5).put("h", 2))
    }
    val home = JSONObject().put("id", "home").put("title", "Home").put("areaChips", false)
      .put("pages", JSONArray().put(JSONObject().put("cards", list)))
    Fake.layout(JSONObject(Fake.section("layout").toString()).put("tabs", JSONArray().put(home)))
    Device.setup(Fake.setup())
    waitFor("the photos") { Device.views(Device.rootView()).filterIsInstance<PhotosView>().any { it.alive >= 1 } }
    tapDescribed("Show today")
    waitFor("the cards") { text("Bedroom fan") != null }
  }

  /** The screen as it is, drawn from its views, beside the contact sheets that tools/device-test.sh pulls. */
  private fun shoot(name: String) {
    val context = InstrumentationRegistry.getInstrumentation().targetContext
    val file = File(context.getExternalFilesDir(null), "screen-$name.png")
    Device.onMain {
      val root = Device.rootView() ?: return@onMain
      val bitmap = Bitmap.createBitmap(root.width, root.height, Bitmap.Config.ARGB_8888)
      root.draw(Canvas(bitmap))
      FileOutputStream(file).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
    Device.shell("mkdir -p /sdcard/Download/visor-contact-sheets")
    Device.shell("cp ${file.absolutePath} /sdcard/Download/visor-contact-sheets/")
  }

  /** Waits for `condition` on the calls sent, saying which were sent if they never are. */
  private fun waitForCalls(what: String, condition: (List<JSONObject>) -> Boolean) {
    // Off the main thread, which can't reach the fake Visor.
    runCatching { Device.waitOff(what) { condition(homeCalls()) } }.onFailure { throw AssertionError("${it.message}; sent: ${homeCalls()}") }
  }

  private fun homeCalls() = (0 until Fake.calls().length()).map { Fake.calls().getJSONObject(it) }
    .filter { it.getString("path") == "/home/call" }
    .map { it.getJSONObject("body") }

  @Test
  fun onlyTheDevicesThatDoMoreThanTheirCardOpenAScreen() {
    // A screen for the blinds, the lock and the fan; a sheet for the garage door, which asks first,
    // and the switch, as Entities.hasSheet has them. Only the desk does nothing more than its card.
    for (name in listOf("Living room blinds", "Front door", "Bedroom fan", "Garage door", "Ceiling fan")) {
      waitFor("$name's arrow") { described("$name settings") != null }
    }
    assertNull(Device.onMain { described("Study Desk settings") })
    waitFor("the fan's speed") { text("Speed 2 of 4") != null }
    shoot("cards")
    tapDescribed("Speed 4")
    waitFor("the fan at its top speed") { text("Speed 4 of 4") != null }
    waitForCalls("the speed sent") { it.size == 1 }
    assertEquals(100, homeCalls().last().getJSONObject("data").getInt("percentage"))
  }

  @Test
  fun aCoversWindowIsItsSlider() {
    tapDescribed("Living room blinds settings")
    waitFor("the cover's screen") { text("Living room, Open") != null && text("Tilt") != null }
    shoot("cover")
    val window = Device.find<CoverWindow>() ?: error("No window")
    val at = IntArray(2).also { window.getLocationOnScreen(it) }
    Device.drag(at[0] + window.width / 2f, at[1] + window.height / 2f, at[0] + window.width / 2f, at[1] + window.height * 0.3f)
    waitForCalls("the move sent") { calls -> calls.any { it.getString("service") == "set_cover_position" } }
    assertEquals(70, homeCalls().last().getJSONObject("data").getInt("position"))
    tapText("25%")
    waitForCalls("the second move sent") { it.size == 2 }
    assertEquals(25, homeCalls().last().getJSONObject("data").getInt("position"))
  }

  @Test
  fun unlockingAsksFirstAndLockingNever() {
    tapDescribed("Front door settings")
    waitFor("the lock's screen, its door and battery") { text("Unlocking asks first.") != null && text("Closed") != null && text("82%") != null }
    shoot("lock")
    tapDescribed("Unlock Front door")
    waitFor("the question") { text("Unlock Front door?") != null }
    tapDescribed("Unlock")
    waitFor("the door unlocked") { text("Unlocked") != null && described("Lock Front door") != null }
    tapDescribed("Lock Front door")
    waitFor("the door locked, without a question") { text("Locked") != null }
    assertNull(Device.onMain { text("Lock Front door?") })
    assertEquals(listOf("unlock", "unlock", "lock"), homeCalls().map { it.getString("service") })
  }

  @Test
  fun aFanShowsOnlyWhatItReports() {
    tapDescribed("Bedroom fan settings")
    waitFor("the fan's screen") { text("Direction") != null && text("Forward, summer") != null && text("50%") != null }
    shoot("fan")
    tapText("3")
    waitFor("the fan at speed 3") { text("75%") != null }
    tapDescribed("Oscillate")
    tapText("Reverse, winter")
    tapText("Sleep")
    waitForCalls("every call sent") { it.size == 4 }
    assertEquals(listOf("set_percentage", "oscillate", "set_direction", "set_preset_mode"), homeCalls().map { it.getString("service") })
    assertEquals(false, homeCalls()[1].getJSONObject("data").getBoolean("oscillating"))
  }
}
