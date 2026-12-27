package com.visor.frame.camera

import java.net.URLEncoder

object CameraPage {
  fun url(origin: String, entity: String, ring: Boolean): String =
    "${origin.trimEnd('/')}/frame/camera/${URLEncoder.encode(entity, "UTF-8")}?embed=${if (ring) "ring" else "card"}"

  fun fitScript(ring: Boolean) = "document.documentElement.dataset.fit='${if (ring) "contain" else "cover"}'"
}
