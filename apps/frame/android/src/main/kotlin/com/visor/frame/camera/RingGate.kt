package com.visor.frame.camera

import com.visor.frame.generated.FrameWire
import org.json.JSONException
import org.json.JSONObject
import org.json.JSONTokener

data class Ring(val camera: String, val heard: Long)

class RingGate(private val holdMs: Long = HOLD_MS) {
  var ring: Ring? = null
    private set
  private var dismissed: Long? = null

  fun heard(camera: String, now: Long) {
    ring = Ring(camera, now)
  }

  fun dismiss() {
    dismissed = ring?.heard
  }

  fun showing(now: Long, voiceActive: Boolean): String? {
    val current = ring ?: return null
    if (voiceActive || dismissed == current.heard || now - current.heard >= holdMs) return null
    return current.camera
  }

  fun endsAt(now: Long): Long? {
    val current = ring ?: return null
    val end = current.heard + holdMs
    return end.takeIf { it > now && dismissed != current.heard }
  }

  companion object {
    const val HOLD_MS = 60_000L
    const val EVENT = FrameWire.RING_EVENT

    private val CAMERA = Regex(FrameWire.CAMERA_ENTITY_PATTERN)

    fun parse(data: String): String? = try {
      val o = JSONTokener(data).nextValue() as? JSONObject
      (o?.opt("camera") as? String)?.takeIf { it.length <= FrameWire.CAMERA_ENTITY_MAX && CAMERA.matches(it) }
    } catch (e: JSONException) {
      null
    }
  }
}
