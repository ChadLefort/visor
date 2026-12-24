package com.visor.frame.logic

import com.visor.frame.data.Camera

object CameraText {
  fun lastEvent(camera: Camera?, now: Long, formats: Formats): String {
    val ring = camera?.ring
    val motion = camera?.motion
    if (ring != null && (motion == null || ring >= motion)) return "Rang ${formats.whenText(ring, now)}"
    return motion?.let { "Motion ${formats.whenText(it, now)}" } ?: "Nothing yet"
  }
}
