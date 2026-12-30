package com.visor.frame

import com.visor.frame.generated.FrameWire
import java.net.URI
import java.net.URISyntaxException
import java.net.URLEncoder
import java.security.MessageDigest
import java.util.Locale
import kotlin.io.encoding.Base64
import org.json.JSONException
import org.json.JSONObject

// oxlint-disable-next-line visor/comments -- the shape is owned by TypeScript
/** Base64url JSON matching `FrameSetupSchema` in `packages/frame-shared/src/wire/frame.ts`. */
class FrameSetup private constructor(
  val origin: String,
  val fingerprint: String,
  val ca: String?,
  val code: String,
) {
  /** Pairing code goes in the URL fragment so it never reaches server logs. */
  fun pairUrl(): String = pageUrl(origin) + "#pair=" + URLEncoder.encode(code, "UTF-8").replace("+", "%20")

  companion object {
    const val PAGE_PATH = FrameWire.PAGE_PATH
    private const val MAX_CODE_CHARS = 4096
    private const val CA = "ca"
    private val FINGERPRINT = Regex(FrameWire.SETUP_FINGERPRINT_PATTERN)

    fun pageUrl(origin: String) = origin + PAGE_PATH

    fun parse(encoded: String?): FrameSetup {
      if (encoded.isNullOrEmpty()) throw invalid("the setup code is empty")
      if (encoded.length > MAX_CODE_CHARS) throw invalid("the setup code is too long")
      val fields = json(String(base64Url(encoded.trim()), Charsets.UTF_8))
      if (fields.keys().asSequence().toSet() - CA != FrameWire.SETUP_FIELDS - CA) throw invalid("the setup code has unexpected fields")
      if (fields.opt("v") != FrameWire.SETUP_VERSION) throw invalid("the setup code is from another version of Visor")
      val origin = origin(text(fields, "url")) ?: throw invalid("the setup code's address isn't an https origin")
      val fingerprint = text(fields, "fingerprint")
      if (!isFingerprint(fingerprint)) throw invalid("the setup code's fingerprint isn't 64 lowercase hex characters")
      val ca = if (fields.has(CA)) text(fields, CA) else null
      if (ca != null && !isFingerprint(ca)) throw invalid("the setup code's ca isn't 64 lowercase hex characters")
      val code = text(fields, "code")
      if (code.length !in FrameWire.SETUP_CODE_MIN..FrameWire.SETUP_CODE_MAX) throw invalid("the pairing code has the wrong length")
      return FrameSetup(origin, fingerprint, ca, code)
    }

    fun isFingerprint(value: String?) = value != null && FINGERPRINT.matches(value)

    fun origin(url: String?): String? {
      if (url == null || url.length > FrameWire.SETUP_URL_MAX) return null
      val uri = uri(url) ?: return null
      if (uri.rawUserInfo != null || uri.rawQuery != null || uri.rawFragment != null) return null
      val path = uri.rawPath
      if (!path.isNullOrEmpty() && path != "/") return null
      val origin = originOf(url) ?: return null
      if (origin.startsWith("http:") && !isLoopback(uri.host)) return null
      return origin
    }

    fun originOf(url: String?): String? {
      val uri = uri(url) ?: return null
      val host = uri.host
      if (uri.scheme == null || host.isNullOrEmpty()) return null
      val scheme = uri.scheme.lowercase(Locale.ROOT)
      if (scheme != "https" && scheme != "http") return null
      val port = uri.port
      // A port past 65535 parses here but would fail every connection, so refuse it with the code.
      if (port != -1 && port !in 1..65535) return null
      val defaultPort = port == -1 || (scheme == "https" && port == 443) || (scheme == "http" && port == 80)
      return scheme + "://" + host.lowercase(Locale.ROOT) + if (defaultPort) "" else ":$port"
    }

    /** The loopback names network_security_config.xml allows cleartext to. IPv6 isn't among them. */
    fun isLoopback(host: String?): Boolean {
      val h = host?.lowercase(Locale.ROOT) ?: return false
      return h == "127.0.0.1" || h == "localhost"
    }

    /**
     * The origin lock: whether a URL is on Visor's saved origin, the same scheme, host and port.
     * Cookies ignore ports, so another port on the same host is another site here.
     */
    fun sameOrigin(origin: String?, url: String?) = origin != null && origin == originOf(url)

    private fun uri(url: String?): URI? = try {
      url?.let { URI(it) }
    } catch (e: URISyntaxException) {
      null
    }

    private fun json(text: String) = try {
      JSONObject(text)
    } catch (e: JSONException) {
      throw invalid("the setup code isn't Visor's setup JSON")
    }

    private fun text(fields: JSONObject, key: String) =
      fields.opt(key) as? String ?: throw invalid("the setup code's $key isn't text")

    private fun invalid(reason: String) = IllegalArgumentException(reason)

    private fun base64Url(s: String): ByteArray = try {
      Base64.UrlSafe.withPadding(Base64.PaddingOption.PRESENT_OPTIONAL).decode(s)
    } catch (e: IllegalArgumentException) {
      throw invalid("the setup code isn't base64url")
    }
  }
}

object Pin {
  fun fingerprint(der: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(der).toHexString()

  fun matches(pin: String?, der: ByteArray?): Boolean {
    if (pin == null || der == null || der.isEmpty() || !FrameSetup.isFingerprint(pin)) return false
    return MessageDigest.isEqual(pin.toByteArray(Charsets.US_ASCII), fingerprint(der).toByteArray(Charsets.US_ASCII))
  }
}
