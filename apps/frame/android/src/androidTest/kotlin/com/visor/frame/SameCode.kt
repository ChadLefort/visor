package com.visor.frame

import io.nayuki.qrcodegen.QrCode

// oxlint-disable-next-line visor/comments -- QrCode has no equals
/** Compares what two codes draw. */
fun sameCode(expected: QrCode?, shown: QrCode) =
  expected?.size == shown.size && (0 until shown.size).all { y -> (0 until shown.size).all { x -> expected.getModule(x, y) == shown.getModule(x, y) } }
