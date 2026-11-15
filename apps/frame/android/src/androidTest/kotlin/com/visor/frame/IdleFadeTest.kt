package com.visor.frame

import android.os.SystemClock
import android.util.Log
import android.view.Choreographer
import android.view.View
import android.view.ViewGroup
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.visor.frame.Device.described
import com.visor.frame.Device.onMain
import com.visor.frame.Device.tapDescribed
import com.visor.frame.Device.waitFor
import com.visor.frame.ui.PhotosView
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Going from the dashboard to the photos and back, sampled every frame from the views' own
 * visibility and opacity rather than screenshots: never a frame with neither the dashboard nor a
 * photo, the photo and its clock fading in together, the clock alone when no photo can show, and
 * a tap during the fade waking the dashboard once.
 */
@RunWith(AndroidJUnit4::class)
class IdleFadeTest {
  @Before
  fun pair() {
    Fake.reset()
    Device.setup(Fake.setup())
    waitFor("the photos and the clock") {
      described("Time")?.isShown == true && photos().any { it.alive >= 1 }
    }
  }

  /** One frame: each screen's opacity (0 while hidden), whether a photo shows and whether the clock does. */
  private data class Frame(val at: Long, val dashboard: Float, val idle: Float, val photo: Boolean, val clock: Boolean) {
    /** The dashboard whole, or the photos whole with a photo up. */
    val covered get() = dashboard == 1f || (idle == 1f && photo)
  }

  /** Records a frame on every vsync until stopped. */
  private class Sampler(private val sample: () -> Frame?) : Choreographer.FrameCallback {
    val frames = mutableListOf<Frame>()
    var on = true

    override fun doFrame(frameTimeNanos: Long) {
      sample()?.let(frames::add)
      if (on) Choreographer.getInstance().postFrameCallback(this)
    }
  }

  private fun photos() = Device.views(Device.rootView()).filterIsInstance<PhotosView>()

  private fun root(): ViewGroup? = Device.activity?.nativeFrame?.root

  private fun children(group: ViewGroup) = (0 until group.childCount).map(group::getChildAt)

  private fun idleView(): View? = root()?.let(::children)?.firstOrNull { it.contentDescription == "Show today" }

  private fun dashboardView(): View? = root()?.let(::children)?.firstOrNull { child ->
    Device.views(child).any { it.contentDescription == "Back to photos" }
  }

  private fun opacity(view: View?) = if (view != null && view.visibility == View.VISIBLE) view.alpha else 0f

  private fun sample(): Frame? {
    val idle = idleView() ?: return null
    val photo = Device.views(idle).filterIsInstance<PhotosView>().any { view ->
      view.visibility == View.VISIBLE && children(view).any { it.visibility == View.VISIBLE }
    }
    // The clock drawn as part of the idle screen: shown and whole up to it, whatever the screen's own opacity.
    val time = Device.views(idle).firstOrNull { it.contentDescription == "Time" }
    val clock = time != null && generateSequence(time) { it.parent as? View }.takeWhile { it !== idle }.all { it.visibility == View.VISIBLE && it.alpha == 1f }
    return Frame(SystemClock.uptimeMillis(), opacity(dashboardView()), opacity(idle), photo, clock)
  }

  /** Samples every frame while `during` runs, then until `until` holds and 300 ms after. */
  private fun sampled(what: String, until: () -> Boolean, during: () -> Unit): List<Frame> {
    val sampler = Sampler(::sample)
    onMain { Choreographer.getInstance().postFrameCallback(sampler) }
    during()
    waitFor(what, condition = until)
    SystemClock.sleep(300)
    onMain { sampler.on = false }
    return onMain { sampler.frames.toList() }
  }

  /** How long frames that aren't covered stayed on screen, each to the next frame. */
  private fun bareMs(frames: List<Frame>) = frames.zipWithNext().filter { !it.first.covered }.sumOf { it.second.at - it.first.at }

  /** A line for the log, `adb logcat -s VisorFrameTest`: what the transition did, frame by frame. */
  private fun report(name: String, start: Long, frames: List<Frame>) {
    val firstIn = frames.firstOrNull { it.idle > 0f && it.photo }?.at?.minus(start)
    val whole = frames.firstOrNull { it.idle == 1f && it.dashboard == 0f }?.at?.minus(start)
    val dashboardGone = frames.firstOrNull { it.dashboard == 0f }?.at?.minus(start)
    val partial = frames.count { it.idle > 0f && it.idle < 1f }
    Log.i(
      "VisorFrameTest",
      "$name: ${frames.size} frames, bare ${bareMs(frames)} ms in ${frames.count { !it.covered }} frames, " +
        "photo in at $firstIn ms, dashboard gone at $dashboardGone ms, idle whole at $whole ms, $partial frames part faded",
    )
  }

  private fun wake() {
    tapDescribed("Show today")
    waitFor("the dashboard whole, the photos under it let go") {
      opacity(dashboardView()) == 1f && opacity(idleView()) == 0f
    }
  }

  private fun idleWhole() = opacity(idleView()) == 1f && opacity(dashboardView()) == 0f

  private fun photoUp() = sample()?.photo == true

  private fun photosOf(vararg ids: String) =
    Fake.push("photos", JSONObject().put("album", "Family").put("seconds", 120).put("photos", JSONArray(ids.map { JSONObject().put("id", it) })))

  /** Lets go of every photo the dashboard holds, as leaving the screen does, so going idle has to load one. */
  private fun dropPhotos() = onMain {
    Device.activity?.nativeFrame?.stop()
    Device.activity?.nativeFrame?.start()
  }

  @Test
  fun goesBackToThePhotosWithoutABareFrame() {
    wake()
    val kept = onMain { photos().sumOf { it.alive } }
    val start = SystemClock.uptimeMillis()
    val frames = sampled("the photo whole", { idleWhole() && photoUp() }) { tapDescribed("Back to photos") }
    report("Back to photos", start, frames)
    // The photo on screen stays while the dashboard covers it: one bitmap, the other let go.
    assertEquals("photo bitmaps held under the dashboard", 1, kept)
    assertEquals("ms with neither the dashboard nor a photo", 0L, bareMs(frames))
    assertTrue("the photos fade in over the dashboard", frames.any { it.idle > 0f && it.idle < 1f && it.dashboard == 1f })
    // The clock comes with the photo, never after it.
    assertTrue("the clock in with the photo", frames.filter { it.idle > 0f }.all { it.clock })
  }

  @Test
  fun waitsUnderTheDashboardForASlowPhoto() {
    wake()
    dropPhotos()
    // Fetched for the first time and 1.5 s in coming, as a large photo on the frame might be.
    photosOf("slow-${SystemClock.uptimeMillis()}")
    val start = SystemClock.uptimeMillis()
    val frames = sampled("the slow photo whole", { idleWhole() && photoUp() }) { tapDescribed("Back to photos") }
    report("Slow photo", start, frames)
    assertEquals("ms with neither the dashboard nor a photo", 0L, bareMs(frames))
    val firstIn = frames.first { it.idle > 0f }.at - start
    assertTrue("the dashboard waited for the photo, $firstIn ms", firstIn >= 1000)
  }

  @Test
  fun fadesToTheClockWhenNoPhotoCanShow() {
    wake()
    dropPhotos()
    // A photo Immich lost: nothing can show, so the clock does, on the theme's ground.
    photosOf("missing-${SystemClock.uptimeMillis()}")
    val start = SystemClock.uptimeMillis()
    val frames = sampled("the clock whole", ::idleWhole) { tapDescribed("Back to photos") }
    report("No photo", start, frames)
    assertTrue("no photo", frames.none { it.photo })
    // A fade, not a cut: the dashboard stays whole until the clock's screen is.
    assertTrue("the clock fades in over the dashboard", frames.any { it.idle > 0f && it.idle < 1f && it.dashboard == 1f })
    assertTrue("never part of the clock's screen over nothing", frames.none { it.idle < 1f && it.dashboard < 1f && it.idle + it.dashboard > 0f })
    assertTrue("the clock in with the ground", frames.filter { it.idle > 0f }.all { it.clock })
  }

  @Test
  fun aTapDuringTheFadeWakesTheDashboardOnce() {
    wake()
    val button = onMain {
      val view = described("Back to photos") ?: error("no Back to photos")
      IntArray(2).also(view::getLocationOnScreen).let { it[0] + view.width / 2f to it[1] + view.height / 2f }
    }
    tapDescribed("Back to photos")
    // Mid fade, a tap where Back to photos was: the photos coming in take it, and wake the dashboard.
    // Were the dashboard still tappable under them, the same tap would send it back to the photos.
    val end = SystemClock.uptimeMillis() + 5000
    while (onMain { opacity(idleView()) }.let { it <= 0.05f || it >= 0.8f } && SystemClock.uptimeMillis() < end) SystemClock.sleep(5)
    val mid = onMain { opacity(idleView()) }
    assertTrue("caught the fade at $mid", mid > 0.05f && mid < 0.8f)
    val frames = sampled("the dashboard whole again", { opacity(dashboardView()) == 1f && opacity(idleView()) == 0f }) {
      Device.tapAt(button.first, button.second)
    }
    report("Tap during the fade", 0, frames)
    assertEquals("ms with neither the dashboard nor a photo", 0L, bareMs(frames))
    // It stays on the dashboard: the tap woke it once and did nothing else.
    SystemClock.sleep(1000)
    assertTrue(onMain { opacity(dashboardView()) == 1f && opacity(idleView()) == 0f && described("Back to photos")?.isShown == true })
    Device.waitOff("Today said") { Fake.showings().lastOrNull() == "today" }
  }

  @Test
  fun wakesWithoutABareFrame() {
    val start = SystemClock.uptimeMillis()
    val frames = sampled("the dashboard whole", { opacity(dashboardView()) == 1f && opacity(idleView()) == 0f }) { tapDescribed("Show today") }
    report("Wake", start, frames)
    assertEquals("ms with neither the dashboard nor a photo", 0L, bareMs(frames))
    assertTrue("the dashboard fades in over the photo", frames.any { it.dashboard > 0f && it.dashboard < 1f && it.idle == 1f && it.photo })
  }
}
