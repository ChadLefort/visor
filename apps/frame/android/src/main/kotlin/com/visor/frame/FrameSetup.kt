package com.visor.frame

import com.visor.frame.generated.FrameWire
import java.net.URI
import java.net.URISyntaxException
import java.net.URLEncoder
import java.security.MessageDigest
import java.util.Locale

/**
 * The setup code Visor's Settings, Frame makes: base64url JSON matching `FrameSetupSchema` in
 * packages/shared/src/frame.ts, `{ v: 2, url, fingerprint, ca?, code }`. Plain Kotlin with no
 * Android classes, so the JVM tests check it.
 */
class FrameSetup private constructor(
  /** Visor's origin, normalized: lowercase scheme and host, no default port, no trailing slash. */
  val origin: String,
  /** SHA-256 of Visor's LAN certificate DER, 64 lowercase hex characters. */
  val fingerprint: String,
  /** SHA-256 of Visor's certificate authority's DER, the same form, which the frame then fetches. */
  val ca: String?,
  val code: String,
) {
  /** The page's address with the one-time pairing code in its fragment, which never reaches a server log. */
  fun pairUrl(): String = pageUrl(origin) + "#pair=" + URLEncoder.encode(code, "UTF-8").replace("+", "%20")

  companion object {
    const val PAGE_PATH = "/frame/"
    private const val MAX_CODE_CHARS = 4096
    private const val MAX_URL_CHARS = 200
    private val FIELDS = setOf("v", "url", "fingerprint", "code")
    private const val CA = "ca"

    fun pageUrl(origin: String) = origin + PAGE_PATH

    /** Reads a setup code, or throws IllegalArgumentException with a reason that never repeats the code. */
    fun parse(encoded: String?): FrameSetup {
      if (encoded.isNullOrEmpty()) throw invalid("the setup code is empty")
      if (encoded.length > MAX_CODE_CHARS) throw invalid("the setup code is too long")
      val json = String(base64Url(encoded.trim()), Charsets.UTF_8)
      val fields = SetupJson(json).obj()
      if (fields.keys - CA != FIELDS) throw invalid("the setup code has unexpected fields")
      if (fields["v"] != FrameWire.SETUP_VERSION.toLong()) throw invalid("the setup code is from another version of Visor")
      val origin = origin(text(fields, "url")) ?: throw invalid("the setup code's address isn't an https origin")
      val fingerprint = text(fields, "fingerprint")
      if (!isFingerprint(fingerprint)) throw invalid("the setup code's fingerprint isn't 64 lowercase hex characters")
      val ca = if (CA in fields) text(fields, CA) else null
      if (ca != null && !isFingerprint(ca)) throw invalid("the setup code's ca isn't 64 lowercase hex characters")
      val code = text(fields, "code")
      if (code.length < 16 || code.length > 128) throw invalid("the pairing code has the wrong length")
      return FrameSetup(origin, fingerprint, ca, code)
    }

    fun isFingerprint(value: String?) = value != null && value.matches(Regex("[0-9a-f]{64}"))

    /**
     * A server origin the frame may use, normalized, or null: https anywhere, or http only to
     * loopback for development. Paths other than "/", queries, fragments and user info are refused.
     */
    fun origin(url: String?): String? {
      if (url == null || url.length > MAX_URL_CHARS) return null
      val uri = uri(url) ?: return null
      if (uri.rawUserInfo != null || uri.rawQuery != null || uri.rawFragment != null) return null
      val path = uri.rawPath
      if (!path.isNullOrEmpty() && path != "/") return null
      val origin = originOf(url) ?: return null
      if (origin.startsWith("http:") && !isLoopback(uri.host)) return null
      return origin
    }

    /** The normalized origin of any http(s) URL, or null for other schemes and unparseable URLs. */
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

    private fun text(fields: Map<String, Any>, key: String) =
      fields[key] as? String ?: throw invalid("the setup code's $key isn't text")

    private fun invalid(reason: String) = IllegalArgumentException(reason)

    /** RFC 4648 base64url, padding optional. java.util.Base64 needs API 26, the frame runs 23. */
    fun base64Url(s: String): ByteArray {
      var end = s.length
      while (end > 0 && s[end - 1] == '=') end--
      if (end % 4 == 1) throw invalid("the setup code isn't base64url")
      val out = ByteArray(end * 3 / 4)
      var buffer = 0
      var bits = 0
      var n = 0
      for (i in 0 until end) {
        val value = base64Value(s[i])
        if (value < 0) throw invalid("the setup code isn't base64url")
        buffer = (buffer shl 6) or value
        bits += 6
        if (bits >= 8) {
          bits -= 8
          out[n++] = (buffer shr bits).toByte()
          buffer = buffer and ((1 shl bits) - 1)
        }
      }
      return out.copyOf(n)
    }

    private fun base64Value(c: Char) = when (c) {
      in 'A'..'Z' -> c - 'A'
      in 'a'..'z' -> c - 'a' + 26
      in '0'..'9' -> c - '0' + 52
      '-' -> 62
      '_' -> 63
      else -> -1
    }
  }

  /**
   * Just enough JSON for the setup code: one flat object of strings and integers, strict about
   * duplicates and trailing text, which org.json isn't.
   */
  private class SetupJson(private val s: String) {
    private var i = 0

    fun obj(): Map<String, Any> {
      val fields = LinkedHashMap<String, Any>()
      space()
      expect('{')
      space()
      if (!eat('}')) {
        do {
          space()
          val key = string()
          space()
          expect(':')
          space()
          if (fields.put(key, value()) != null) throw notJson()
          space()
        } while (eat(','))
        expect('}')
      }
      space()
      if (i != s.length) throw notJson()
      return fields
    }

    private fun value(): Any {
      if (i >= s.length) throw notJson()
      val c = s[i]
      if (c == '"') return string()
      if (c == '-' || c in '0'..'9') return integer()
      throw notJson()
    }

    private fun integer(): Long {
      val start = i
      eat('-')
      val digits = i
      while (i < s.length && s[i] in '0'..'9') i++
      if (i == digits || i - digits > 18) throw notJson()
      if (i < s.length && s[i] in ".eE") throw notJson()
      return s.substring(start, i).toLong()
    }

    private fun string(): String {
      expect('"')
      val out = StringBuilder()
      while (true) {
        if (i >= s.length) throw notJson()
        val c = s[i++]
        if (c == '"') return out.toString()
        if (c < ' ') throw notJson()
        if (c != '\\') {
          out.append(c)
          continue
        }
        if (i >= s.length) throw notJson()
        when (val e = s[i++]) {
          '"', '\\', '/' -> out.append(e)
          'b' -> out.append('\b')
          'f' -> out.append('\u000c')
          'n' -> out.append('\n')
          'r' -> out.append('\r')
          't' -> out.append('\t')
          'u' -> out.append(unicode())
          else -> throw notJson()
        }
      }
    }

    private fun unicode(): Char {
      if (i + 4 > s.length) throw notJson()
      val code = s.substring(i, i + 4).toIntOrNull(16) ?: throw notJson()
      i += 4
      return code.toChar()
    }

    private fun space() {
      while (i < s.length && s[i] in " \t\r\n") i++
    }

    private fun eat(c: Char): Boolean {
      if (i < s.length && s[i] == c) {
        i++
        return true
      }
      return false
    }

    private fun expect(c: Char) {
      if (!eat(c)) throw notJson()
    }

    private fun notJson() = invalid("the setup code isn't Visor's setup JSON")
  }
}

/** The certificate pin: SHA-256 of the certificate's DER bytes, as the setup code carries it. */
object Pin {
  private val HEX = "0123456789abcdef".toCharArray()

  fun fingerprint(der: ByteArray): String = hex(MessageDigest.getInstance("SHA-256").digest(der))

  /** Bytes as lowercase hex digits. */
  fun hex(bytes: ByteArray): String {
    val out = CharArray(bytes.size * 2)
    for (i in bytes.indices) {
      out[i * 2] = HEX[(bytes[i].toInt() shr 4) and 0xf]
      out[i * 2 + 1] = HEX[bytes[i].toInt() and 0xf]
    }
    return String(out)
  }

  /** Whether the certificate is exactly the pinned one. No certificate or no pin never matches. */
  fun matches(pin: String?, der: ByteArray?): Boolean {
    if (pin == null || der == null || der.isEmpty() || !FrameSetup.isFingerprint(pin)) return false
    return MessageDigest.isEqual(pin.toByteArray(Charsets.US_ASCII), fingerprint(der).toByteArray(Charsets.US_ASCII))
  }
}
