package com.visor.frame.camera

import com.visor.frame.generated.FrameWire
import org.json.JSONException
import org.json.JSONObject
import org.json.JSONTokener

/** A doorbell press as this frame heard it: the camera, and when the frame got it. */
data class Ring(val camera: String, val heard: Long)

/**
 * When the doorbell fills the frame: for [holdMs] from hearing the press, until a tap, and never
 * over a voice satellite in use, which comes first; the doorbell shows again after it if the
 * minute isn't up. A new press shows even after the last one was tapped away. As the web page's
 * RingGate.
 */
class RingGate(private val holdMs: Long = HOLD_MS) {
  var ring: Ring? = null
    private set
  private var dismissed: Long? = null

  fun heard(camera: String, now: Long) {
    ring = Ring(camera, now)
  }

  /** A tap took the doorbell away. */
  fun dismiss() {
    dismissed = ring?.heard
  }

  /** The camera to fill the frame with now, or null. */
  fun showing(now: Long, voiceActive: Boolean): String? {
    val current = ring ?: return null
    if (voiceActive || dismissed == current.heard || now - current.heard >= holdMs) return null
    return current.camera
  }

  /** When the current ring's minute is up, or null when there's nothing left to time. */
  fun endsAt(now: Long): Long? {
    val current = ring ?: return null
    val end = current.heard + holdMs
    return end.takeIf { it > now && dismissed != current.heard }
  }

  companion object {
    /** How long the doorbell holds the screen without a tap. */
    const val HOLD_MS = 60_000L

    /** Visor's `ring` event name, `FRAME_RING_EVENT`. */
    const val EVENT = FrameWire.RING_EVENT

    private val CAMERA = Regex(FrameWire.CAMERA_ENTITY_PATTERN)

    /** The camera a `ring` event names, `{ camera, at }`, or null when it isn't one. */
    fun parse(data: String): String? = try {
      val o = JSONTokener(data).nextValue() as? JSONObject
      (o?.opt("camera") as? String)?.takeIf { it.length <= FrameWire.CAMERA_ENTITY_MAX && CAMERA.matches(it) }
    } catch (e: JSONException) {
      null
    }
  }
}
