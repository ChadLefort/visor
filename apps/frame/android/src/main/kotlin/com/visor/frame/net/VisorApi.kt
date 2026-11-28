package com.visor.frame.net

import com.visor.frame.Handed
import com.visor.frame.data.HomeCall
import com.visor.frame.data.JsonFields
import com.visor.frame.generated.FramePaths
import java.io.IOException
import java.util.concurrent.TimeUnit
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.sse.EventSource
import okhttp3.sse.EventSourceListener
import okhttp3.sse.EventSources
import org.json.JSONArray
import org.json.JSONObject

/** Visor refused a request (its status), or it never answered (no status). */
class VisorError(val status: Int?) : IOException(if (status != null) "Visor answered $status" else "Visor didn't answer")

/** What a Home Assistant call answered: done, or a question to put to the owner first. */
sealed class CallResult {
  object Done : CallResult()
  data class Confirm(val token: String, val title: String, val body: String, val label: String) : CallResult()
}

/**
 * The frame's side of Visor's frame routes, under `/api/frame/`, on one Visor origin. Every call
 * blocks, so callers run them off the main thread. Bodies are JSON; nothing here logs a code, a
 * cookie or a body.
 */
class VisorApi(private val origin: String, private val client: OkHttpClient) {
  private val json = "application/json".toMediaType()

  /** The stream never times out on a quiet read; [FrameStream] watches for silence itself. */
  private val streamClient by lazy { client.newBuilder().readTimeout(0, TimeUnit.MILLISECONDS).build() }

  private fun post(path: String, body: JSONObject): String {
    val request = Request.Builder().url(origin + path).post(body.toString().toRequestBody(json)).build()
    val response = try {
      client.newCall(request).execute()
    } catch (e: IOException) {
      throw VisorError(null)
    }
    response.use {
      if (!it.isSuccessful) throw VisorError(it.code)
      return it.body?.string() ?: ""
    }
  }

  /**
   * Trades the one-time code for the frame's cookie, which the cookie jar keeps. `device` is the
   * hardware's maker and model ("YHK AEEZO"), which Visor shows under the frame's name; left out when
   * there's none.
   */
  fun pair(code: String, device: String? = null) {
    val body = JSONObject().put("code", code)
    device?.trim()?.take(60)?.trim()?.takeIf { it.isNotEmpty() }?.let { body.put("device", it) }
    post(FramePaths.pair(), body)
  }

  /**
   * Visor's certificate authorities, PEM, and the keys it serves with, as Visor answers them, the keys
   * null from a Visor that names none; see [com.visor.frame.Trust].
   */
  fun authorities(): Handed = try {
    val answer = JSONObject(get(FramePaths.authorities()))
    Handed(strings(answer.getJSONArray("authorities")), answer.optJSONArray("keys")?.let(::strings))
  } catch (e: org.json.JSONException) {
    throw VisorError(200)
  }

  private fun strings(list: JSONArray) = (0 until list.length()).map { list.optString(it) }

  /** Tells Visor what the frame shows now: `idle`, `night`, a tab's id or `voice`. */
  fun showing(screen: String) {
    post(FramePaths.showing(), JSONObject().put("screen", screen))
  }

  /** Sets every frame's brightness, `day` left out for the frame's own. */
  fun brightness(level: com.visor.frame.data.Brightness) {
    val body = JSONObject().put("night", level.night)
    level.day?.let { body.put("day", it) }
    post(FramePaths.brightness(), body)
  }

  /** What the quick controls offer for photos, as JSON. */
  fun photoChoices(): String = get(FramePaths.photoSource())

  /** Shows photos from another source or in another order; what's left out stays. */
  fun choosePhotos(source: com.visor.frame.data.PhotoSource?, order: String?) {
    val body = JSONObject()
    source?.let { body.put("source", it.json()) }
    order?.let { body.put("order", it) }
    post(FramePaths.photoSource(), body)
  }

  fun setTodoDone(id: String, done: Boolean) {
    post(FramePaths.todo(id), JSONObject().put("done", done))
  }

  fun doNeed(id: String, action: String) {
    post(FramePaths.need(id), JSONObject().put("action", action))
  }

  fun callHome(call: HomeCall): CallResult {
    val text = post(FramePaths.homeCall(), homeCallJson(call))
    return parseCallResult(text) ?: throw VisorError(200)
  }

  /** A chat Today lists, read-only, as JSON. */
  fun chat(key: String): String = get(FramePaths.chat(key))

  /** Starts a voice satellite listening for a chat; answers the satellite's name. */
  fun listen(key: String): String? {
    val text = post(FramePaths.chatListen(key), JSONObject())
    return try {
      JsonFields.parse(text).string("satellite")
    } catch (e: com.visor.frame.data.BadSection) {
      throw VisorError(200)
    }
  }

  /** Sends what a satellite hears next back to the day's chat. */
  fun stopListening(key: String) {
    post(FramePaths.chatStop(key), JSONObject())
  }

  private fun get(path: String): String {
    val request = Request.Builder().url(origin + path).build()
    val response = try {
      client.newCall(request).execute()
    } catch (e: IOException) {
      throw VisorError(null)
    }
    response.use {
      if (!it.isSuccessful) throw VisorError(it.code)
      return it.body?.string() ?: throw VisorError(it.code)
    }
  }

  /** A pinned vacuum's upkeep: its parts, the dock, errors, its settings and its last cleans. */
  fun vacuumUpkeep(id: String): String = get(FramePaths.vacuumUpkeep(id))

  /** A camera card's camera's rings and motion today. */
  fun cameraToday(entity: String): String = get(FramePaths.cameraToday(entity))

  /** Changes a camera's doorbell: whether it fills the frame, or Quiet rings. */
  fun changeCamera(entity: String, ring: Boolean? = null, quiet: Boolean? = null) {
    val body = JSONObject()
    ring?.let { body.put("ring", it) }
    quiet?.let { body.put("quiet", it) }
    post(FramePaths.cameraSettings(entity), body)
  }

  /** A pinned vacuum's map, as Visor draws it from Home Assistant's. */
  fun vacuumMap(id: String): String = get(FramePaths.vacuumMap(id))

  /** A pinned sensor's last `days` (7 or 30), as JSON. */
  fun sensorRange(id: String, days: String): String = get(FramePaths.sensorRange(id, days))

  /** What a pinned speaker plays next, as JSON. */
  fun mediaQueue(id: String): String = get(FramePaths.mediaQueue(id))

  /** A pinned speaker's artwork bytes, by the version its entity names. */
  fun mediaArt(id: String, version: String): ByteArray = bytes(origin + FramePaths.mediaArt(id, version))

  private fun bytes(url: String): ByteArray {
    val request = Request.Builder().url(url).build()
    val response = try {
      client.newCall(request).execute()
    } catch (e: IOException) {
      throw VisorError(null)
    }
    response.use {
      if (!it.isSuccessful) throw VisorError(it.code)
      return it.body?.bytes() ?: throw VisorError(it.code)
    }
  }

  /** A photo's JPEG bytes, from the disk cache when it has them. */
  fun photo(id: String): ByteArray = bytes(origin + FramePaths.photo(id))

  /**
   * The APK Visor holds, for this frame's pairing only. The caller reads the body as a stream and
   * closes it; nothing caches it on the way (Visor answers `no-store`).
   */
  fun updateApk(): okhttp3.ResponseBody {
    val request = Request.Builder().url(origin + FramePaths.updateApk()).build()
    val response = try {
      client.newCall(request).execute()
    } catch (e: IOException) {
      throw VisorError(null)
    }
    if (!response.isSuccessful) {
      response.close()
      throw VisorError(response.code)
    }
    return response.body ?: throw VisorError(response.code)
  }

  /** Tells Visor how its update stands: `downloading`, `downloaded`, `waiting`, `installing`, `blocked` or `failed`. */
  fun reportUpdate(versionCode: Int, state: String, reason: String? = null) {
    val body = JSONObject().put("versionCode", versionCode).put("state", state)
    reason?.let { body.put("reason", it.take(200)) }
    post(FramePaths.update(), body)
  }

  fun stream(listener: EventSourceListener): EventSource {
    val request = Request.Builder().url(origin + FramePaths.stream()).header("Accept", "text/event-stream").build()
    return EventSources.createFactory(streamClient).newEventSource(request, listener)
  }

  companion object {
    fun homeCallJson(call: HomeCall): JSONObject {
      val body = JSONObject().put("entity", call.entity).put("service", call.service)
      val data = JSONObject()
      call.brightness?.let { data.put("brightness", it) }
      call.colorTemp?.let { data.put("colorTemp", it) }
      call.temperature?.let { data.put("temperature", it) }
      call.mode?.let { data.put("mode", it) }
      call.part?.let { data.put("part", it) }
      call.code?.let { data.put("code", it) }
      call.areas?.let { data.put("areas", org.json.JSONArray(it)) }
      call.zone?.let { zone -> data.put("zone", org.json.JSONArray(zone.map { it.toDouble() })) }
      call.value?.let { data.put("value", it) }
      call.position?.let { data.put("position", it) }
      call.percentage?.let { data.put("percentage", it) }
      call.oscillating?.let { data.put("oscillating", it) }
      call.volume?.let { data.put("volume", it) }
      call.shuffle?.let { data.put("shuffle", it) }
      call.members?.let { data.put("members", org.json.JSONArray(it)) }
      if (data.length() > 0) body.put("data", data)
      call.confirm?.let { body.put("confirm", it) }
      return body
    }

    fun parseCallResult(text: String): CallResult? = try {
      val j = JsonFields.parse(text)
      when (j.string("status")) {
        "done" -> CallResult.Done
        "confirm" -> CallResult.Confirm(j.string("confirm"), j.string("title"), j.string("body"), j.string("label"))
        else -> null
      }
    } catch (e: com.visor.frame.data.BadSection) {
      null
    }
  }
}
