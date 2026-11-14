package com.visor.frame.camera

import java.net.URLEncoder

/**
 * Visor's camera page for the native frame: only the video, on the frame's own background. In a
 * card it covers the card; in the doorbell's full-screen view ([ring]) the whole picture shows.
 */
object CameraPage {
  fun url(origin: String, entity: String, ring: Boolean): String =
    "${origin.trimEnd('/')}/frame/camera/${URLEncoder.encode(entity, "UTF-8")}?embed=${if (ring) "ring" else "card"}"

  /** Moves a loaded page between the two fits without loading it again. */
  fun fitScript(ring: Boolean) = "document.documentElement.dataset.fit='${if (ring) "contain" else "cover"}'"
}
