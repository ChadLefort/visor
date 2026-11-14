package com.visor.frame.logic

import com.visor.frame.generated.FrameQrCases
import java.security.MessageDigest
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The native encoder against the web frame's QR cases, `today/qr-cases.ts`, and the specification's values. */
class QrTest {
  private fun sha256(text: String) = MessageDigest.getInstance("SHA-256").digest(text.toByteArray()).joinToString("") { "%02x".format(it) }

  @Test
  fun encodesEveryCaseAsTheReferenceEncoderAndTheWebFrameDo() {
    for (case in FrameQrCases.CASES) {
      val code = Qr.encode(case.text)
      assertEquals(case.name, case.version, code?.version)
      assertEquals(case.name, case.mask, code?.mask)
      assertEquals(case.name, case.digest, code?.let { sha256(Qr.describe(it)) })
    }
  }

  @Test
  fun computesTheSpecificationsErrorCorrectionCodewords() {
    for (case in FrameQrCases.ERROR_CORRECTION) assertArrayEquals(case.ecc, Qr.errorCodewords(case.data, case.ecc.size))
  }

  @Test
  fun writesTheSpecificationsFormatAndVersionBits() {
    assertEquals(FrameQrCases.FORMAT, (0 until 8).map { Integer.toBinaryString(Qr.formatBits(it)).padStart(15, '0') })
    assertEquals(FrameQrCases.VERSION, (7..40).joinToString(" ") { Integer.toHexString(Qr.versionBits(it)).uppercase().padStart(5, '0') })
  }

  @Test
  fun holdsTheSpecificationsCapacitiesAndPlacesItsAlignmentPatterns() {
    assertArrayEquals(FrameQrCases.CAPACITY, IntArray(40) { Qr.byteCapacity(it + 1) })
    for ((version, centers) in FrameQrCases.ALIGNMENT) assertEquals("version $version", centers, Qr.alignmentPositions(version))
  }

  @Test
  fun encodesTheLargestVersionQuickly() {
    val longest = FrameQrCases.CASES.first { it.name == "version 40 full" }.text
    // Once first, so the JIT's warm-up doesn't count.
    Qr.encode(longest)
    val started = System.nanoTime()
    assertEquals(40, Qr.encode(longest)?.version)
    val ms = (System.nanoTime() - started) / 1_000_000
    assertTrue("took $ms ms", ms < 500)
  }
}
