package com.visor.frame.logic

import com.visor.frame.cases.Cases
import com.visor.frame.cases.int
import com.visor.frame.cases.intOrNull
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
    for (case in Cases.of("qr")) {
      val name = case.string("name")
      val shows = case.objOrNull("shows")
      val code = Qr.encode(case.string("prefix") + (case.stringOrNull("fill") ?: "").repeat(case.intOrNull("count") ?: 0))
      assertEquals(name, shows?.int("version"), code?.version)
      assertEquals(name, shows?.int("mask"), code?.mask)
      assertEquals(name, shows?.string("digest"), code?.let { sha256(describe(it)) })
    }
  }
}
