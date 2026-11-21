package com.visor.frame.camera

import android.annotation.SuppressLint
import android.app.Activity
import android.net.http.SslError
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import com.visor.frame.FrameSetup
import com.visor.frame.MainActivity
import com.visor.frame.Trust
import com.visor.frame.WebFrame
import com.visor.frame.net.FrameCookies
import com.visor.frame.net.Scheduler
import com.visor.frame.ui.CameraHost
import java.io.ByteArrayInputStream
import java.security.cert.X509Certificate

/**
 * Plays cameras for the native frame: one WebView on Visor's camera page, made only while a camera
 * is on screen and destroyed 10 seconds after the last one goes. It trusts only Visor's
 * certificates (see [Trust]) and only Visor's origin, as the web version does, and carries the frame's cookie.
 * Cards get it while their tab shows; the doorbell's full-screen view, [ringSlot], comes first.
 */
class CameraWebHost(
  private val activity: Activity,
  private val origin: String,
  private val pin: String,
  private val cookies: FrameCookies,
  private val authorities: () -> List<X509Certificate>,
) : CameraHost {
  private val handler = Handler(Looper.getMainLooper())
  private var web: WebView? = null
  private var loaded: String? = null
  // Whether the page fits the whole picture, for the doorbell's view, rather than covering a card.
  private var ringFit = false

  // A camera page that failed to load, as when the network dropped: it's loaded again while a
  // camera still shows, from 5 seconds apart up to a minute, never left on WebView's error page.
  private var failed: String? = null
  private var retryMs = FIRST_RETRY_MS
  private val retry = Runnable {
    val view = web
    val entity = failed
    if (view != null && entity != null && view.parent != null) load(view, entity)
  }

  /** The doorbell's full-screen view, where the camera goes while it rings. */
  var ringSlot: FrameLayout? = null

  /** Hears whether a camera is on screen, so the frame can rest everything behind it. */
  var onStreaming: (Boolean) -> Unit = {}

  private val lifecycle = CameraLifecycle<FrameLayout>(
    scheduler = object : Scheduler {
      override fun post(run: Runnable) {
        handler.post(run)
      }

      override fun postDelayed(run: Runnable, ms: Long) {
        handler.postDelayed(run, ms)
      }

      override fun cancel(run: Runnable) = handler.removeCallbacks(run)
    },
    place = ::place,
    destroy = ::destroyWeb,
  )

  val streaming: Boolean get() = lifecycle.streaming

  override fun show(slot: FrameLayout, entity: String) = lifecycle.show(slot, entity)

  override fun hide(slot: FrameLayout) = lifecycle.hide(slot)

  /** The doorbell's camera fills [ringSlot], or with null, goes back to the cards. */
  fun ring(entity: String?) = lifecycle.ring(entity)

  /** The frame left the screen: no camera streams behind it. */
  fun stop() = lifecycle.stop()

  private fun place(placement: Placement<FrameLayout>?) {
    val view = web
    if (placement == null) {
      (view?.parent as? ViewGroup)?.removeView(view)
      onStreaming(false)
      return
    }
    val container = placement.slot ?: ringSlot ?: return
    val shown = view ?: create()
    if (shown.parent !== container) {
      (shown.parent as? ViewGroup)?.removeView(shown)
      container.addView(shown, FrameLayout.LayoutParams(-1, -1))
    }
    val ring = placement.slot == null
    if (loaded != placement.entity) {
      ringFit = ring
      retryMs = FIRST_RETRY_MS
      load(shown, placement.entity)
    } else if (ring != ringFit) {
      ringFit = ring
      shown.evaluateJavascript(CameraPage.fitScript(ring), null)
    }
    onStreaming(true)
  }

  private fun load(view: WebView, entity: String) {
    handler.removeCallbacks(retry)
    failed = null
    loaded = entity
    view.loadUrl(CameraPage.url(origin, entity, ringFit))
  }

  @SuppressLint("SetJavaScriptEnabled")
  private fun create(): WebView {
    shareCookie()
    val view = WebView(activity)
    // See-through, so the page's video sits on the card's or the doorbell view's theme background.
    view.setBackgroundColor(0)
    view.settings.apply {
      javaScriptEnabled = true
      domStorageEnabled = true
      mediaPlaybackRequiresUserGesture = false
      // The page lays out at the view's own size, never a wide desktop viewport zoomed out.
      useWideViewPort = false
      loadWithOverviewMode = false
      textZoom = 100
      setSupportZoom(false)
      allowFileAccess = false
      allowContentAccess = false
      setGeolocationEnabled(false)
      setSupportMultipleWindows(false)
      javaScriptCanOpenWindowsAutomatically = false
      mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
    }
    CookieManager.getInstance().setAcceptThirdPartyCookies(view, false)
    if (Build.VERSION.SDK_INT >= 26) view.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true)
    // The camera page has nothing to tap that the frame needs; the card and the doorbell view take touches.
    view.isFocusable = false
    view.webViewClient = Client()
    web = view
    made = true
    return view
  }

  private fun destroyWeb() {
    val view = web ?: return
    handler.removeCallbacks(retry)
    web = null
    loaded = null
    failed = null
    (view.parent as? ViewGroup)?.removeView(view)
    view.stopLoading()
    view.destroy()
  }

  /** The native side's frame cookie, for the page's requests to Visor's camera routes. */
  private fun shareCookie() {
    val manager = CookieManager.getInstance()
    manager.setAcceptCookie(true)
    for (cookie in cookies.all()) manager.setCookie("$origin${cookie.path}", cookie.toString())
    manager.flush()
  }

  private fun onOrigin(url: String?) = FrameSetup.sameOrigin(origin, url)

  companion object {
    private const val FIRST_RETRY_MS = 5_000L
    private const val LAST_RETRY_MS = 60_000L

    /**
     * Whether this process has made a camera WebView, which loads Chromium: a launch then has to
     * turn WebView debugging off itself, since the flag lasts for the process.
     */
    var made = false
      private set
  }

  private inner class Client : WebViewClient() {
    @Deprecated("API 24's request overload calls this one by default, so it covers every version.")
    override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean = !onOrigin(url)

    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
      val scheme = request.url.scheme
      val http = scheme.equals("http", ignoreCase = true) || scheme.equals("https", ignoreCase = true)
      if (!http || onOrigin(request.url.toString())) return null
      return WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", emptyMap(), ByteArrayInputStream(ByteArray(0)))
    }

    @SuppressLint("WebViewClientOnReceivedSslError")
    override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
      // Visor's LAN certificate is its own: only the pinned one, or one its authorities signed, on
      // Visor's origin passes.
      if (onOrigin(error.url) && Trust(pin, authorities()).accepts(WebFrame.der(error.certificate))) handler.proceed()
      else {
        handler.cancel()
        Log.w(MainActivity.TAG, "Camera view refused a certificate that doesn't match the pairing")
      }
    }

    // A move between a card and the doorbell's view while the page was loading still takes.
    override fun onPageFinished(view: WebView, url: String) {
      if (view !== web || !onOrigin(url)) return
      view.evaluateJavascript(CameraPage.fitScript(ringFit), null)
      if (failed == null) retryMs = FIRST_RETRY_MS
    }

    // A page that didn't load shows nothing rather than WebView's error page, and loads again soon.
    override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
      if (!request.isForMainFrame || view !== web) return
      failed = loaded ?: failed
      loaded = null
      view.loadUrl("about:blank")
      handler.removeCallbacks(retry)
      handler.postDelayed(retry, retryMs)
      retryMs = minOf(retryMs * 2, LAST_RETRY_MS)
    }

    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
      // API 26 and later only; on Android 6 the renderer shares the app's process.
      if (view === web) {
        web = null
        loaded = null
        (view.parent as? ViewGroup)?.removeView(view)
      }
      view.destroy()
      return true
    }
  }
}
