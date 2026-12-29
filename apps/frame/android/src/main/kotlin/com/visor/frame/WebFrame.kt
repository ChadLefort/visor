package com.visor.frame

import android.app.Activity
import android.net.http.SslError
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.InputDevice
import android.view.MotionEvent
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebStorage
import android.webkit.WebView
import android.widget.FrameLayout
import com.visor.frame.generated.FrameWire
import com.visor.frame.net.FrameCookies
import com.visor.frame.ui.MessageView
import com.visor.frame.ui.Ui
import com.visor.frame.web.VisorWebClient
import com.visor.frame.web.shareCookies
import com.visor.frame.web.visorWebView
import okhttp3.Cookie
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

class WebFrame(
  private val activity: Activity,
  private val cookies: FrameCookies,
  private val origin: () -> String?,
  private val fingerprint: () -> String?,
  private val trusted: () -> Trusted,
) {
  private val handler = Handler(Looper.getMainLooper())
  private val ui = Ui(activity)
  val root: FrameLayout = ui.layer()
  private val message = MessageView(ui) { retryNow() }
  private var web: WebView? = null
  private var currentUrl: String? = null
  // The loaded page still carries the one-time pairing code in its fragment.
  private var pairing = false
  private var failed = false
  private var autoRetry = false
  private var retryMs = RETRY_MIN_MS
  private var resumed = false

  private val retry = Runnable { if (resumed) currentUrl?.let(::load) }
  private val flushCookies = Runnable { CookieManager.getInstance().flush() }

  init {
    ui.bind(root) { root.setBackgroundColor(it["bg"]) }
    root.addView(message.view, FrameLayout.LayoutParams(-1, -1))
  }

  fun open() {
    pairing = false
    val current = origin()
    if (current != null && fingerprint() != null) {
      shareCookies(cookies, current)
      load(FrameSetup.pageUrl(current))
    } else showPairing(null)
  }

  fun pair(setup: FrameSetup) {
    load(setup.pairUrl())
    pairing = true
  }

  fun refused(reason: String) {
    if (origin() == null) showPairing("That setup code didn't work: $reason. Make a new one in Visor.")
  }

  fun resume() {
    resumed = true
    web?.onResume()
    web?.resumeTimers()
    if (failed && autoRetry) handler.post(retry)
  }

  fun pause() {
    resumed = false
    handler.removeCallbacks(retry)
    web?.onPause()
    web?.pauseTimers()
    CookieManager.getInstance().flush()
  }

  fun destroy() {
    handler.removeCallbacksAndMessages(null)
    origin()?.let(::takeWebCookie)
    destroyWeb()
  }

  /** The certificate changed: Chromium remembers a proceeded one for the process's life. */
  fun forgetCertificate() {
    web?.clearSslPreferences()
  }

  fun forget() {
    handler.removeCallbacks(retry)
    handler.removeCallbacks(flushCookies)
    currentUrl = null
    pairing = false
    failed = false
    autoRetry = false
    retryMs = RETRY_MIN_MS
    web?.clearSslPreferences()
    destroyWeb()
    CookieManager.getInstance().removeAllCookies(null)
    CookieManager.getInstance().flush()
    WebStorage.getInstance().deleteAllData()
    showPairing(null)
  }

  fun retryNow() {
    retryMs = RETRY_MIN_MS
    currentUrl?.let(::load) ?: open()
  }

  /**
   * Loads a page. `failed` is cleared here rather than in onPageStarted, since WebView may report a
   * failed load's error before or after its start.
   */
  private fun load(url: String) {
    currentUrl = url
    failed = false
    handler.removeCallbacks(retry)
    CookieManager.getInstance().flush()
    (web ?: createWeb()).loadUrl(url)
  }

  private fun createWeb(): WebView {
    val view = visorWebView(activity)
    view.setBackgroundColor(ui.tokens["bg"])
    view.webViewClient = Client()
    root.addView(view, 0, FrameLayout.LayoutParams(-1, -1))
    if (!resumed) view.onPause()
    web = view
    return view
  }

  private fun destroyWeb() {
    val view = web ?: return
    root.removeView(view)
    view.destroy()
    web = null
  }

  private fun loadFailed(title: String, body: String) {
    Log.w(MainActivity.TAG, "$title, retrying in $retryMs ms")
    failed = true
    autoRetry = true
    message.show(title, "$body Trying again in ${retryMs / 1000} seconds.", currentPage(), canRetry = true)
    handler.removeCallbacks(retry)
    if (resumed) handler.postDelayed(retry, retryMs)
    retryMs = (retryMs * 2).coerceAtMost(RETRY_MAX_MS)
  }

  private fun showCertificateChanged() {
    failed = true
    autoRetry = false
    handler.removeCallbacks(retry)
    message.certificateChanged(currentPage())
  }

  private fun currentPage() = origin()?.let(FrameSetup::pageUrl)

  private fun showPairing(problem: String?) =
    message.pair(MessageView.PAIR_TITLE, (problem?.let { "$it\n\n" } ?: "") + MessageView.PAIR_STEPS)

  private inner class Client : VisorWebClient(origin, fingerprint, trusted) {
    override fun onPageFinished(view: WebView, url: String) {
      if (failed) return
      message.hide()
      retryMs = RETRY_MIN_MS
      autoRetry = false
      if (!pairing) return
      // The code is used now: later reloads and retries open the plain page, and the new cookie is
      // flushed once the page has posted the code, so a power cut doesn't lose it.
      pairing = false
      currentUrl = currentPage()
      handler.removeCallbacks(flushCookies)
      handler.postDelayed(flushCookies, PAIR_FLUSH_MS)
    }

    override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
      if (!request.isForMainFrame || failed) return
      Log.w(MainActivity.TAG, "Frame page failed to load (${error.errorCode})")
      loadFailed("Can't reach Visor", "Check that Visor is running and the frame is on Wi-Fi.")
    }

    override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
      val status = response.statusCode
      if (!request.isForMainFrame || status < 500 || failed) return
      Log.w(MainActivity.TAG, "Frame page answered $status")
      loadFailed("Can't reach Visor", "Visor answered with an error.")
    }

    override fun certificateRefused(error: SslError) {
      Log.w(MainActivity.TAG, "Refused a certificate that doesn't match the pairing")
      if (withoutFragment(currentUrl) == withoutFragment(error.url)) showCertificateChanged()
    }

    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
      // Called on API 26 and later only. On Android 6 the renderer runs in the app's process, so a
      // crash ends the app and Android restarts it as Home, or at the next boot.
      Log.w(MainActivity.TAG, "WebView renderer gone (crashed: ${detail.didCrash()}), starting a new one")
      if (view != web) return true
      destroyWeb()
      open()
      return true
    }
  }

  /**
   * Ends any touch the page thinks is still down. On frames like the PF1007L, WebView sometimes
   * kept the second finger of the hold "down" after the menu opened, so every later tap arrived as
   * a second finger. A cancel naming every pointer id resets it; with no touch active it does nothing.
   */
  fun cancelPageTouches() {
    val view = web ?: return
    val props = Array(CANCEL_POINTER_IDS) { i -> MotionEvent.PointerProperties().apply { id = i; toolType = MotionEvent.TOOL_TYPE_FINGER } }
    val coords = Array(CANCEL_POINTER_IDS) { MotionEvent.PointerCoords() }
    val now = SystemClock.uptimeMillis()
    val cancel = MotionEvent.obtain(now, now, MotionEvent.ACTION_CANCEL, CANCEL_POINTER_IDS, props, coords, 0, 0, 1f, 1f, 0, 0, InputDevice.SOURCE_TOUCHSCREEN, 0)
    view.dispatchTouchEvent(cancel)
    cancel.recycle()
  }

  private fun takeWebCookie(origin: String) = importCookie(origin, cookies)

  companion object {
    private const val RETRY_MIN_MS = 5000L
    private const val RETRY_MAX_MS = 60000L
    private const val PAIR_FLUSH_MS = 15000L
    private const val CANCEL_POINTER_IDS = 10
    const val FRAME_COOKIE = FrameWire.COOKIE

    fun clearWebData() {
      CookieManager.getInstance().removeAllCookies(null)
      CookieManager.getInstance().flush()
      WebStorage.getInstance().deleteAllData()
    }

    fun importCookie(origin: String, cookies: FrameCookies) {
      val url = "$origin${FrameWire.API_PATH}/".toHttpUrlOrNull() ?: return
      val header = CookieManager.getInstance().getCookie(url.toString()) ?: return
      val value = header.split(';').map { it.trim() }.firstOrNull { it.startsWith("$FRAME_COOKIE=") }?.substringAfter('=') ?: return
      if (cookies.all().any { it.name == FRAME_COOKIE && it.value == value }) return
      val cookie = Cookie.Builder().name(FRAME_COOKIE).value(value).hostOnlyDomain(url.host).path(FrameWire.API_PATH).httpOnly()
        .apply { if (url.isHttps) secure() }.build()
      cookies.replace(url, listOf(cookie))
    }

    private fun withoutFragment(url: String?) = url?.substringBefore('#') ?: ""
  }
}
