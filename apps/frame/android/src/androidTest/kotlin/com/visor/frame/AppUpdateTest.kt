package com.visor.frame

import android.content.Intent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.visor.frame.Device.described
import com.visor.frame.Device.onMain
import com.visor.frame.Device.waitFor
import com.visor.frame.Device.waitOff
import com.visor.frame.update.Installer
import java.io.File
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Visor's update of the app, against the fake Visor serving test APKs: the frame says its build and
 * signer, downloads what Visor offers, refuses anything that isn't this app signed by this key or
 * isn't exactly the announced file, says on its card what happens and tells Visor each step. The
 * install itself is Android's own screen, which these tests open and cancel; they never install
 * over the app under test. `tools/update-test.sh` installs a real update on the emulator.
 */
@RunWith(AndroidJUnit4::class)
class AppUpdateTest {
  private var unknownSources: String = "0"

  @Before
  fun pair() {
    unknownSources = Device.shell("settings get secure install_non_market_apps").trim()
    Fake.reset()
    Device.setup(Fake.setup())
    waitFor("the photos and the clock") { described("Time")?.isShown == true }
    waitOff("the stream") { Fake.streams() == 1 }
  }

  @After
  fun restore() {
    Device.shell("settings put secure install_non_market_apps ${if (unknownSources == "1") 1 else 0}")
  }

  private fun card(): String? = onMain { Device.activity?.nativeFrame?.updateText }

  private fun reports(): List<JSONObject> = Fake.posted("/update")

  private fun states() = reports().map { it.getString("state") }

  private fun failedWith(reason: String) {
    waitFor("the card to say it didn't install") { card()?.contains("The update didn't install") == true }
    assertTrue(card(), card()!!.contains(reason))
    waitOff("Visor to hear it failed") { states().lastOrNull() == "failed" }
    assertTrue(reports().last().getString("reason"), reports().last().getString("reason").contains(reason))
    // Nothing is left in the cache, and the card closes with a tap.
    assertFalse(Installer.folder(InstrumentationRegistry.getInstrumentation().targetContext).listFiles()?.isNotEmpty() == true)
    Device.tapText("Close")
    waitFor("the card to close") { card() == null }
  }

  @Test
  fun saysItsBuildAndSignerOnItsConnection() {
    val (build, signer) = Fake.build()
    val context = InstrumentationRegistry.getInstrumentation().targetContext
    assertEquals(Installer.running(context).versionCode.toString(), build)
    assertEquals(Installer.running(context).signers.single(), signer)
  }

  @Test
  fun refusesAnApkSignedByAnotherKey() {
    // Visor's test APK is com.visor.frame, but signed by a key that isn't this build's.
    Fake.update("frame", 7)
    failedWith("isn't signed with the same key")
    assertEquals(listOf("downloading", "failed"), states())
  }

  @Test
  fun refusesAnotherApp() {
    Fake.update("other", 7)
    failedWith("not the frame's app")
  }

  @Test
  fun refusesAFileThatIsntTheOneVisorAnnounced() {
    Fake.update("self", 1, reinstall = true, sha256 = "0".repeat(64))
    failedWith("isn't the one Visor announced")
  }

  @Test
  fun refusesTheVersionItRunsUnlessItsAReinstall() {
    Fake.update("self", 1)
    failedWith("already runs this version")
  }

  @Test
  fun saysWhereToTurnOnUnknownSourcesWhenAndroidWouldBlockIt() {
    Device.shell("settings put secure install_non_market_apps 0")
    Fake.update("self", 1, reinstall = true)
    waitFor("the card to say Unknown sources") { card()?.contains("Turn on Unknown sources") == true }
    waitOff("Visor to hear it's blocked") { states().lastOrNull() == "blocked" }
    assertEquals(listOf("downloading", "downloaded", "blocked"), states())
    // The card's button opens Android's settings, over the frame.
    Device.tapText("Open Android settings")
    waitFor("Android's settings in front") { Device.activity == null }
    Device.shell("am start -n com.visor.frame/.MainActivity")
    waitFor("the frame again") { Device.activity != null }
  }

  @Test
  fun asksForOneTapOnAndroidsScreenAndReportsACancel() {
    Device.shell("settings put secure install_non_market_apps 1")
    Fake.update("self", 1, reinstall = true)
    // Android's install screen covers the frame; the card behind it says what to do.
    waitFor("Android's install screen", timeoutMs = 20_000) { Device.activity == null }
    waitOff("Visor to hear it waits for a tap") { states().lastOrNull() == "waiting" }
    assertEquals(listOf("downloading", "downloaded", "waiting"), states())
    assertTrue(Device.shell("dumpsys activity activities").contains("com.android.packageinstaller"))
    Device.shell("input keyevent KEYCODE_BACK")
    waitFor("the frame again") { Device.activity != null }
    failedWith("Cancelled on the frame")
  }

  @Test
  fun comesBackByItselfAfterTheAppIsReplaced() {
    val context = InstrumentationRegistry.getInstrumentation().targetContext
    // What a download a power cut stopped would leave.
    File(Installer.folder(context).apply { mkdirs() }, "frame.apk.part").writeText("half")
    Device.shell("input keyevent KEYCODE_HOME")
    waitFor("the frame to leave the screen") { Device.activity == null }
    // Android sends MY_PACKAGE_REPLACED only to the new app, and no test may send it: this is the
    // receiver Android would run, given the same intent.
    BootReceiver().onReceive(context, Intent(Intent.ACTION_MY_PACKAGE_REPLACED))
    waitFor("the frame back on screen") { Device.activity != null && described("Time")?.isShown == true }
    assertFalse(Installer.folder(context).exists())
  }
}
