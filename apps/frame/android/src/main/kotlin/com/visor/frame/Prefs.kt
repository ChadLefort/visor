package com.visor.frame

import android.content.Context
import android.content.SharedPreferences
import com.visor.frame.net.FrameCookies
import com.visor.frame.net.TextStore

class Prefs(context: Context) {
  private val prefs: SharedPreferences = context.getSharedPreferences(NAME, Context.MODE_PRIVATE)

  val origin: String? get() = prefs.getString(ORIGIN, null)
  val fingerprint: String? get() = prefs.getString(FINGERPRINT, null)

  val ca: String? get() = prefs.getString(CA, null)

  val kept: Kept? get() = prefs.getString(AUTHORITIES, null)?.let { Kept(it, prefs.getString(KEYS, null) ?: "") }

  fun trusted(): Trusted = parsed(prefs.getString(AUTHORITIES, null), prefs.getString(KEYS, null))

  var web: Boolean
    get() = prefs.getBoolean(WEB, false)
    set(value) = prefs.edit().putBoolean(WEB, value).apply()

  var paused: Boolean
    get() = prefs.getBoolean(PAUSED, false)
    set(value) = prefs.edit().putBoolean(PAUSED, value).apply()

  var awake: Boolean
    get() = prefs.getBoolean(AWAKE, false)
    set(value) = prefs.edit().putBoolean(AWAKE, value).apply()

  var webCookieChecked: Boolean
    get() = prefs.getBoolean(WEB_COOKIE_CHECKED, false)
    set(value) = prefs.edit().putBoolean(WEB_COOKIE_CHECKED, value).apply()

  var calendarFilter: String?
    get() = prefs.getString(CALENDAR_FILTER, null)
    set(value) = prefs.edit().apply { if (value == null) remove(CALENDAR_FILTER) else putString(CALENDAR_FILTER, value) }.apply()

  var calendarView: String?
    get() = prefs.getString(CALENDAR_VIEW, null)
    set(value) = prefs.edit().putString(CALENDAR_VIEW, value).apply()

  var calendarDayHidden: Boolean
    get() = prefs.getBoolean(CALENDAR_DAY_HIDDEN, false)
    set(value) = prefs.edit().putBoolean(CALENDAR_DAY_HIDDEN, value).apply()

  fun save(origin: String, fingerprint: String, ca: String?) {
    val edit = prefs.edit().putString(ORIGIN, origin).putString(FINGERPRINT, fingerprint)
    if (fingerprint != this.fingerprint || ca != this.ca) edit.remove(AUTHORITIES).remove(KEYS)
    if (ca == null) edit.remove(CA) else edit.putString(CA, ca)
    edit.apply()
  }

  // commit, not apply: a power cut right after must not lose the trust Visor's next certificate needs.
  fun saveTrust(kept: Kept) = prefs.edit().putString(AUTHORITIES, kept.pem).putString(KEYS, kept.keys).commit()

  fun forget() = prefs.edit().remove(ORIGIN).remove(FINGERPRINT).remove(CA).remove(AUTHORITIES).remove(KEYS).remove(COOKIES).apply()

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
    private const val KEYS = "keys"
    private const val WEB = "web"
    private const val PAUSED = "paused"
    private const val AWAKE = "awake"
    private const val COOKIES = "cookies"
    private const val WEB_COOKIE_CHECKED = "webCookieChecked"
    private const val CALENDAR_FILTER = "calendarFilter"
    private const val CALENDAR_VIEW = "calendarView"
    private const val CALENDAR_DAY_HIDDEN = "calendarDayHidden"

    private var jar: FrameCookies? = null
    private var read: Triple<String?, String?, Trusted> = Triple(null, null, Trusted(emptyList(), null))

    /** Parsed once for each text, since every TLS handshake reads them. */
    @Synchronized
    private fun parsed(pem: String?, keys: String?): Trusted {
      if (read.first != pem || read.second != keys) read = Triple(pem, keys, Trusted(Trust.authorities(pem), Trust.keys(keys)))
      return read.third
    }

    @Synchronized
    fun cookies(context: Context): FrameCookies = jar ?: FrameCookies(Prefs(context.applicationContext).cookies).also { jar = it }

    fun paired(context: Context) = context.getSharedPreferences(NAME, Context.MODE_PRIVATE).getString(ORIGIN, null) != null
  }
}
