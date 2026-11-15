package com.visor.frame.update

import com.visor.frame.Pin
import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.nio.file.Files
import java.security.MessageDigest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class UpdateTest {
  private val folder: File = Files.createTempDirectory("frame-update").toFile()

  @After
  fun clean() {
    folder.deleteRecursively()
  }

  private val apk = "an APK's bytes, as many as Visor said".toByteArray()
  private val sha = Pin.hex(MessageDigest.getInstance("SHA-256").digest(apk))
  private val push = UpdatePush(7, "0.0.7", apk.size.toLong(), sha, reinstall = false)
  private val signer = "a".repeat(64)
  private val running = AppFacts(FRAME_PACKAGE, 5, setOf(signer))
  private val archive = AppFacts(FRAME_PACKAGE, 7, setOf(signer))

  @Test
  fun readsTheUpdateEventAndRefusesWhatDoesntFitTheContract() {
    val event = """{"versionCode":7,"versionName":"0.0.7","size":${apk.size},"sha256":"$sha","reinstall":false,"extra":1}"""
    assertEquals(push, UpdatePush.parse(event))
    for (bad in listOf(
      "not json",
      """{"versionCode":0,"versionName":"0.0.7","size":1,"sha256":"$sha"}""",
      """{"versionCode":7.5,"versionName":"0.0.7","size":1,"sha256":"$sha"}""",
      """{"versionCode":7,"versionName":"0.0.7","size":${APK_MAX_BYTES + 1},"sha256":"$sha"}""",
      """{"versionCode":7,"versionName":"0.0.7","size":1,"sha256":"${sha.uppercase()}"}""",
      """{"versionCode":7,"versionName":"","size":1,"sha256":"$sha"}""",
      """{"versionCode":7,"size":1,"sha256":"$sha"}""",
    )) assertNull(bad, UpdatePush.parse(bad))
  }

  @Test
  fun handsAndroidOnlyThisAppSignedTheSameWayAndNewer() {
    assertNull(refusal(push, archive, running))
    assertTrue(refusal(push, null, running)!!.contains("couldn't read"))
    assertTrue(refusal(push, archive.copy(packageName = "com.example.lantern"), running)!!.contains("not the frame's app"))
    assertTrue(refusal(push, archive.copy(signers = setOf("b".repeat(64))), running)!!.contains("same key"))
    assertTrue(refusal(push, archive.copy(signers = setOf(signer, "b".repeat(64))), running)!!.contains("same key"))
    assertTrue(refusal(push, archive.copy(signers = emptySet()), running.copy(signers = emptySet()))!!.contains("same key"))
    assertTrue(refusal(push, archive.copy(versionCode = 8), running)!!.contains("isn't the version"))
    assertTrue(refusal(push.copy(versionCode = 4), archive.copy(versionCode = 4), running)!!.contains("older"))
    assertTrue(refusal(push.copy(versionCode = 5), archive.copy(versionCode = 5), running)!!.contains("already runs"))
    assertNull(refusal(push.copy(versionCode = 5, reinstall = true), archive.copy(versionCode = 5), running))
    // A reinstall never makes an older one fine.
    assertTrue(refusal(push.copy(versionCode = 4, reinstall = true), archive.copy(versionCode = 4), running)!!.contains("older"))
  }

  @Test
  fun keepsTheDownloadOnlyWhenItsExactlyWhatVisorAnnounced() {
    val target = File(folder, "frame.apk")
    saveDownload(ByteArrayInputStream(apk), push, target)
    assertTrue(apk.contentEquals(target.readBytes()))
    assertFalse(File(folder, "frame.apk.part").exists())

    for ((bytes, why) in listOf(
      apk.copyOf(apk.size - 1) to "cut short",
      (apk + byteArrayOf(1)) to "larger",
      apk.copyOf().also { it[0] = 'A'.code.toByte() } to "isn't the one",
    )) {
      try {
        saveDownload(ByteArrayInputStream(bytes), push, target)
        fail("Kept a file that $why")
      } catch (e: DownloadRefused) {
        assertTrue(e.message, e.message!!.contains(why))
      }
      assertFalse(target.exists())
      assertFalse(File(folder, "frame.apk.part").exists())
    }
  }

  @Test
  fun dropsAPartialFileWhenTheConnectionBreaksOrTheFrameStops() {
    val target = File(folder, "frame.apk")
    // What a power cut leaves: a part file, which the next download replaces.
    File(folder, "frame.apk.part").writeText("half")
    val broken = object : InputStream() {
      var sent = 0
      override fun read(): Int = throw UnsupportedOperationException()
      override fun read(b: ByteArray, off: Int, len: Int): Int {
        if (sent++ > 0) throw IOException("Connection reset")
        b[off] = apk[0]
        return 1
      }
    }
    try {
      saveDownload(broken, push, target)
      fail("Kept a broken download")
    } catch (e: IOException) {
      assertEquals("Connection reset", e.message)
    }
    assertFalse(File(folder, "frame.apk.part").exists())
    try {
      saveDownload(ByteArrayInputStream(apk), push, target) { true }
      fail("Kept a download the frame stopped")
    } catch (e: DownloadRefused) {
      assertFalse(target.exists())
    }
  }

  @Test
  fun eachStepSaysWhatHappensInPlainWords() {
    assertEquals("downloading", UpdateStep.Downloading("0.0.7").state)
    assertEquals("Updating the frame to 0.0.7", UpdateStep.Waiting("0.0.7").title)
    assertTrue(UpdateStep.Waiting("0.0.7").body.contains("Tap Install"))
    assertTrue(UpdateStep.Blocked("0.0.7").body.contains("Security, and turn on Unknown sources"))
    val failed = UpdateStep.Failed("0.0.7", "Cancelled on the frame")
    assertEquals("failed", failed.state)
    assertTrue(failed.body.startsWith("Cancelled on the frame. The frame keeps the version it has."))
  }
}
