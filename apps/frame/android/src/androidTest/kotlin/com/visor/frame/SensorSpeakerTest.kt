package com.visor.frame

import android.graphics.Bitmap
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.visor.frame.Device.described
import com.visor.frame.Device.onMain
import com.visor.frame.Device.tapDescribed
import com.visor.frame.Device.waitFor
import com.visor.frame.ui.SensorChart
import java.io.File
import java.io.FileOutputStream
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class SensorSpeakerTest {
  @Before
  fun pair() {
    Device.pair()
    Fake.homeTab(listOf(Fake.entityCard("sensor.living_temperature", 0, 1, 6), Fake.entityCard("media.kitchen", 6, 1, 8)))
    tapDescribed("Show today")
    waitFor("the speaker's card") { described("Kitchen speaker settings")?.isShown == true }
  }

  private fun save(name: String) {
    Device.settle()
    val instrumentation = InstrumentationRegistry.getInstrumentation()
    val directory = File(instrumentation.targetContext.getExternalFilesDir(null), "devices").apply { mkdirs() }
    instrumentation.uiAutomation.takeScreenshot()?.let { shot ->
      FileOutputStream(File(directory, "$name.png")).use { shot.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
    Device.shell("mkdir -p /sdcard/Download/visor-contact-sheets")
    Device.shell("cp ${directory.absolutePath}/$name.png /sdcard/Download/visor-contact-sheets/")
  }

  private fun calls() = Fake.homeCalls("media.kitchen")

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
    assertEquals(null, onMain { Device.text("Play on")?.takeIf { it.isShown } })
  }
}
