package com.visor.frame.camera

import android.app.Activity
import android.net.http.SslError
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.ViewGroup
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.widget.FrameLayout
import com.visor.frame.MainActivity
import com.visor.frame.Trusted
import com.visor.frame.net.FrameCookies
import com.visor.frame.net.HandlerScheduler
import com.visor.frame.ui.CameraHost
import com.visor.frame.web.VisorWebClient
import com.visor.frame.web.shareCookies
import com.visor.frame.web.visorWebView

class CameraWebHost(
  private val activity: Activity,
  private val origin: String,
  private val pin: String,
  private val cookies: FrameCookies,
  private val trusted: () -> Trusted,
) : CameraHost {
  private val handler = Handler(Looper.getMainLooper())
  private var web: WebView? = null
  private var loaded: String? = null
  private var ringFit = false

  private var failed: String? = null
  private var retryMs = FIRST_RETRY_MS
  private val retry = Runnable {
    val view = web
    val entity = failed
    if (view != null && entity != null && view.parent != null) load(view, entity)
  }

  var ringSlot: FrameLayout? = null

  var onStreaming: (Boolean) -> Unit = {}

  private val lifecycle = CameraLifecycle<FrameLayout>(
    scheduler = HandlerScheduler(handler),
    place = ::place,
    destroy = ::destroyWeb,
  )

  val streaming: Boolean get() = lifecycle.streaming

  override fun show(slot: FrameLayout, entity: String) = lifecycle.show(slot, entity)

  override fun hide(slot: FrameLayout) = lifecycle.hide(slot)

  fun ring(entity: String?) = lifecycle.ring(entity)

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

  private fun create(): WebView {
    val view = visorWebView(activity)
    shareCookies(cookies, origin)
    view.setBackgroundColor(0)
    view.settings.apply {
      useWideViewPort = false
      loadWithOverviewMode = false
      textZoom = 100
      setSupportZoom(false)
    }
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

  private inner class Client : VisorWebClient({ origin }, { pin }, trusted) {
    override fun certificateRefused(error: SslError) {
      Log.w(MainActivity.TAG, "Camera view refused a certificate that doesn't match the pairing")
    }

    override fun onPageFinished(view: WebView, url: String) {
      if (view !== web || !onOrigin(url)) return
      view.evaluateJavascript(CameraPage.fitScript(ringFit), null)
      if (failed == null) retryMs = FIRST_RETRY_MS
    }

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
