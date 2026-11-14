package com.visor.frame.net

import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import org.json.JSONArray

/** Where the cookie jar keeps its one line of text: the app's private preferences on the frame. */
interface TextStore {
  fun read(): String?
  fun write(value: String?)
}

/**
 * The frame's cookie jar, kept in private storage so the pairing survives restarts. Visor sets one
 * cookie, the frame's, on `/api/frame`. It's kept with no expiry of the frame's own: a frame that
 * boots with its clock at 1970 would date a renewed cookie from then and drop it once the clock is
 * set. Visor decides instead: a revoked or lapsed cookie answers 401. Only a cookie Visor deletes
 * outright (`Max-Age=0`, or an empty value) goes. Cookies are never logged.
 */
class FrameCookies(private val store: TextStore) : CookieJar {
  private val cookies = mutableListOf<Pair<HttpUrl, Cookie>>()

  init {
    load()
  }

  @Synchronized
  override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
    for (cookie in cookies) {
      this.cookies.removeAll { (_, kept) -> kept.name == cookie.name && kept.domain == cookie.domain && kept.path == cookie.path }
      if (cookie.expiresAt != Long.MIN_VALUE && cookie.value.isNotEmpty()) this.cookies += url to timeless(cookie)
    }
    save()
  }

  @Synchronized
  override fun loadForRequest(url: HttpUrl): List<Cookie> = cookies.map { it.second }.filter { it.matches(url) }

  /** Every cookie kept, to hand to the WebView when the owner switches to the web version. */
  @Synchronized
  fun all(): List<Cookie> = cookies.map { it.second }

  @Synchronized
  fun replace(url: HttpUrl, values: List<Cookie>) {
    cookies.clear()
    saveFromResponse(url, values)
  }

  @Synchronized
  fun clear() {
    cookies.clear()
    store.write(null)
  }

  /** The same cookie with no expiry, so the frame's clock never ends it. */
  private fun timeless(cookie: Cookie): Cookie = Cookie.Builder()
    .name(cookie.name)
    .value(cookie.value)
    .path(cookie.path)
    .apply { if (cookie.hostOnly) hostOnlyDomain(cookie.domain) else domain(cookie.domain) }
    .apply { if (cookie.secure) secure() }
    .apply { if (cookie.httpOnly) httpOnly() }
    .build()

  private fun save() {
    val array = JSONArray()
    for ((url, cookie) in cookies) array.put(JSONArray().put(url.toString()).put(cookie.toString()))
    store.write(if (cookies.isEmpty()) null else array.toString())
  }

  private fun load() {
    val text = store.read() ?: return
    val array = try {
      JSONArray(text)
    } catch (e: org.json.JSONException) {
      return
    }
    for (index in 0 until array.length()) {
      val pair = array.optJSONArray(index) ?: continue
      val url = pair.optString(0).toHttpUrlOrNull() ?: continue
      val cookie = Cookie.parse(url, pair.optString(1)) ?: continue
      cookies += url to timeless(cookie)
    }
  }
}
