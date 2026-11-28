package com.visor.frame

import android.app.Activity
import android.app.AlertDialog
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.webkit.WebView
import android.widget.FrameLayout
import com.visor.frame.camera.CameraWebHost
import com.visor.frame.net.FrameCookies
import com.visor.frame.net.VisorApi
import com.visor.frame.net.VisorError
import com.visor.frame.net.VisorHttp
import com.visor.frame.ui.Fades
import com.visor.frame.ui.logTouch
import com.visor.frame.update.Installer
import kotlin.math.hypot

/*
 * The two-finger owner menu gesture, the immersive mode, the debug and Home flags and the retry on
 * a failed page load are adapted from Home HQ's kiosk (github.com/wesbos/photo-frame-dashboard,
 * dashboard/kiosk), under this licence:
 *
 * MIT License
 *
 * Copyright (c) 2026 Wes Bos
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
 * associated documentation files (the "Software"), to deal in the Software without restriction,
 * including without limitation the rights to use, copy, modify, merge, publish, distribute,
 * sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all copies or
 * substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
 * NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
 * NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES
 * OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
 * CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */

/**
 * Visor's frame: the native screens by default, or the web version (the WebView kiosk) when the
 * owner picks it from the owner menu. Either way it trusts only the certificate the setup code
 * pinned and those Visor's certificate authorities sign for its listed keys, and talks only to
 * Visor's origin.
 *
 * Launch extras are read only through the `.Setup` entry, which needs android.permission.DUMP:
 * the adb shell holds it and other apps can't (signature, privileged or development). There,
 * `--es setup <code>` pairs, `--es url <origin>` moves to another address under the same pin,
 * `--ez debug true` turns on WebView remote debugging for that launch, `--ez home true|false`
 * offers the frame as a Home app, `--ez web true|false` switches to the web version or back to
 * the native screens, as the owner menu does, and `--ez owner false` stops being the device owner. The launcher and Home entries ignore every extra.
 * See README.md.
 */
class MainActivity : Activity() {
  private val handler = Handler(Looper.getMainLooper())
  private lateinit var prefs: Prefs
  private lateinit var cookies: FrameCookies
  private lateinit var container: FrameLayout
  private var native: NativeFrame? = null
  private var web: WebFrame? = null
  private var started = false
  private var resumed = false
  private var debugging = false
  private var menuArmed = false
  private val menuIds = IntArray(2)
  private val menuX = FloatArray(2)
  private val menuY = FloatArray(2)
  private val openMenu = Runnable { showMenu() }
  private val refreshTrust = Runnable { refreshTrust() }

  /** The native screens, for the instrumented tests. */
  val nativeFrame: NativeFrame? get() = native

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    prefs = Prefs(this)
    cookies = Prefs.cookies(this)
    container = FrameLayout(this)
    setContentView(container)
    // Every screen paints its own ground, so the window's would only be drawn over: overdraw.
    window.setBackgroundDrawable(null)
    openMode()
    // A restored activity (Android ended the process) can carry the original launch's extras again.
    applyLaunch(intent, state != null)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    // A plain launch (the Home button, the boot receiver) keeps the screens as they are.
    applyLaunch(intent, false)
  }

  override fun onStart() {
    super.onStart()
    started = true
    native?.start()
    handler.post(refreshTrust)
  }

  override fun onResume() {
    super.onResume()
    resumed = true
    web?.resume()
  }

  override fun onPause() {
    resumed = false
    cancelMenu()
    web?.pause()
    super.onPause()
  }

  override fun onStop() {
    started = false
    handler.removeCallbacks(refreshTrust)
    native?.stop()
    super.onStop()
  }

  override fun onDestroy() {
    handler.removeCallbacksAndMessages(null)
    closeMode()
    super.onDestroy()
  }

  @Deprecated("A kiosk: Back stays on Visor.")
  override fun onBackPressed() = Unit

  /** Builds the chosen version for the saved pairing: native by default, or the web version. */
  private fun openMode() {
    closeMode()
    if (prefs.web) {
      val frame = WebFrame(this, cookies, { prefs.origin }, { prefs.fingerprint }, prefs::trusted)
      WebView.setWebContentsDebuggingEnabled(debugging)
      web = frame
      container.addView(frame.root, FrameLayout.LayoutParams(-1, -1))
      if (resumed) frame.resume()
      frame.open()
    } else {
      prefs.origin?.let { origin ->
        if (!prefs.webCookieChecked) {
          prefs.webCookieChecked = true
          WebFrame.importCookie(origin, cookies)
        }
      }
      val frame = NativeFrame(this, prefs.origin, prefs.fingerprint, cookies, ::backlight)
      native = frame
      container.addView(frame.root, FrameLayout.LayoutParams(-1, -1))
      if (started) frame.start()
    }
  }

  private fun closeMode() {
    native?.destroy()
    web?.destroy()
    native = null
    web = null
    container.removeAllViews()
    backlight(null)
  }

  /**
   * Applies a launch's extras, once, and only from the adb-only `.Setup` entry. A launch from Recents
   * or a restored activity replays the original extras, so those are ignored. Every launch turns
   * remote debugging off unless it asks for it.
   */
  private fun applyLaunch(intent: Intent?, restored: Boolean) {
    // Every launch turns remote debugging off unless it asks for it. Touching WebView loads
    // Chromium into the process, so the native screens leave it alone: there it's never on.
    debugging = false
    // The camera host's WebView keeps the flag for the process's life too.
    if (web != null || CameraWebHost.made) WebView.setWebContentsDebuggingEnabled(false)
    if (restored || intent == null || !isSetupEntry(intent) || (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return
    val code: String?
    val url: String?
    val debug: Boolean
    val home: Boolean?
    val useWeb: Boolean?
    val owner: Boolean?
    try {
      code = intent.getStringExtra("setup")
      url = intent.getStringExtra("url")
      debug = intent.getBooleanExtra("debug", false)
      home = if (intent.hasExtra("home")) intent.getBooleanExtra("home", false) else null
      useWeb = if (intent.hasExtra("web")) intent.getBooleanExtra("web", false) else null
      owner = if (intent.hasExtra("owner")) intent.getBooleanExtra("owner", true) else null
      intent.removeExtra("setup")
      intent.removeExtra("url")
    } catch (e: RuntimeException) {
      // Unparcelling a bad extra throws; an exported activity must not crash on it.
      Log.w(TAG, "Ignored a launch whose extras couldn't be read")
      return
    }
    if (debug) {
      debugging = true
      WebView.setWebContentsDebuggingEnabled(true)
      Log.i(TAG, "WebView remote debugging on for this launch")
    }
    if (home != null) setHome(home)
    if (owner == false) stopOwning()
    // Before pairing, so a setup code in the same launch pairs the version it opens.
    if (useWeb != null) useWeb(useWeb)
    if (code != null) pair(code) else if (url != null) moveTo(url)
  }

  private fun isSetupEntry(intent: Intent) = intent.component?.className == "$packageName.Setup"

  private fun pair(code: String) {
    val setup = try {
      FrameSetup.parse(code)
    } catch (e: IllegalArgumentException) {
      Log.w(TAG, "Setup code refused: ${e.message}")
      web?.refused(e.message ?: "it isn't valid")
      return
    }
    save(setup.origin, setup.fingerprint, setup.ca)
    Log.i(TAG, "Paired with ${setup.origin}, pairing the frame")
    if (started) handler.post(refreshTrust)
    val current = web
    if (current != null) current.pair(setup) else {
      openMode()
      native?.pair(setup.code)
    }
  }

  /** A new address for the same Visor, still trusting the same certificates. */
  private fun moveTo(url: String) {
    val next = FrameSetup.origin(url)
    val pin = prefs.fingerprint
    if (next == null) {
      Log.w(TAG, "Address refused: it must be an https origin, or http to loopback")
      return
    }
    if (pin == null) {
      Log.w(TAG, "Address ignored: pair the frame with a setup code first")
      return
    }
    save(next, pin, prefs.ca)
    Log.i(TAG, "Moved to $next")
    openMode()
  }

  private fun save(origin: String, fingerprint: String, ca: String?) {
    if (fingerprint != prefs.fingerprint || ca != prefs.ca) web?.forgetCertificate()
    if (origin != prefs.origin) cookies.clear()
    prefs.save(origin, fingerprint, ca)
  }

  /**
   * Asks Visor for its certificate authorities and the keys it serves with, over the connection the
   * frame already trusts, and keeps them, so a renewed or reissued certificate keeps working without
   * pairing again. Then again every six hours, or in five minutes when Visor didn't answer. Off the
   * main thread; nothing waits.
   */
  private fun refreshTrust() {
    handler.removeCallbacks(refreshTrust)
    val origin = prefs.origin ?: return
    val pin = prefs.fingerprint ?: return
    if (!origin.startsWith("https:")) return
    Thread {
      val client = VisorHttp.client(origin, pin, cookies, null, null, prefs::trusted)
      val answer = try {
        VisorApi(origin, client).authorities()
      } catch (e: VisorError) {
        null
      } finally {
        VisorHttp.close(client)
      }
      handler.post { keepTrust(origin, pin, answer) }
    }.start()
  }

  private fun keepTrust(origin: String, pin: String, answer: Handed?) {
    if (!started || origin != prefs.origin || pin != prefs.fingerprint) return
    val kept = answer?.let { Trust.keep(it, prefs.ca) }
    if (kept != null && kept != prefs.kept) {
      prefs.saveTrust(kept)
      Log.i(TAG, "Trusting Visor's certificate authority for the keys it serves with")
      // The stream says what the frame trusts as it connects, so Settings sees it at once.
      native?.reload()
    } else if (answer != null && answer.authorities.isNotEmpty() && kept == null) Log.w(TAG, "Kept the trust the frame had: Visor's authorities or keys didn't check out")
    handler.postDelayed(refreshTrust, if (answer != null) TRUST_EVERY_MS else TRUST_RETRY_MS)
  }

  /**
   * The screen's backlight, as the owner's brightness has it: a level in whole percent, or null to
   * keep the system's brightness. The web version dims its own page instead.
   */
  private fun backlight(level: Int?) {
    val attributes = window.attributes
    val brightness = level?.let { it / 100f } ?: WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
    if (attributes.screenBrightness == brightness) return
    attributes.screenBrightness = brightness
    window.attributes = attributes
  }

  private fun showMenu() {
    menuArmed = false
    web?.cancelPageTouches()
    val toggle = if (prefs.web) "Use native version" else "Use web version"
    AlertDialog.Builder(this)
      .setTitle("Visor frame")
      .setItems(arrayOf("Reload", toggle, "Android settings", "Forget pairing")) { _, which ->
        when (which) {
          0 -> native?.reload() ?: web?.retryNow()
          1 -> useWeb(!prefs.web)
          2 -> openSettings()
          else -> confirmForget()
        }
      }
      .setNegativeButton("Close", null)
      .show()
  }

  /** Switches between the native screens and the web version, and remembers the choice. */
  fun useWeb(on: Boolean) {
    if (prefs.web == on) return
    Log.i(TAG, if (on) "Switching to the web version" else "Switching to the native version")
    // The web version hands its cookie back as it closes, so close it before the native one opens.
    closeMode()
    prefs.web = on
    openMode()
  }

  private fun openSettings() {
    try {
      startActivity(Intent(Settings.ACTION_SETTINGS))
    } catch (e: RuntimeException) {
      Log.w(TAG, "No Android settings screen to open")
    }
  }

  private fun confirmForget() {
    AlertDialog.Builder(this)
      .setTitle("Forget this pairing?")
      .setMessage("The frame stops showing Visor until it's paired again. Remove it from Visor's Settings, Frame too.")
      .setPositiveButton("Forget") { _, _ -> forget() }
      .setNegativeButton("Cancel", null)
      .show()
  }

  private fun forget() {
    // The web version clears its own; the native one clears the WebView's too, which loads Chromium once.
    web?.forget() ?: WebFrame.clearWebData()
    cookies.clear()
    prefs.forget()
    Log.i(TAG, "Pairing forgotten")
    openMode()
  }

  /**
   * Gives up being the device owner, which only the owner itself can do: the one way back short of
   * a factory reset, after `dpm set-device-owner` made it one for silent updates.
   */
  @Suppress("DEPRECATION")
  private fun stopOwning() {
    if (!Installer.deviceOwner(this)) {
      Log.i(TAG, "Not the device owner")
      return
    }
    (getSystemService(DEVICE_POLICY_SERVICE) as DevicePolicyManager).clearDeviceOwnerApp(packageName)
    Log.i(TAG, "No longer the device owner")
  }

  /** Turns the Home alias on or off; the shell can't enable a component of a release app. */
  private fun setHome(home: Boolean) {
    packageManager.setComponentEnabledSetting(
      ComponentName(this, "$packageName.Home"),
      if (home) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DEFAULT,
      PackageManager.DONT_KILL_APP,
    )
    Log.i(TAG, "Home alias ${if (home) "on" else "off"}")
  }

  /** Watches for two fingers held still; every touch still reaches the screens. */
  override fun dispatchTouchEvent(e: MotionEvent): Boolean {
    if (Fades.DETAIL_FADE && (e.actionMasked == MotionEvent.ACTION_DOWN || e.actionMasked == MotionEvent.ACTION_UP)) {
      logTouch(window.decorView, if (e.actionMasked == MotionEvent.ACTION_DOWN) "down" else "up", e.rawX, e.rawY)
    }
    when (e.actionMasked) {
      // A new first finger: clear any touch the page still thinks is down (see cancelPageTouches).
      MotionEvent.ACTION_DOWN -> {
        web?.cancelPageTouches()
        native?.touched()
      }
      MotionEvent.ACTION_POINTER_DOWN -> if (e.pointerCount == 2) armMenu(e) else cancelMenu()
      MotionEvent.ACTION_MOVE -> if (menuArmed && movedTooFar(e)) cancelMenu()
      MotionEvent.ACTION_UP -> {
        cancelMenu()
        // Before the screens see it: the screen a tap brings is timed from its lift.
        native?.tapped(e.eventTime)
      }
      MotionEvent.ACTION_POINTER_UP, MotionEvent.ACTION_CANCEL -> cancelMenu()
    }
    return super.dispatchTouchEvent(e)
  }

  private fun armMenu(e: MotionEvent) {
    for (i in 0 until 2) {
      menuIds[i] = e.getPointerId(i)
      menuX[i] = e.getX(i)
      menuY[i] = e.getY(i)
    }
    menuArmed = true
    handler.removeCallbacks(openMenu)
    handler.postDelayed(openMenu, MENU_HOLD_MS)
  }

  private fun movedTooFar(e: MotionEvent): Boolean {
    for (i in 0 until 2) {
      val index = e.findPointerIndex(menuIds[i])
      if (index < 0 || hypot(e.getX(index) - menuX[i], e.getY(index) - menuY[i]) > MENU_SLOP_PX) return true
    }
    return false
  }

  private fun cancelMenu() {
    if (!menuArmed) return
    menuArmed = false
    handler.removeCallbacks(openMenu)
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) hideSystemUi() else web?.cancelPageTouches() // a dialog or another app took over mid-touch
  }

  @Suppress("DEPRECATION")
  private fun hideSystemUi() {
    window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
      or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
      or View.SYSTEM_UI_FLAG_FULLSCREEN
      or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
      or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
      or View.SYSTEM_UI_FLAG_LAYOUT_STABLE)
  }

  companion object {
    const val TAG = "VisorFrame"
    private const val MENU_HOLD_MS = 1500L
    private const val MENU_SLOP_PX = 60f
    private const val TRUST_EVERY_MS = 6 * 60 * 60_000L
    private const val TRUST_RETRY_MS = 5 * 60_000L
  }
}
