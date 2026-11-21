package com.visor.frame

import android.content.Context
import android.content.SharedPreferences
import com.visor.frame.net.FrameCookies
import com.visor.frame.net.TextStore
import java.security.cert.X509Certificate

/**
 * What the frame keeps between launches, in the app's private preferences: Visor's origin, the
 * pinned fingerprint, Visor's certificate authorities, whether the owner chose the web version, and
 * the frame's cookie. Never backed up (the manifest says so) and never logged.
 */
class Prefs(context: Context) {
  private val prefs: SharedPreferences = context.getSharedPreferences(NAME, Context.MODE_PRIVATE)

  val origin: String? get() = prefs.getString(ORIGIN, null)
  val fingerprint: String? get() = prefs.getString(FINGERPRINT, null)

  /** The SHA-256 of the certificate authority the setup code named, if it named one. */
  val ca: String? get() = prefs.getString(CA, null)

  /** Visor's certificate authorities as PEM text, which Visor handed over; see [Trust]. */
  val authoritiesPem: String? get() = prefs.getString(AUTHORITIES, null)

  /** The authorities, read once for each text the frame keeps. */
  fun authorities(): List<X509Certificate> = parsed(authoritiesPem)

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

  /** A pairing: a new pin or authority forgets the authorities Visor handed over for the old one. */
  fun save(origin: String, fingerprint: String, ca: String?) {
    val edit = prefs.edit().putString(ORIGIN, origin).putString(FINGERPRINT, fingerprint)
    if (fingerprint != this.fingerprint || ca != this.ca) edit.remove(AUTHORITIES)
    if (ca == null) edit.remove(CA) else edit.putString(CA, ca)
    edit.apply()
  }

  // commit, not apply: a power cut right after must not lose the trust Visor's next certificate needs.
  fun saveAuthorities(pem: String) = prefs.edit().putString(AUTHORITIES, pem).commit()

  /** Forgets the pairing: the origin, the pin, the authorities and the cookie. The chosen version stays. */
  fun forget() = prefs.edit().remove(ORIGIN).remove(FINGERPRINT).remove(CA).remove(AUTHORITIES).remove(COOKIES).apply()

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
    private const val CA = "ca"
    private const val AUTHORITIES = "authorities"
    private const val WEB = "web"
    private const val PAUSED = "paused"
    private const val COOKIES = "cookies"
    private const val WEB_COOKIE_CHECKED = "webCookieChecked"

    private var jar: FrameCookies? = null
    private var kept: Pair<String?, List<X509Certificate>> = null to emptyList()

    /** Parsed once for each text, since every TLS handshake reads them. */
    @Synchronized
    private fun parsed(pem: String?): List<X509Certificate> {
      if (kept.first != pem) kept = pem to Trust.authorities(pem)
      return kept.second
    }

    /** The process's one cookie jar, which the one OkHttp client keeps; see VisorHttp.shared. */
    @Synchronized
    fun cookies(context: Context): FrameCookies = jar ?: FrameCookies(Prefs(context.applicationContext).cookies).also { jar = it }

    fun paired(context: Context) = context.getSharedPreferences(NAME, Context.MODE_PRIVATE).getString(ORIGIN, null) != null
  }
}
