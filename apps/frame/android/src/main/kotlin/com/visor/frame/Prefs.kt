package com.visor.frame

import android.content.Context
import android.content.SharedPreferences
import com.visor.frame.net.FrameCookies
import com.visor.frame.net.TextStore

/**
 * What the frame keeps between launches, in the app's private preferences: Visor's origin, the
 * pinned fingerprint, whether the owner chose the web version, and the frame's cookie. Never backed
 * up (the manifest says so) and never logged.
 */
class Prefs(context: Context) {
  private val prefs: SharedPreferences = context.getSharedPreferences(NAME, Context.MODE_PRIVATE)

  val origin: String? get() = prefs.getString(ORIGIN, null)
  val fingerprint: String? get() = prefs.getString(FINGERPRINT, null)

  /** The web version (the WebView kiosk) instead of the native screens, which are the default. */
  var web: Boolean
    get() = prefs.getBoolean(WEB, false)
    set(value) = prefs.edit().putBoolean(WEB, value).apply()

  /** Whether this frame's slideshow stays on its photo, from its quick controls. */
  var paused: Boolean
    get() = prefs.getBoolean(PAUSED, false)
    set(value) = prefs.edit().putBoolean(PAUSED, value).apply()

  /** Whether the native side has taken the WebView-only kiosk's cookie, which it does once. */
  var webCookieChecked: Boolean
    get() = prefs.getBoolean(WEB_COOKIE_CHECKED, false)
    set(value) = prefs.edit().putBoolean(WEB_COOKIE_CHECKED, value).apply()

  fun save(origin: String, fingerprint: String) =
    prefs.edit().putString(ORIGIN, origin).putString(FINGERPRINT, fingerprint).apply()

  /** Forgets the pairing: the origin, the pin and the cookie. The chosen version stays. */
  fun forget() = prefs.edit().remove(ORIGIN).remove(FINGERPRINT).remove(COOKIES).apply()

  val cookies = object : TextStore {
    override fun read(): String? = prefs.getString(COOKIES, null)

    // commit, not apply: a power cut right after pairing must not lose the frame's cookie.
    override fun write(value: String?) {
      prefs.edit().apply { if (value == null) remove(COOKIES) else putString(COOKIES, value) }.commit()
    }
  }

  companion object {
    const val NAME = "frame"
    const val ORIGIN = "origin"
    const val FINGERPRINT = "fingerprint"
    private const val WEB = "web"
    private const val PAUSED = "paused"
    private const val COOKIES = "cookies"
    private const val WEB_COOKIE_CHECKED = "webCookieChecked"

    private var jar: FrameCookies? = null

    /** The process's one cookie jar, which the one OkHttp client keeps; see VisorHttp.shared. */
    @Synchronized
    fun cookies(context: Context): FrameCookies = jar ?: FrameCookies(Prefs(context.applicationContext).cookies).also { jar = it }

    fun paired(context: Context) = context.getSharedPreferences(NAME, Context.MODE_PRIVATE).getString(ORIGIN, null) != null
  }
}
