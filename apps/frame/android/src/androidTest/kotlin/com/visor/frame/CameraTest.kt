package com.visor.frame

import android.view.View
import android.webkit.WebView
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.visor.frame.Device.described
import com.visor.frame.Device.onMain
import com.visor.frame.Device.tapDescribed
import com.visor.frame.Device.text
import com.visor.frame.Device.waitFor
import com.visor.frame.ui.CameraHosts
import com.visor.frame.ui.PhotosView
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The native camera host against the fake Visor and its fake relay: one WebView on Visor's camera
 * page, in a card only while its tab shows and in the doorbell's view over everything while it
 * rings. The emulator's WebView may not play the page; what's tested is where the view goes.
 */
@RunWith(AndroidJUnit4::class)
class CameraTest {
  private val door = "camera.front_door_doorbell"

  @Before
  fun pair() {
    Fake.reset()
    Device.setup(Fake.setup())
    waitFor("the photos and the clock") {
      described("Time")?.isShown == true && Device.views(Device.rootView()).filterIsInstance<PhotosView>().any { it.alive >= 1 }
    }
    val card = JSONObject().put("id", "door").put("kind", "camera").put("entity", door).put("title", "Porch")
      .put("x", 0).put("y", 1).put("w", 6).put("h", 6)
    val tab = JSONObject().put("id", "door").put("title", "Door").put("areaChips", false).put("pages", JSONArray().put(JSONObject().put("cards", JSONArray().put(card))))
    Fake.layout(JSONObject().put("scale", "standard").put("photoFit", "fit").put("tabs", JSONArray().put(tab)).put("idle", JSONArray()))
  }

  @After
  fun idle() {
    Fake.push("voice", JSONObject().put("phase", "idle").put("at", "2026-11-12T10:00:09Z"))
  }

  private fun webViews() = Device.views(Device.rootView()).filterIsInstance<WebView>().toList()

  @Test
  fun playsTheCardWhileItsTabShowsAndTheDoorbellOverThePhotos() {
    tapDescribed("Show today")
    waitFor("the camera in its card") {
      val view = webViews().singleOrNull { it.isShown } ?: return@waitFor false
      (view.parent as View).contentDescription == "Front door doorbell live"
    }
    // No fill of the slot's own: until the first frame, the page's loader draws on the card's surface.
    assertNull(onMain { (webViews().single().parent as View).background })
    // For a look at the loader on the card, pulled with the contact sheets.
    Device.shell("mkdir -p /sdcard/Download/visor-contact-sheets")
    Device.shell("screencap -p /sdcard/Download/visor-contact-sheets/camera-card-loading.png")
    val url = onMain { webViews().single().url }
    assertTrue("the embedded page: $url", url?.endsWith("/frame/camera/$door?embed=card") == true)

    // Back to the photos: the camera leaves the screen at once and stops streaming.
    tapDescribed("Back to photos")
    // This layout has no cards over the photos, so the photos' own tap target says they're back.
    waitFor("the photos again") { described("Show today")?.isShown == true }
    waitFor("no camera on screen") { webViews().none { it.isShown } && CameraHosts.host?.let { (it as com.visor.frame.camera.CameraWebHost).streaming } == false }

    // The doorbell fills the frame with the card's title, and the photos stop under it.
    Fake.ring(door)
    waitFor("the doorbell") { text("Someone’s at the front door") != null && text("Porch") != null && webViews().any { it.isShown } }
    assertEquals("the photos rest under the doorbell", false, onMain { Device.activity?.nativeFrame?.photosRunning })

    // A voice satellite in use comes first, and the doorbell is back after it.
    Fake.push("voice", JSONObject().put("phase", "listening").put("satellite", "Kitchen Voice").put("at", "2026-11-12T10:00:00Z"))
    waitFor("voice over the doorbell") { text("Someone’s at the front door") == null }
    Fake.push("voice", JSONObject().put("phase", "idle").put("at", "2026-11-12T10:00:02Z"))
    waitFor("the doorbell again") { text("Someone’s at the front door") != null }

    // A tap goes back to the photos.
    tapDescribed("Back")
    waitFor("the photos after the doorbell") { text("Someone’s at the front door") == null && described("Show today")?.isShown == true }
    waitFor("no camera on screen") { webViews().none { it.isShown } }
  }

  @Test
  fun theCardsArrowOpensTheCameraWithTodayAndTheDoorbellsSettings() {
    tapDescribed("Show today")
    tapDescribed("Porch settings")
    // The same feed as the card, in the screen's own slot.
    waitFor("the camera on its own") {
      val view = webViews().singleOrNull { it.isShown } ?: return@waitFor false
      (view.parent as View).contentDescription == "Porch live"
    }
    waitFor("today's rings and motion") { text("Someone rang") != null && text("Nothing yet today") == null }
    Device.shell("mkdir -p /sdcard/Download/visor-contact-sheets")
    Device.shell("screencap -p /sdcard/Download/visor-contact-sheets/camera-detail.png")

    // Turning the takeover off goes to Visor as the camera's ring setting.
    val fill = checkNotNull(described("Fill the frame when the doorbell rings"))
    assertTrue(onMain { fill.isSelected })
    tapDescribed("Fill the frame when the doorbell rings")
    Device.waitOff("the setting's change") { settings() == listOf("""{"ring":false}""") }
    assertTrue(onMain { !fill.isSelected })

    // Back to the tab, whose card plays again.
    tapDescribed("Back to Home")
    waitFor("the card again") {
      val view = webViews().singleOrNull { it.isShown } ?: return@waitFor false
      (view.parent as View).contentDescription == "Front door doorbell live"
    }
  }

  private fun settings() = (0 until Fake.calls().length()).map { Fake.calls().getJSONObject(it) }
    .filter { it.optString("path").endsWith("/settings") }
    .map { it.optJSONObject("body")?.toString() }
}
