package com.visor.frame.logic

import io.nayuki.qrcodegen.DataTooLongException
import io.nayuki.qrcodegen.QrCode
import io.nayuki.qrcodegen.QrSegment

object Qr {
  const val QUIET_ZONE = 4

  fun encode(text: String): QrCode? =
    try {
      QrCode.encodeSegments(
        listOf(QrSegment.makeBytes(text.toByteArray())),
        QrCode.Ecc.MEDIUM,
        QrCode.MIN_VERSION,
        QrCode.MAX_VERSION,
        -1,
        false,
      )
    } catch (_: DataTooLongException) {
      null
    }
}
