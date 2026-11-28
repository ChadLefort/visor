package com.visor.frame.net

import com.visor.frame.FrameSetup
import com.visor.frame.Trust
import com.visor.frame.Trusted
import com.visor.frame.generated.FrameWire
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

/** Visor presented a certificate the frame doesn't trust: not the pinned one, nor one its authorities signed for its key. */
class PinMismatch : CertificateException("Visor's certificate isn't one this frame trusts")

/**
 * Trusts the certificate whose DER bytes hash to the pin, and a server certificate one of Visor's
 * certificate authorities signed for a key Visor serves with (see [Trust]). No system roots and no
 * expiry check, so a frame whose clock reset after a power cut still reaches Visor, and nothing
 * else ever passes.
 */
class VisorTrust(private val pin: String, private val trusted: () -> Trusted) : X509TrustManager {
  override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) =
    throw CertificateException("The frame takes no client certificates")

  override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
    val leaf = chain?.firstOrNull() ?: throw PinMismatch()
    if (!Trust(pin, trusted()).accepts(leaf.encoded)) throw PinMismatch()
  }

  override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
}

/** Whether a failure, or anything that caused it, is a refused pin. */
fun Throwable.isPinMismatch(): Boolean = generateSequence(this) { it.cause }.take(10).any { it is PinMismatch }

/**
 * What the app says of itself on every request, for Visor's Settings, Frame: its version, its
 * Android version code, and the SHA-256 of the certificate it's signed with, which Visor compares
 * with an APK's before it offers it as an update.
 */
data class AppBuild(val version: String?, val code: Int? = null, val signer: String? = null)

/**
 * Refuses every request off Visor's origin, the native side of the WebView's origin lock, and names
 * that origin the way Visor's own page would: LAN sharing refuses a write that carries no `Origin`.
 */
class OriginLock(
  private val origin: String,
  app: AppBuild? = null,
  private val trusted: () -> Trusted = { NONE },
) : Interceptor {
  /** Each part of the app's build only if Visor would take it as it is. */
  private val version = app?.version?.takeIf { APP.matches(it) }
  private val code = app?.code?.takeIf { it in 1..2_100_000_000 }?.toString()
  private val signer = app?.signer?.takeIf { SIGNER.matches(it) }

  override fun intercept(chain: Interceptor.Chain): Response {
    val request = chain.request()
    if (!FrameSetup.sameOrigin(origin, request.url.toString())) throw IOException("Blocked a request away from Visor")
    val builder = request.newBuilder().header("Origin", origin).header("Sec-Fetch-Site", "same-origin")
    version?.let { builder.header(FrameWire.APP_HEADER, it) }
    code?.let { builder.header(FrameWire.BUILD_HEADER, it) }
    signer?.let { builder.header(FrameWire.SIGNER_HEADER, it) }
    Trust.fingerprints(trusted().authorities).takeIf { it.isNotEmpty() }?.let { builder.header(FrameWire.CA_HEADER, it.joinToString(",")) }
    return chain.proceed(builder.build())
  }

  companion object {
    private val APP = Regex("^[0-9A-Za-z.+-]{1,20}$")
    private val SIGNER = Regex("^[0-9a-f]{64}$")
  }
}

/** Nothing handed over yet: only the pin passes. */
private val NONE = Trusted(emptyList(), emptyList())

object VisorHttp {
  /** Photos are immutable by id and size, so this keeps the album across restarts. */
  private const val PHOTO_CACHE_BYTES = 48L * 1024 * 1024

  private var shared: Pair<String, OkHttpClient>? = null

  /**
   * The process's one client for a pairing. A new origin or pin closes the old one, its cache,
   * connections and threads, so two caches never share the folder. What Visor handed over is read
   * at each handshake, so new keys and authorities need no new client.
   */
  @Synchronized
  fun shared(
    origin: String,
    pin: String,
    cookies: CookieJar,
    cacheDir: File,
    app: AppBuild? = null,
    trusted: () -> Trusted = { NONE },
  ): OkHttpClient {
    val key = "$origin $pin"
    shared?.let { (kept, client) -> if (kept == key) return client else close(client) }
    return client(origin, pin, cookies, cacheDir, app, trusted).also { shared = key to it }
  }

  fun close(client: OkHttpClient) {
    client.dispatcher.executorService.shutdown()
    client.connectionPool.evictAll()
    try {
      client.cache?.close()
    } catch (e: IOException) {
      // A cache that won't close is dropped with the client.
    }
  }

  /**
   * The one client for Visor's origin: TLS trusting the pin and Visor's keys and authorities for https (http
   * only to loopback, for development, which FrameSetup already enforces), no redirects, the origin
   * lock, the frame's cookie and a disk cache that keeps photos.
   */
  fun client(
    origin: String,
    pin: String,
    cookies: CookieJar,
    cacheDir: File?,
    app: AppBuild? = null,
    trusted: () -> Trusted = { NONE },
  ): OkHttpClient {
    val builder = OkHttpClient.Builder()
      .connectTimeout(10, TimeUnit.SECONDS)
      .readTimeout(20, TimeUnit.SECONDS)
      .writeTimeout(20, TimeUnit.SECONDS)
      .followRedirects(false)
      .followSslRedirects(false)
      .retryOnConnectionFailure(true)
      .cookieJar(cookies)
      .addInterceptor(OriginLock(origin, app, trusted))
    if (cacheDir != null) builder.cache(Cache(cacheDir, PHOTO_CACHE_BYTES))
    val host = origin.toHttpUrlOrNull()?.host
    if (origin.startsWith("https:")) {
      val trust = VisorTrust(pin, trusted)
      val tls = SSLContext.getInstance("TLS").apply { init(null, arrayOf(trust), null) }
      builder.sslSocketFactory(tls.socketFactory, trust)
      // The pin or a listed key already proved it's Visor; the certificate names whatever Visor made
      // it for, never the address the frame reaches it by.
      builder.hostnameVerifier(HostnameVerifier { hostname, _ -> hostname.equals(host, ignoreCase = true) })
    }
    return builder.build()
  }
}
