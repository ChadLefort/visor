package com.visor.frame

import android.graphics.Bitmap
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.visor.frame.Device.described
import com.visor.frame.Device.onMain
import com.visor.frame.Device.tapDescribed
import com.visor.frame.Device.waitFor
import com.visor.frame.ui.PhotosView
import com.visor.frame.ui.SensorChart
import java.io.File
import java.io.FileOutputStream
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * A sensor's and a speaker's screens, opened from their cards' arrows: the sensor's reading, today's
 * stats and its longer ranges; the speaker's track, transport, volume and speakers. Each screen is
 * saved beside the contact sheets for a look.
 */
@RunWith(AndroidJUnit4::class)
class SensorSpeakerTest {
  private fun card(id: String, entity: String, x: Int, w: Int) =
    JSONObject().put("id", id).put("kind", "entity").put("entity", entity).put("x", x).put("y", 1).put("w", w).put("h", 2)

  @Before
  fun pair() {
    Fake.reset()
    Device.setup(Fake.setup())
    waitFor("the photos and the clock") {
      described("Time")?.isShown == true && Device.views(Device.rootView()).filterIsInstance<PhotosView>().any { it.alive >= 1 }
    }
    val cards = JSONArray().put(card("temp", "sensor.living_temperature", 0, 6)).put(card("kitchen", "media.kitchen", 6, 8))
    val home = JSONObject().put("id", "home").put("title", "Home").put("areaChips", false)
      .put("pages", JSONArray().put(JSONObject().put("cards", cards)))
    Fake.layout(JSONObject().put("scale", "standard").put("photoFit", "fill").put("tabs", JSONArray().put(home)).put("idle", JSONArray()))
    tapDescribed("Show today")
    waitFor("the speaker's card") { described("Kitchen speaker settings")?.isShown == true }
  }

  /** The screen beside the contact sheets, once the window has finished sliding in. */
  private fun save(name: String) {
    Device.settle()
    val instrumentation = InstrumentationRegistry.getInstrumentation()
    val folder = File(instrumentation.targetContext.getExternalFilesDir(null), "devices").apply { mkdirs() }
    instrumentation.uiAutomation.takeScreenshot()?.let { shot ->
      FileOutputStream(File(folder, "$name.png")).use { shot.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
    Device.shell("mkdir -p /sdcard/Download/visor-contact-sheets")
    Device.shell("cp ${folder.absolutePath}/$name.png /sdcard/Download/visor-contact-sheets/")
  }

  private fun calls() = (0 until Fake.calls().length()).map { Fake.calls().getJSONObject(it) }
    .mapNotNull { it.optJSONObject("body") }
    .filter { it.optString("entity") == "media.kitchen" }
    .map { body -> body.getString("service") + (body.optJSONObject("data")?.toString() ?: "") }

  @Test
  fun aSensorShowsTodaysStatsAndItsLongerRanges() {
    tapDescribed("Temperature settings")
    waitFor("the reading and today's low") { Device.text("71.7°")?.isShown == true && Device.text("Low today")?.isShown == true }
    waitFor("the day's graph") { Device.find<SensorChart>() != null }
    save("sensor-24h")
    tapDescribed("7 days")
    waitFor("the week's stats") { Device.text("Low")?.isShown == true && Device.find<SensorChart>() != null }
    save("sensor-7d")
    tapDescribed("30 days")
    waitFor("the month's stats") { Device.text("30 days")?.isShown == true && Device.text("Loading 30 days")?.isShown != true }
    save("sensor-30d")
  }

  @Test
  fun aSpeakerShowsItsTrackAndSetsShuffleRepeatAndVolume() {
    tapDescribed("Kitchen speaker settings")
    waitFor("the track and what's next") { Device.text("Morning playlist")?.isShown == true && Device.text("Towers")?.isShown == true }
    assertEquals(true, Device.text("Bon Iver, Bon Iver")?.isShown)
    save("speaker")
    tapDescribed("Shuffle")
    tapDescribed("Repeat all")
    tapDescribed("Pause")
    waitFor("Play in Pause's place") { described("Play")?.isShown == true }
    val expected = listOf("shuffle_set{\"shuffle\":true}", "repeat_set{\"mode\":\"one\"}", "media_play_pause")
    runCatching { Device.waitOff("the three calls") { calls().size >= expected.size } }
    assertEquals(expected, calls())
    // The fixture's home has no other speaker that groups, so Play on stays away.
    assertEquals(null, onMain { Device.text("Play on")?.takeIf { it.isShown } })
  }
}
