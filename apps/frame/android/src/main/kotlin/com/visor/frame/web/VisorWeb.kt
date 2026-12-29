package com.visor.frame.web

import android.annotation.SuppressLint
import android.app.Activity
import android.net.http.SslCertificate
import android.net.http.SslError
import android.os.Build
import android.util.Log
import android.webkit.CookieManager
import android.webkit.SslErrorHandler
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import com.visor.frame.FrameSetup
import com.visor.frame.MainActivity
import com.visor.frame.Trust
import com.visor.frame.Trusted
import com.visor.frame.net.FrameCookies
import java.io.ByteArrayInputStream
import java.security.cert.CertificateEncodingException

@SuppressLint("SetJavaScriptEnabled")
fun visorWebView(activity: Activity): WebView {
  val view = WebView(activity)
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
  if (Build.VERSION.SDK_INT >= 26) view.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true)
  return view
}

fun shareCookies(cookies: FrameCookies, origin: String) {
  val manager = CookieManager.getInstance()
  for (cookie in cookies.all()) manager.setCookie("$origin${cookie.path}", cookie.toString())
  manager.flush()
}

abstract class VisorWebClient(
  private val origin: () -> String?,
  private val pin: () -> String?,
  private val trusted: () -> Trusted,
) : WebViewClient() {
  protected abstract fun certificateRefused(error: SslError)

  protected fun onOrigin(url: String?) = FrameSetup.sameOrigin(origin(), url)

  @Deprecated("API 24's request overload calls this one by default, so it covers every version.")
  final override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean {
    if (onOrigin(url)) return false
    Log.w(MainActivity.TAG, "Blocked navigation away from Visor")
    return true
  }

  final override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
    val url = request.url
    val scheme = url.scheme
    val http = scheme.equals("http", ignoreCase = true) || scheme.equals("https", ignoreCase = true)
    if (!http || onOrigin(url.toString())) return null
    return WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", emptyMap(), ByteArrayInputStream(ByteArray(0)))
  }

  @SuppressLint("WebViewClientOnReceivedSslError")
  final override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
    // oxlint-disable-next-line visor/comments -- why Android's own certificate check can't pass
    // Visor's LAN certificate is its own, so every load lands here: proceed only for the pinned
    // certificate, or one Visor's authorities signed for a key Visor serves with, on Visor's
    // origin. Neither checks dates, so a frame whose clock is wrong after a power cut still
    // reaches Visor.
    if (onOrigin(error.url) && Trust(pin(), trusted()).accepts(der(error.certificate))) {
      handler.proceed()
      return
    }
    handler.cancel()
    certificateRefused(error)
  }

  // oxlint-disable-next-line visor/comments -- what each Android version exposes
  /**
   * The certificate's DER bytes. API 29 exposes the X509Certificate; before that, saveState's
   * bundle carries the same DER under "x509-certificate" (present in API 23's SslCertificate,
   * which Chromium's WebView builds from the X509Certificate).
   */
  private fun der(certificate: SslCertificate?): ByteArray? {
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
}
