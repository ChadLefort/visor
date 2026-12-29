package com.visor.frame.logic

import com.visor.frame.generated.FrameQrCases
import io.nayuki.qrcodegen.QrCode
import java.security.MessageDigest
import org.junit.Assert.assertEquals
import org.junit.Test

class QrTest {
  private fun sha256(text: String) = MessageDigest.getInstance("SHA-256").digest(text.toByteArray()).joinToString("") { "%02x".format(it) }

  private fun describe(code: QrCode) =
    (0 until code.size).joinToString("\n") { y -> (0 until code.size).joinToString("") { x -> if (code.getModule(x, y)) "1" else "0" } }

  @Test
  fun drawsEveryCaseAsTheWebFrameDoes() {
    for (case in FrameQrCases.CASES) {
      val code = Qr.encode(case.text)
      assertEquals(case.name, case.version, code?.version)
      assertEquals(case.name, case.mask, code?.mask)
      assertEquals(case.name, case.digest, code?.let { sha256(describe(it)) })
    }
  }
}
