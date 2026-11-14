package com.visor.frame.net

import com.visor.frame.FrameSetup
import com.visor.frame.Pin
import java.io.File
import java.io.IOException
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.concurrent.TimeUnit
import javax.net.ssl.HostnameVerifier
import javax.net.ssl.SSLContext
import javax.net.ssl.X509TrustManager
import okhttp3.Cache
import okhttp3.CookieJar
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Response

/** Visor presented a certificate other than the one the setup code pinned. */
class PinMismatch : CertificateException("Visor's certificate isn't the one this frame was paired with")

/**
 * Trusts exactly one certificate: the one whose DER bytes hash to the pin. No CA, no expiry check,
 * so a frame whose clock reset after a power cut still reaches Visor, and nothing else ever passes.
 */
class PinnedTrust(private val pin: String) : X509TrustManager {
  override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) =
    throw CertificateException("The frame takes no client certificates")

  override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
    val leaf = chain?.firstOrNull() ?: throw PinMismatch()
    if (!Pin.matches(pin, leaf.encoded)) throw PinMismatch()
  }

  override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
}

/** Whether a failure, or anything that caused it, is a refused pin. */
fun Throwable.isPinMismatch(): Boolean = generateSequence(this) { it.cause }.take(10).any { it is PinMismatch }

/**
 * Refuses every request off Visor's origin, the native side of the WebView's origin lock, and names
 * that origin the way Visor's own page would: LAN sharing refuses a write that carries no `Origin`.
 */
class OriginLock(private val origin: String, app: String? = null) : Interceptor {
  /** The app's version, as `x-visor-frame-app` carries it to Visor's Settings, or none if it isn't one. */
  private val app = app?.takeIf { APP.matches(it) }

  override fun intercept(chain: Interceptor.Chain): Response {
    val request = chain.request()
    if (!FrameSetup.sameOrigin(origin, request.url.toString())) throw IOException("Blocked a request away from Visor")
    val builder = request.newBuilder().header("Origin", origin).header("Sec-Fetch-Site", "same-origin")
    app?.let { builder.header(APP_HEADER, it) }
    return chain.proceed(builder.build())
  }

  companion object {
    /** `FRAME_APP_HEADER`. */
    const val APP_HEADER = "x-visor-frame-app"
    private val APP = Regex("^[0-9A-Za-z.+-]{1,20}$")
  }
}

object VisorHttp {
  /** Photos are immutable by id and size, so this keeps the album across restarts. */
  private const val PHOTO_CACHE_BYTES = 48L * 1024 * 1024

  private var shared: Pair<String, OkHttpClient>? = null

  /**
   * The process's one client for a pairing. A new origin or pin closes the old one, its cache,
   * connections and threads, so two caches never share the folder.
   */
  @Synchronized
  fun shared(origin: String, pin: String, cookies: CookieJar, cacheDir: File, app: String? = null): OkHttpClient {
    val key = "$origin $pin"
    shared?.let { (kept, client) -> if (kept == key) return client else close(client) }
    return client(origin, pin, cookies, cacheDir, app).also { shared = key to it }
  }

  private fun close(client: OkHttpClient) {
    client.dispatcher.executorService.shutdown()
    client.connectionPool.evictAll()
    try {
      client.cache?.close()
    } catch (e: IOException) {
      // A cache that won't close is dropped with the client.
    }
  }

  /**
   * The one client for Visor's origin: pinned TLS for https (http only to loopback, for
   * development, which FrameSetup already enforces), no redirects, the origin lock, the frame's
   * cookie and a disk cache that keeps photos.
   */
  fun client(origin: String, pin: String, cookies: CookieJar, cacheDir: File?, app: String? = null): OkHttpClient {
    val builder = OkHttpClient.Builder()
      .connectTimeout(10, TimeUnit.SECONDS)
      .readTimeout(20, TimeUnit.SECONDS)
      .writeTimeout(20, TimeUnit.SECONDS)
      .followRedirects(false)
      .followSslRedirects(false)
      .retryOnConnectionFailure(true)
      .cookieJar(cookies)
      .addInterceptor(OriginLock(origin, app))
    if (cacheDir != null) builder.cache(Cache(cacheDir, PHOTO_CACHE_BYTES))
    val host = origin.toHttpUrlOrNull()?.host
    if (origin.startsWith("https:")) {
      val trust = PinnedTrust(pin)
      val tls = SSLContext.getInstance("TLS").apply { init(null, arrayOf(trust), null) }
      builder.sslSocketFactory(tls.socketFactory, trust)
      // The pin already proved it's Visor; the certificate names whatever Visor made it for.
      builder.hostnameVerifier(HostnameVerifier { hostname, _ -> hostname.equals(host, ignoreCase = true) })
    }
    return builder.build()
  }
}
