package com.visor.frame

import android.graphics.Rect
import android.view.View
import android.view.WindowManager
import android.widget.ScrollView
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.visor.frame.Device.described
import com.visor.frame.Device.onMain
import com.visor.frame.Device.tapDescribed
import com.visor.frame.Device.tapText
import com.visor.frame.Device.text
import com.visor.frame.Device.waitFor
import com.visor.frame.ui.PhotosView
import com.visor.frame.ui.QuickSlider
import org.json.JSONArray
import org.json.JSONObject
import com.visor.frame.data.Key
import org.junit.Assert.assertEquals
import org.junit.After
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The quick controls on Android 6 against the fake Visor, as the web frame's `quick.browser.ts`
 * has them: the header's button, the brightness by day and at night on the window's backlight, the
 * frame's own brightness, Stay awake, the night clock now, the photos' source and order, the
 * pause and the frame's info with Reload. Timers are read where they're set, never waited out.
 */
@RunWith(AndroidJUnit4::class)
class QuickControlsTest {
  private val context get() = androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().targetContext

  @Before
  fun pair() {
    // A pause another test left would hold every photo.
    Prefs(context).paused = false
    Fake.reset()
    Device.setup(Fake.setup())
    waitFor("the photos and the clock") {
      described("Time")?.isShown == true && Device.views(Device.rootView()).filterIsInstance<PhotosView>().any { it.alive >= 1 }
    }
  }

  @After
  fun unpause() {
    Prefs(context).paused = false
  }

  private fun wake() {
    tapDescribed("Show today")
    // Whole, with the photos or the night clock it faded in over gone from under it.
    waitFor("the dashboard") { text("Needs you") != null && described("Show today")?.isShown != true }
  }

  private fun openQuick() {
    wake()
    tapDescribed("Quick controls")
    waitFor("the quick controls") { text("Quick controls")?.isShown == true }
  }

  private fun backlight() = onMain { Device.activity?.window?.attributes?.screenBrightness ?: -2f }

  private fun frame() = Device.activity?.nativeFrame ?: error("No native frame")

  private fun awakeUntil() = onMain { Device.text { it.startsWith("Awake until ") }?.text?.toString() } ?: error("Not awake")

  private fun shown(label: String) = described(label) ?: error("No $label on screen")

  private fun View.screen(): Rect {
    val at = IntArray(2).also(::getLocationOnScreen)
    return Rect(at[0], at[1], at[0] + width, at[1] + height)
  }

  /** Drags a slider from its middle to `share` of the way along it, resting before it lifts. */
  private fun drag(label: String, share: Float) {
    Device.settle()
    val track = onMain { described(label)?.screen() } ?: error("No $label slider")
    val y = track.exactCenterY()
    Device.drag(track.exactCenterX(), y, track.left + track.width() * share, y, rest = true)
  }

  private fun brightness(day: Int?, night: Int) = JSONObject().put("night", night).apply { day?.let { put("day", it) } }

  @Test
  fun opensBesideThePhotosButtonAndCloses() {
    openQuick()
    waitFor("the albums") { described("Trips, 1,208 photos") != null }
    Device.settle()
    Device.shell("mkdir -p /sdcard/Download/visor-contact-sheets")
    Device.shell("screencap -p /sdcard/Download/visor-contact-sheets/quick-controls.png")
    onMain {
      val quick = shown("Quick controls").screen()
      val photos = shown("Back to photos").screen()
      assertEquals("the same size as the photos button", photos.width() to photos.height(), quick.width() to quick.height())
      assertTrue("left of the photos button", quick.right < photos.left)
      assertTrue("lit while open", shown("Quick controls").isSelected)
      // Under the header, inside the frame.
      assertTrue((text("Quick controls")?.screen()?.top ?: 0) > 80)
      assertTrue(text("SCREEN") != null && text("PHOTOS") != null)
    }
    tapDescribed("Close quick controls")
    waitFor("the sheet closed") { text("Quick controls") == null }
    assertTrue(onMain { text("Needs you")?.isShown == true && described("Quick controls")?.isSelected == false })
  }

  @Test
  fun setsTheBacklightByDayAndPostsItWhenLetGo() {
    Fake.push("brightness", brightness(80, 5))
    waitFor("the day's backlight") { backlight() == 0.8f }
    openQuick()
    waitFor("the day's level") { text("80%") != null }
    drag("Brightness", 0.02f)
    Device.waitOff("the brightness posted") { Fake.posted("/brightness").isNotEmpty() }
    val sent = Fake.posted("/brightness").single()
    val day = sent.getInt("day")
    assertEquals(5, sent.getInt("night"))
    assertTrue("near the start: $day", day in 5..10)
    waitFor("the backlight at it") { backlight() == day / 100f && text("$day%") != null }
    // The night's level, posted whole with the day's.
    drag("Brightness at night", 1f)
    Device.waitOff("the night posted") { Fake.posted("/brightness").size == 2 }
    assertEquals(brightness(day, 40).toString(), Fake.posted("/brightness").last().toString())
  }

  @Test
  fun keepsTheFramesOwnBrightness() {
    Fake.push("brightness", brightness(50, 8))
    waitFor("the day's backlight") { backlight() == 0.5f }
    openQuick()
    tapText("Use the frame's own brightness")
    Device.waitOff("the brightness posted") { Fake.posted("/brightness").isNotEmpty() }
    assertEquals(brightness(null, 8).toString(), Fake.posted("/brightness").single().toString())
    waitFor("the system's backlight") { backlight() == WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE }
    waitFor("the slider off") { text("Frame’s own") != null && Device.find<QuickSlider>()?.isEnabled == false }
  }

  @Test
  fun showsTheNightClockNowAtTheNightLevelUntilTouched() {
    Fake.push("brightness", brightness(90, 20))
    openQuick()
    tapDescribed("Night clock now")
    waitFor("the night clock") { described("Night clock")?.isShown == true }
    waitFor("the night's backlight") { backlight() == 0.2f }
    tapDescribed("Show today")
    waitFor("the dashboard") { text("Needs you") != null && backlight() == 0.9f }
    tapDescribed("Back to photos")
    waitFor("the photos by day") { described("Time")?.isShown == true && described("Night clock")?.isShown != true }
  }

  @Test
  fun staysAwakeUntilTappedAgain() {
    Fake.layout(Fake.section("layout").put("idleAfter", 30))
    openQuick()
    waitFor("the owner's 30 seconds counting") { frame().idleAt != null }
    tapDescribed("Stay awake")
    waitFor("awake") { described("Stay awake") == null && Device.text { it.startsWith("Awake until ") } != null }
    tapDescribed("Close quick controls")
    // Touched while awake, nothing counts down to the photos.
    waitFor("the sheet closed") { text("Quick controls") == null }
    assertNull(onMain { frame().idleAt })
    tapDescribed("Quick controls")
    tapDescribed(awakeUntil())
    waitFor("awake no more") { described("Stay awake") != null }
    // Ended, the owner's 30 seconds start again from now.
    val left = onMain { frame().idleAt?.minus(System.currentTimeMillis()) } ?: error("Nothing counts down")
    assertTrue("30 seconds from now: $left", left in 20_000L..30_000L)
  }

  @Test
  fun endingStayAwakeAtNightWaitsBeforeTheNightClock() {
    Fake.push("night", JSONObject().put("start", "00:00").put("end", "23:59"))
    waitFor("the night clock") { described("Night clock")?.isShown == true }
    openQuick()
    tapDescribed("Stay awake")
    waitFor("awake") { Device.text { it.startsWith("Awake until ") } != null }
    tapDescribed(awakeUntil())
    waitFor("awake no more") { described("Stay awake") != null }
    // Still the dashboard and its sheet, with the wait started over: a minute, as Never is at night.
    onMain {
      assertTrue(text("Quick controls")?.isShown == true && described("Night clock")?.isShown != true)
      val left = frame().idleAt?.minus(System.currentTimeMillis()) ?: error("Nothing counts down")
      assertTrue("a minute from now: $left", left in 50_000L..60_000L)
    }
  }

  @Test
  fun theGearTogglesTheSheetAndATabClosesIt() {
    openQuick()
    tapDescribed("Quick controls")
    waitFor("the sheet closed") { text("Quick controls") == null && described("Quick controls")?.isSelected == false }
    tapDescribed("Quick controls")
    waitFor("the sheet open again") { text("Quick controls")?.isShown == true }
    tapText("Home")
    waitFor("Home, with the sheet closed") {
      text("Quick controls") == null && text("Porch light") != null && described("Quick controls")?.isSelected == false
    }
  }

  @Test
  fun goesBackToVisorsBrightnessWhenRefused() {
    Fake.push("brightness", brightness(50, 8))
    waitFor("the day's backlight") { backlight() == 0.5f }
    openQuick()
    Fake.failNext("/brightness")
    tapText("Use the frame's own brightness")
    waitFor("the notice") { text("Couldn't change the brightness. It stays as it was.") != null }
    waitFor("Visor's level back") { backlight() == 0.5f && text("50%") != null }
  }

  @Test
  fun choosesTheSourceAndOrderInAListThatScrolls() {
    openQuick()
    waitFor("the albums") { described("Recent photos, Your last 120") != null && described("Trips, 1,208 photos") != null }
    onMain {
      val list = Device.views(Device.rootView()).filterIsInstance<ScrollView>().first { it.isShown }
      assertTrue("the list scrolls", list.getChildAt(0).height > list.height)
      assertTrue("Family is chosen", shown("Family, 412 photos").isSelected)
    }
    tapDescribed("Recent photos, Your last 120")
    Device.waitOff("the source posted") { Fake.posted("/photo-source").isNotEmpty() }
    assertEquals("""{"source":{"kind":"recent"}}""", Fake.posted("/photo-source").single().toString())
    waitFor("Recent photos chosen") { described("Recent photos, Your last 120")?.isSelected == true }
    tapText("Shuffled")
    Device.waitOff("the order posted") { Fake.posted("/photo-source").size == 2 }
    assertEquals("""{"order":"shuffle"}""", Fake.posted("/photo-source").last().toString())
  }

  @Test
  fun readsTheChoicesAgainAfterARefusedOneKeepingAPickMadeMeanwhile() {
    openQuick()
    waitFor("Family chosen") { described("Family, 412 photos")?.isSelected == true }
    // The source is refused while the order, picked before its answer, goes through.
    Fake.delay(1500)
    Fake.failNext("/photo-source")
    tapDescribed("Recent photos, Your last 120")
    tapText("Shuffled")
    waitFor("the notice") { text("Couldn't change the photos. They stay as they were.") != null }
    waitFor("Family again, still shuffled") {
      described("Family, 412 photos")?.isSelected == true &&
        described("Recent photos, Your last 120")?.isSelected == false &&
        text("Shuffled")?.isSelected == true
    }
  }

  @Test
  fun saysToConnectImmichWithoutIt() {
    Fake.photoChoices(JSONObject().put("connected", false).put("order", "album").put("albums", JSONArray()))
    openQuick()
    waitFor("the way to connect it") { Device.text { it.startsWith("Connect Immich in Visor") } != null }
    assertTrue(onMain { text("Shuffled") == null && described("Pause slideshow")?.isShown == true })
  }

  @Test
  fun pausesTheSlideshowAndRemembersIt() {
    openQuick()
    tapDescribed("Pause slideshow")
    tapDescribed("Back to photos")
    val photos = { Device.views(Device.rootView()).filterIsInstance<PhotosView>() }
    waitFor("a photo in, with no next one due") {
      frame().photosRunning && photos().any { it.alive >= 1 } && photos().none { it.busy || it.fading }
    }
    assertFalse(onMain { frame().photoDue })
    assertTrue("remembered", Prefs(context).paused)
    // Unpaused, the next one is due again.
    onMain { frame().store.set(Key.PAUSED, false) }
    waitFor("the next photo due") { frame().photoDue }
  }

  @Test
  fun saysWhereItsConnectedAndReloads() {
    openQuick()
    val version = context.packageManager.getPackageInfo(context.packageName, 0).versionName
    waitFor("the frame's info") {
      text("Connected to Visor on 127.0.0.1:5180") != null && text("App $version · Updated just now") != null
    }
    val before = Device.activity
    tapText("Reload")
    waitFor("a new activity on the photos") { Device.activity.let { it != null && it !== before } && described("Time")?.isShown == true }
  }
}
