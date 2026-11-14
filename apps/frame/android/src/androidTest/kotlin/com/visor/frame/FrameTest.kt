package com.visor.frame

import android.graphics.drawable.ColorDrawable
import android.view.WindowManager
import android.widget.TextView
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.visor.frame.Device.described
import com.visor.frame.Device.onMain
import com.visor.frame.Device.tapDescribed
import com.visor.frame.Device.tapText
import com.visor.frame.Device.text
import com.visor.frame.Device.waitFor
import com.visor.frame.theme.Tokens
import com.visor.frame.ui.CardGrid
import com.visor.frame.ui.PhotosView
import com.visor.frame.ui.SentinelView
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The native frame on Android 6 against the fake Visor (`tools/fake-visor.fixture.ts`) through
 * `adb reverse`: pairing, idle to active and back, Home's optimistic toggle and its rollback, the
 * lock's question, the voice phases, the theme, Weather, night and reconnecting.
 */
@RunWith(AndroidJUnit4::class)
class FrameTest {
  @Before
  fun pair() {
    Fake.reset()
    Device.setup(Fake.setup())
    waitFor("the photos and the clock") {
      described("Time")?.isShown == true && Device.views(Device.rootView()).filterIsInstance<PhotosView>().any { it.alive >= 1 }
    }
  }

  @After
  fun native() {
    onMain { Device.activity?.useWeb(false) }
  }

  private fun wake() {
    tapDescribed("Show today")
    waitFor("the dashboard") { text("Needs you") != null }
  }

  @Test
  fun pairsWithASetupCodeAndRefusesABadOne() {
    assertEquals(1, Fake.streams())
    assertNotNull(onMain { text("Standup") })
    Fake.reset()
    Device.setup(Fake.setup("not-the-fixture-code-0001"))
    waitFor("the refusal") { text { it.startsWith("This setup code didn't work") } != null }
  }

  @Test
  fun wakesOnATapAndGoesBackToThePhotos() {
    wake()
    waitFor("today's next event") { text("Next up") != null && text("Standup") != null }
    // The photos let their memory go while the dashboard covers them.
    waitFor("the photos dropped") { Device.views(Device.rootView()).filterIsInstance<PhotosView>().all { it.alive == 0 } }
    tapDescribed("Back to photos")
    waitFor("the photos again") { described("Time")?.isShown == true }
    wake()
    // Leaving the screen and coming back (Android's settings, a power cycle) keeps the minute going.
    onMain {
      Device.activity?.nativeFrame?.stop()
      Device.activity?.nativeFrame?.start()
    }
    // A minute without a touch goes back by itself, and the photos start again.
    waitFor("the photos after a minute", timeoutMs = com.visor.frame.logic.IdleAfter.DEFAULT * 1000L + 10_000) {
      described("Time")?.isShown == true && Device.views(Device.rootView()).filterIsInstance<PhotosView>().any { it.alive >= 1 }
    }
  }

  @Test
  fun aLightFlipsAtOnceAndComesBackWhenHomeAssistantRefuses() {
    wake()
    tapText("Home")
    waitFor("the porch light") { text("Porch light") != null }
    Fake.delay(1500)
    Fake.failNext("/home/call")
    // The light's switch flips it, as its icon does.
    tapDescribed("Porch light power")
    // Ahead of Visor's answer, the switch already says on.
    waitFor("the switch on at once", timeoutMs = 1000) { described("Porch light power")?.isSelected == true }
    waitFor("the switch back off with a notice") {
      described("Porch light power")?.isSelected == false && text { it == "Couldn't change Porch light. It stays as it was." } != null
    }
    assertEquals("off", porch())
    Fake.delay(0)
    tapDescribed("Turn Porch light on")
    // The call reaches the fake Visor, which turns the light on and streams it back.
    Device.waitOff("Visor to take the call") { porch() == "on" }
    waitFor("the switch on, from Visor's own home section") {
      described("Porch light power")?.isSelected == true && text("On") != null
    }
  }

  private fun porch(): String {
    val entities = Fake.section("home").getJSONArray("entities")
    return (0 until entities.length()).map { entities.getJSONObject(it) }.first { it.getString("id") == "light.porch" }.getString("state")
  }

  @Test
  fun theLockAsksFirst() {
    wake()
    tapText("Home")
    tapDescribed("Unlock Front door")
    waitFor("the question") { text("Unlock Front door?") != null }
    tapText("Cancel")
    waitFor("the question gone") { text("Unlock Front door?") == null }
    tapDescribed("Unlock Front door")
    waitFor("the question again") { text("Unlock Front door?") != null }
    tapDescribed("Unlock")
    waitFor("the door unlocked") { text("Unlocked") != null }
    val confirmed = (0 until Fake.calls().length()).map { Fake.calls().getJSONObject(it) }.filter { it.getString("path") == "/home/call" }
    assertEquals(3, confirmed.size)
    assertEquals("confirm-lock.front_door-unlock", confirmed.last().getJSONObject("body").getString("confirm"))
  }

  private fun voice(phase: String, at: String, reply: String? = null) = Fake.push(
    "voice",
    JSONObject().put("phase", phase).put("satellite", "Kitchen Voice").put("heard", "What's on tomorrow").put("at", at).apply {
      if (reply != null) put("reply", reply)
    },
  )

  @Test
  fun followsTheVoicePhases() {
    voice("listening", "2026-11-12T10:00:00Z")
    waitFor("Sentinel listening, docked") { described("Visor is listening, Kitchen Voice") != null }
    voice("thinking", "2026-11-12T10:00:02Z")
    waitFor("Sentinel thinking") { described("Visor is thinking, Kitchen Voice") != null && text("Thinking") != null }
    // The scan: the pupil steps whole pixels left and right.
    val seen = HashSet<Int>()
    if (!reducedMotion()) waitFor("the pupil to move") {
      Device.views(Device.rootView()).filterIsInstance<SentinelView>().filter { it.isShown }.forEach { seen += it.pupilX }
      seen.size > 2
    }
    voice("speaking", "2026-11-12T10:00:04Z", "Two things tomorrow.")
    waitFor("the reply") { described("Visor is speaking, Kitchen Voice") != null && text("Two things tomorrow.") != null }
    voice("idle", "2026-11-12T10:00:06Z", "Two things tomorrow.")
    waitFor("the reply lingering") { described("Visor answered, Kitchen Voice") != null }
    waitFor("the reply gone", timeoutMs = 12_000) { described("Visor answered, Kitchen Voice") == null }
    // Over the dashboard, it's full screen.
    wake()
    voice("listening", "2026-11-12T10:01:00Z")
    waitFor("full screen") { described("Visor is listening, Kitchen Voice") != null && described("Close")?.width == 56 * densityPx() }
  }

  private fun densityPx() = onMain { Device.activity?.resources?.displayMetrics?.density?.toInt() ?: 1 }

  private fun reducedMotion() = android.provider.Settings.Global.getFloat(
    Device.activity?.contentResolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f,
  ) == 0f

  @Test
  fun followsVisorsTheme() {
    val oneDark = Tokens.DEFAULT["text"]
    assertEquals(oneDark, onMain { (described("Time") as TextView).currentTextColor })
    Fake.theme("github-light")
    val light = Tokens.parse(Fake.section("theme").getJSONObject("tokens").getString("text")) ?: 0
    waitFor("the light theme's text") { (described("Time") as TextView).currentTextColor == light }
    wake()
    val background = Tokens.parse(Fake.section("theme").getJSONObject("tokens").getString("bg")) ?: 0
    waitFor("the dashboard in the light theme") {
      Device.views(Device.rootView()).any { it.isShown && (it.background as? ColorDrawable)?.color == background }
    }
    Fake.theme("one-dark")
    waitFor("One Dark again") { text("Needs you")?.currentTextColor == Tokens.DEFAULT["muted"] }
  }

  @Test
  fun showsTheWeather() {
    wake()
    tapText("Weather")
    waitFor("the weather tab") { text("Next 12 hours") != null && text("7 days") != null }
    waitFor("now, its details and the rain") {
      text("Partly cloudy") != null && text("8 mph NW") != null && text("62%") != null && text("2, low") != null &&
        text { it.startsWith("Rain likely from ") } != null && text("Today") != null
    }
  }

  @Test
  fun fitsFewerHoursOnTheNarrowerCellsUnderAreaChips() {
    // A 7-wide hourly card fits 9 hours on 80 px cells but 8 on the 79 px cells under the chips.
    val cards = org.json.JSONArray()
      .put(JSONObject("{\"id\":\"hours\",\"kind\":\"weather-hourly\",\"x\":0,\"y\":1,\"w\":7,\"h\":4}"))
      .put(JSONObject("{\"id\":\"porch\",\"kind\":\"entity\",\"entity\":\"light.porch\",\"x\":7,\"y\":1,\"w\":3,\"h\":2}"))
    val layout = { chips: Boolean ->
      val tab = JSONObject().put("id", "outside").put("title", "Outside").put("areaChips", chips)
        .put("pages", org.json.JSONArray().put(JSONObject().put("cards", cards)))
      Fake.layout(JSONObject().put("scale", "standard").put("photoFit", "fit").put("idle", org.json.JSONArray()).put("tabs", org.json.JSONArray().put(tab)))
    }
    layout(true)
    waitFor("the photos") { described("Show today") != null }
    tapDescribed("Show today")
    waitFor("the chips and 8 hours") { text("All") != null && text("Next 8 hours")?.isShown == true }
    layout(false)
    waitFor("9 hours without the chips") { text("All") == null && text("Next 9 hours")?.isShown == true }
  }

  @Test
  fun showsTheServersAndOpensOne() {
    // A Servers tab as Chad's canvas has it: two systems and the busiest containers.
    val cards = org.json.JSONArray()
      .put(JSONObject("{\"id\":\"atlas\",\"kind\":\"server\",\"system\":\"atlas\",\"x\":0,\"y\":1,\"w\":5,\"h\":4}"))
      .put(JSONObject("{\"id\":\"corezero\",\"kind\":\"server\",\"system\":\"corezero\",\"x\":5,\"y\":1,\"w\":5,\"h\":4}"))
      .put(JSONObject("{\"id\":\"busy\",\"kind\":\"containers\",\"x\":10,\"y\":1,\"w\":5,\"h\":4}"))
    val tab = JSONObject().put("id", "servers").put("title", "Servers").put("areaChips", false)
      .put("pages", org.json.JSONArray().put(JSONObject().put("cards", cards)))
    Fake.layout(JSONObject().put("scale", "standard").put("photoFit", "fit").put("idle", org.json.JSONArray()).put("tabs", org.json.JSONArray().put(tab)))
    // Its own tab rather than Today, which wake() waits for.
    waitFor("the photos") { described("Show today") != null }
    tapDescribed("Show today")
    waitFor("the server cards") { described("atlas, Up 12 days") != null && described("Core-Zero, Down") != null }
    waitFor("the busiest containers") { text("Busiest containers") != null && text("immich-machine-learning") != null }
    tapDescribed("atlas, Up 12 days")
    waitFor("atlas's last hour") { text("Disk I/O") != null && text("205 of 254 GB") != null && text { it.startsWith("Received ") } != null }
    tapDescribed("Back to Servers")
    waitFor("the tab again") { described("atlas, Up 12 days")?.isShown == true }
  }

  @Test
  fun centersATabsCardsWhenAsked() {
    // Three cards, 15 columns by 4 rows of 16 by 9: centered, half a column right and 2.5 rows down.
    val cards = org.json.JSONArray()
      .put(JSONObject("{\"id\":\"atlas\",\"kind\":\"server\",\"system\":\"atlas\",\"x\":0,\"y\":1,\"w\":5,\"h\":4}"))
      .put(JSONObject("{\"id\":\"corezero\",\"kind\":\"server\",\"system\":\"corezero\",\"x\":5,\"y\":1,\"w\":5,\"h\":4}"))
      .put(JSONObject("{\"id\":\"busy\",\"kind\":\"containers\",\"x\":10,\"y\":1,\"w\":5,\"h\":4}"))
    val layout = { center: Boolean ->
      val tab = JSONObject().put("id", "servers").put("title", "Servers").put("areaChips", false).put("center", center)
        .put("pages", org.json.JSONArray().put(JSONObject().put("cards", cards)))
      Fake.layout(JSONObject().put("scale", "standard").put("photoFit", "fit").put("idle", org.json.JSONArray()).put("tabs", org.json.JSONArray().put(tab)))
    }
    val atlas = "atlas, Up 12 days"
    val at = { onMain { described(atlas)?.let { view -> IntArray(2).also(view::getLocationOnScreen).toList() } } }
    layout(false)
    waitFor("the photos") { described("Show today") != null }
    tapDescribed("Show today")
    waitFor("the server cards") { described(atlas)?.isShown == true }
    val before = at() ?: error("no atlas card")
    layout(true)
    waitFor("the cards centered") { at()?.let { it != before } == true }
    val after = at() ?: error("no atlas card")
    // Atlas and Core-Zero stand 5 cells apart; the grid is 16 cells and one gap across, 9 and one down.
    val (cellW, cellH) = onMain {
      val grid = generateSequence(described(atlas)?.parent) { it.parent }.filterIsInstance<CardGrid>().first()
      val cellW = (grid.getChildAt(1).left - grid.getChildAt(0).left) / 5f
      val gap = grid.width - cellW * 16
      cellW to (grid.height - gap) / 9f
    }
    assertEquals(cellW / 2, (after[0] - before[0]).toFloat(), 2f)
    assertEquals(cellH * 2.5f, (after[1] - before[1]).toFloat(), 2f)
    Device.settle()
    Device.shell("mkdir -p /sdcard/Download/visor-contact-sheets")
    Device.shell("screencap -p /sdcard/Download/visor-contact-sheets/centered-tab.png")
  }

  @Test
  fun docksTheVoicePanelOnTheCardsLook() {
    val photos = { Device.views(Device.rootView()).filterIsInstance<PhotosView>() }
    // How opaque a view's ground is, at its middle, 0 to 255.
    val alphaOf = { view: android.view.View ->
      val bitmap = android.graphics.Bitmap.createBitmap(view.width, view.height, android.graphics.Bitmap.Config.ARGB_8888)
      view.background.draw(android.graphics.Canvas(bitmap))
      android.graphics.Color.alpha(bitmap.getPixel(view.width / 2, view.height / 2)).also { bitmap.recycle() }
    }
    val docked = { Device.views(Device.rootView()).firstOrNull { it.isShown && it.contentDescription == "Close" }?.parent as? android.view.View }
    voice("listening", "2026-11-12T10:00:00Z")
    waitFor("the docked panel") { docked()?.let { it.isLaidOut && it.width > 0 } == true }
    // As the cards always looked: the theme's background at 74%, no blur.
    waitFor("the cards' opacity") { docked()?.let(alphaOf) == Math.round(0.74f * 255) }
    assertTrue(onMain { photos().none { it.blurring } })
    Fake.layout(Fake.section("layout").put("panelOpacity", 40).put("panelBlur", 12))
    waitFor("the owner's opacity") { docked()?.let(alphaOf) == Math.round(0.4f * 255) }
    waitFor("the photo blurred under the panel alone") {
      val panel = docked() ?: return@waitFor false
      val place = photos().firstOrNull()?.panels?.singleOrNull()?.rect ?: return@waitFor false
      photos().any { it.blurring } && kotlin.math.abs(place.width() - panel.width) < 1f && kotlin.math.abs(place.height() - panel.height) < 1f
    }
    Device.settle()
    Device.shell("mkdir -p /sdcard/Download/visor-contact-sheets")
    Device.shell("screencap -p /sdcard/Download/visor-contact-sheets/voice-docked-blur.png")
  }

  @Test
  fun blursThePhotoUnderTheCardsWhenAsked() {
    val photos = { Device.views(Device.rootView()).filterIsInstance<PhotosView>() }
    assertTrue(onMain { photos().none { it.blurring } })
    Fake.layout(Fake.section("layout").put("panelOpacity", 40).put("panelBlur", 12))
    waitFor("the photo blurred under the cards") { photos().any { it.blurring } }
    Device.settle()
    Device.shell("mkdir -p /sdcard/Download/visor-contact-sheets")
    Device.shell("screencap -p /sdcard/Download/visor-contact-sheets/idle-blur.png")
    // Back to no blur, the blurred copies go with it.
    Fake.layout(Fake.section("layout").put("panelOpacity", 74).put("panelBlur", 0))
    waitFor("the photo sharp again") { photos().none { it.blurring } }
  }

  @Test
  fun nightDimsTheScreen() {
    Fake.push("night", JSONObject().put("start", "00:00").put("end", "23:59"))
    waitFor("the night clock") { described("Night clock")?.isShown == true }
    waitFor("the backlight down") { (Device.activity?.window?.attributes?.screenBrightness ?: -1f) in 0f..0.1f }
    // Nothing loads photos at night.
    assertTrue(onMain { Device.views(Device.rootView()).filterIsInstance<PhotosView>().all { it.alive == 0 } })
    Fake.push("night", JSONObject().put("start", "00:00").put("end", "00:00"))
    waitFor("the day") {
      described("Time")?.isShown == true &&
        Device.activity?.window?.attributes?.screenBrightness == WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
    }
  }

  @Test
  fun keepsTheLastDataAndReconnects() {
    Fake.refuse(true)
    Fake.drop()
    waitFor("the stale line") { text { it.startsWith("Offline, updated ") } != null }
    // What it showed stays up.
    assertNotNull(onMain { text("Standup") })
    Fake.refuse(false)
    waitFor("the stream back", timeoutMs = 20_000) { text { it.startsWith("Offline") } == null }
    val today = Fake.section("today")
    today.getJSONArray("events").getJSONObject(0).put("title", "Standup, moved")
    Fake.push("today", today)
    waitFor("a section after reconnecting") { text("Standup, moved") != null }
  }

  @Test
  fun tellsVisorItsVersionAndWhatShows() {
    // The photos once settled, then each tab the owner opens, and the photos again.
    Device.waitOff("the photos said") { Fake.showings().lastOrNull() == "idle" }
    wake()
    Device.waitOff("Today said") { Fake.showings().lastOrNull() == "today" }
    tapText("Home")
    Device.waitOff("Home said") { Fake.showings().lastOrNull() == "home" }
    // The version the build gave it: Visor's for a release, "dev" for one built by hand.
    val context = androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().targetContext
    val version = context.packageManager.getPackageInfo(context.packageName, 0).versionName
    assertEquals("the app's version on its requests", version, Fake.app())
  }

  @Test
  fun switchesVersionsFromAdb() {
    Device.shell("am start -n com.visor.frame/.Setup --ez web true")
    waitFor("the WebView") { Device.views(Device.rootView()).any { it is android.webkit.WebView } }
    Device.shell("am start -n com.visor.frame/.Setup --ez web false")
    waitFor("the native screens") { described("Time")?.isShown == true && Device.views(Device.rootView()).none { it is android.webkit.WebView } }
  }

  @Test
  fun switchesToTheWebVersionAndBack() {
    onMain { Device.activity?.useWeb(true) }
    waitFor("the WebView") { Device.views(Device.rootView()).any { it is android.webkit.WebView } }
    onMain { Device.activity?.useWeb(false) }
    waitFor("the native screens") { described("Time")?.isShown == true }
  }
}
