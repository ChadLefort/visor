package com.visor.frame.data

import com.visor.frame.generated.FrameLayoutContract
import org.json.JSONObject

/** Where the photos come from: one Immich album by its id, or the library's newest photos (`album` null). */
data class PhotoSource(val album: String?) {
  fun json(): JSONObject = if (album == null) JSONObject().put("kind", "recent") else JSONObject().put("kind", "album").put("id", album)

  companion object {
    val RECENT = PhotoSource(null)

    /** `FramePhotoSourceSchema`, or null for anything else. */
    fun parse(j: JsonFields): PhotoSource? = when (j.stringOrNull("kind")) {
      "recent" -> RECENT
      "album" -> j.stringOrNull("id")?.let(::PhotoSource)
      else -> null
    }
  }
}

data class Album(val id: String, val name: String, val count: Int)

/**
 * What the quick controls offer for photos, `GET /api/frame/photo-source`: whether Immich is
 * connected, the source and order showing now, and the albums to choose from.
 */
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

    /** `FramePhotoOrderSchema`: the album's own order, shuffled, or at random. */
    val ORDERS = FrameLayoutContract.PHOTO_ORDERS.map { it.first }
  }
}
