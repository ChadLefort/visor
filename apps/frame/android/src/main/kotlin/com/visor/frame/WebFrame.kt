package com.visor.frame

import android.annotation.SuppressLint
import android.app.Activity
import android.net.http.SslCertificate
import android.net.http.SslError
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.InputDevice
import android.view.MotionEvent
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import com.visor.frame.generated.FrameWire
import com.visor.frame.net.FrameCookies
import com.visor.frame.ui.MessageView
import com.visor.frame.ui.Ui
import java.io.ByteArrayInputStream
import java.security.cert.CertificateEncodingException
import java.security.cert.X509Certificate
import okhttp3.Cookie
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/**
 * The web version: one full-screen WebView on Visor's frame page, `<origin>/frame/`, as the Java
 * kiosk was, trusting only Visor's certificates (see [Trust]) and only Visor's origin. The owner menu switches
 * to it; the native screens are the default. Nothing here runs while the page is idle: the only
 * timer is the retry after a failed load.
 */
class WebFrame(
  private val activity: Activity,
  private val cookies: FrameCookies,
  private val origin: () -> String?,
  private val fingerprint: () -> String?,
  private val authorities: () -> List<X509Certificate>,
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
  // Whether a failed load retries by itself; a refused certificate waits for the owner.
  private var autoRetry = false
  private var retryMs = RETRY_MIN_MS
  private var resumed = false

  private val retry = Runnable { if (resumed) currentUrl?.let(::load) }
  private val flushCookies = Runnable { CookieManager.getInstance().flush() }

  init {
    ui.bind(root) { root.setBackgroundColor(it["bg"]) }
    root.addView(message.view, FrameLayout.LayoutParams(-1, -1))
  }

  /** Opens the frame page for the saved pairing, or the pair screen without one. */
  fun open() {
    pairing = false
    val current = origin()
    if (current != null && fingerprint() != null) {
      shareNativeCookie(current)
      load(FrameSetup.pageUrl(current))
    } else showPairing(null)
  }

  /** Opens the page once with a setup's pairing code; the page trades it for the cookie. */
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
    // The native screens take over with the page's cookie, in case the page paired the frame.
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

  @SuppressLint("SetJavaScriptEnabled")
  private fun createWeb(): WebView {
    val view = WebView(activity)
    view.setBackgroundColor(ui.tokens["bg"])
    view.settings.apply {
      javaScriptEnabled = true
      domStorageEnabled = true
      mediaPlaybackRequiresUserGesture = false
      allowFileAccess = false
      allowContentAccess = false
      @Suppress("DEPRECATION")
      allowFileAccessFromFileURLs = false
      @Suppress("DEPRECATION")
      allowUniversalAccessFromFileURLs = false
      setGeolocationEnabled(false)
      @Suppress("DEPRECATION")
      saveFormData = false
      setSupportMultipleWindows(false)
      javaScriptCanOpenWindowsAutomatically = false
      mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
    }
    CookieManager.getInstance().apply {
      setAcceptCookie(true)
      setAcceptThirdPartyCookies(view, false)
    }
    // Keep the renderer alive when memory runs low while the page is on screen.
    if (Build.VERSION.SDK_INT >= 26) view.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true)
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

  private fun onOrigin(url: String?) = FrameSetup.sameOrigin(origin(), url)

  /** Shows why the page didn't load and retries after 5 s, doubling to 60 s until a load succeeds. */
  private fun loadFailed(title: String, body: String) {
    Log.w(MainActivity.TAG, "$title, retrying in $retryMs ms")
    failed = true
    autoRetry = true
    message.show(title, "$body Trying again in ${retryMs / 1000} seconds.", currentPage(), canRetry = true)
    handler.removeCallbacks(retry)
    if (resumed) handler.postDelayed(retry, retryMs)
    retryMs = (retryMs * 2).coerceAtMost(RETRY_MAX_MS)
  }

  /** A certificate that isn't the pinned one won't change by retrying, so wait for the owner. */
  private fun certificateRefused() {
    failed = true
    autoRetry = false
    handler.removeCallbacks(retry)
    message.show(
      "Visor's certificate changed",
      "This frame doesn't trust the certificate Visor presented. Pair it again from Visor, Settings, Frame, or try again if Visor's certificate is back.",
      currentPage(),
      canRetry = true,
    )
  }

  /** The page's address for the screen, never with the pairing code. */
  private fun currentPage() = origin()?.let(FrameSetup::pageUrl)

  private fun showPairing(problem: String?) = message.show(
    "Pair this frame with Visor",
    (problem?.let { "$it\n\n" } ?: "") +
      "In Visor, open Settings, Frame and make a setup code. Then run the command it shows from a computer connected to this frame:",
    MessageView.pairCommand(activity.packageName),
  )

  private inner class Client : WebViewClient() {
    @Deprecated("API 24's request overload calls this one by default, so it covers every version.")
    override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean {
      if (onOrigin(url)) return false
      Log.w(MainActivity.TAG, "Blocked navigation away from Visor")
      return true
    }

    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
      val url = request.url
      val scheme = url.scheme
      val http = scheme.equals("http", ignoreCase = true) || scheme.equals("https", ignoreCase = true)
      if (!http || onOrigin(url.toString())) return null
      return WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", emptyMap(), ByteArrayInputStream(ByteArray(0)))
    }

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
      // A refused certificate already said why.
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

    @SuppressLint("WebViewClientOnReceivedSslError")
    override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
      // Visor's LAN certificate is its own, so every load lands here: proceed only for the pinned
      // certificate, or one Visor's authorities signed, on Visor's origin. Neither checks dates, so
      // a frame whose clock is wrong after a power cut still reaches Visor.
      if (onOrigin(error.url) && Trust(fingerprint(), authorities()).accepts(der(error.certificate))) {
        handler.proceed()
        return
      }
      handler.cancel()
      Log.w(MainActivity.TAG, "Refused a certificate that doesn't match the pairing")
      if (withoutFragment(currentUrl) == withoutFragment(error.url)) certificateRefused()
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

  /** Hands the native side's frame cookie to the WebView, so the page is paired too. */
  private fun shareNativeCookie(origin: String) {
    val manager = CookieManager.getInstance()
    for (cookie in cookies.all()) manager.setCookie("$origin${cookie.path}", cookie.toString())
    manager.flush()
  }

  /** Takes the page's frame cookie for the native side, when the page has one. */
  private fun takeWebCookie(origin: String) = importCookie(origin, cookies)

  companion object {
    private const val RETRY_MIN_MS = 5000L
    private const val RETRY_MAX_MS = 60000L
    private const val PAIR_FLUSH_MS = 15000L
    private const val CANCEL_POINTER_IDS = 10
    const val FRAME_COOKIE = FrameWire.COOKIE

    /** Clears the WebView's cookies and storage, as forgetting the pairing does. */
    fun clearWebData() {
      CookieManager.getInstance().removeAllCookies(null)
      CookieManager.getInstance().flush()
      WebStorage.getInstance().deleteAllData()
    }

    /**
     * Copies the WebView's frame cookie into the native cookie jar: when the owner leaves the web
     * version, and once after an update from the WebView-only kiosk, so neither needs pairing again.
     */
    fun importCookie(origin: String, cookies: FrameCookies) {
      val url = "$origin${FrameWire.API_PATH}/".toHttpUrlOrNull() ?: return
      val header = CookieManager.getInstance().getCookie(url.toString()) ?: return
      val value = header.split(';').map { it.trim() }.firstOrNull { it.startsWith("$FRAME_COOKIE=") }?.substringAfter('=') ?: return
      if (cookies.all().any { it.name == FRAME_COOKIE && it.value == value }) return
      val cookie = Cookie.Builder().name(FRAME_COOKIE).value(value).hostOnlyDomain(url.host).path(FrameWire.API_PATH).httpOnly()
        .apply { if (url.isHttps) secure() }.build()
      cookies.replace(url, listOf(cookie))
    }

    /**
     * The certificate's DER bytes. API 29 exposes the X509Certificate; before that, saveState's
     * bundle carries the same DER under "x509-certificate" (present in API 23's SslCertificate,
     * which Chromium's WebView builds from the X509Certificate).
     */
    fun der(certificate: SslCertificate?): ByteArray? {
      if (certificate == null) return null
      if (Build.VERSION.SDK_INT >= 29) {
        return try {
          certificate.x509Certificate?.encoded
        } catch (e: CertificateEncodingException) {
          null
        }
      }
      return SslCertificate.saveState(certificate)?.getByteArray("x509-certificate")
    }

    private fun withoutFragment(url: String?) = url?.substringBefore('#') ?: ""
  }
}
