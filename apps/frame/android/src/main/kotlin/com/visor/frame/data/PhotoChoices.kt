package com.visor.frame.data

import com.visor.frame.generated.FrameLayoutContract
import com.visor.frame.generated.FrameWire
import org.json.JSONObject

data class PhotoSource(val album: String?) {
  fun json(): JSONObject =
    if (album == null) JSONObject().put("kind", FrameWire.PHOTO_SOURCE_RECENT) else JSONObject().put("kind", FrameWire.PHOTO_SOURCE_ALBUM).put("id", album)

  companion object {
    val RECENT = PhotoSource(null)

    /** `FramePhotoSourceSchema`, or null for anything else. */
    fun parse(j: JsonFields): PhotoSource? = when (j.stringOrNull("kind")) {
      FrameWire.PHOTO_SOURCE_RECENT -> RECENT
      FrameWire.PHOTO_SOURCE_ALBUM -> j.stringOrNull("id")?.let(::PhotoSource)
      else -> null
    }
  }
}

data class Album(val id: String, val name: String, val count: Int)

/** `GET /api/frame/photo-source`. */
data class PhotoChoices(val connected: Boolean, val source: PhotoSource?, val order: String, val albums: List<Album>) {
  companion object {
    /** `FramePhotoChoicesSchema`'s answer, or null when it doesn't match. */
    fun parse(data: String): PhotoChoices? = try {
      val j = JsonFields.parse(data)
      val order = j.string("order").takeIf { it in ORDERS } ?: throw BadSection("unknown order")
      PhotoChoices(
        connected = j.boolean("connected"),
        source = j.objOrNull("source")?.let { PhotoSource.parse(it) ?: throw BadSection("unknown source") },
        order = order,
        albums = j.list("albums") { Album(it.string("id"), it.string("name"), it.number("count").toInt()) }.take(FrameLayoutContract.ALBUMS_MAX),
      )
    } catch (e: BadSection) {
      null
    }

    val ORDERS = FrameLayoutContract.PHOTO_ORDERS.map { it.first }
  }
}
