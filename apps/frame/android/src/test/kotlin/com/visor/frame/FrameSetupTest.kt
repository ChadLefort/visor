package com.visor.frame

import java.util.Base64
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** Setup code parsing, certificate pinning and the origin lock, ported from the Java kiosk's check. */
class FrameSetupTest {
  private val pin = "ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12"
  private val pairing = "pairing-code-0123456789"

  private fun json(url: String, fingerprint: String, code: String) =
    "{\"v\":2,\"url\":\"$url\",\"fingerprint\":\"$fingerprint\",\"code\":\"$code\"}"

  private fun code(json: String) = Base64.getUrlEncoder().withoutPadding().encodeToString(json.toByteArray())

  private fun rejects(code: String?, reason: String) {
    try {
      FrameSetup.parse(code)
    } catch (e: IllegalArgumentException) {
      assertTrue("expected \"$reason\", got \"${e.message}\"", e.message.orEmpty().contains(reason))
      return
    }
    fail("accepted a code that should fail with \"$reason\"")
  }

  @Test
  fun parsesAValidCode() {
    val setup = FrameSetup.parse(code(json("https://192.0.2.20:8443", pin, pairing)))
    assertEquals("https://192.0.2.20:8443", setup.origin)
    assertEquals(pin, setup.fingerprint)
    assertNull(setup.ca)
    assertEquals(pairing, setup.code)
    assertEquals("https://192.0.2.20:8443/frame/#pair=$pairing", setup.pairUrl())
    assertEquals("https://192.0.2.20:8443/frame/", FrameSetup.pageUrl(setup.origin))

    // Padding, whitespace and escapes are all valid base64url JSON.
    val padded = Base64.getUrlEncoder().encodeToString(
      "{ \"v\": 2, \"url\": \"https:\\/\\/192.0.2.2\", \"fingerprint\": \"$pin\", \"code\": \"a b\\u0063+0123456789abc\" }".toByteArray(),
    )
    val escaped = FrameSetup.parse(padded)
    assertEquals("https://192.0.2.2", escaped.origin)
    assertEquals("a bc+0123456789abc", escaped.code)
    assertEquals("https://192.0.2.2/frame/#pair=a%20bc%2B0123456789abc", escaped.pairUrl())
  }

  @Test
  fun takesTheCertificateAuthorityItNames() {
    val ca = "cd".repeat(32)
    val named = json("https://192.0.2.20:8443", pin, pairing).replace(",\"code\"", ",\"ca\":\"$ca\",\"code\"")
    assertEquals(ca, FrameSetup.parse(code(named)).ca)
    rejects(code(named.replace(ca, ca.uppercase())), "ca isn't 64 lowercase hex")
    rejects(code(named.replace("\"$ca\"", "1")), "ca isn't text")
  }

  @Test
  fun normalizesTheOrigin() {
    assertEquals("https://192.0.2.20", FrameSetup.origin("HTTPS://192.0.2.20:443/"))
    assertEquals("https://visor.lan:8443", FrameSetup.origin("https://Visor.LAN:8443"))
    for (bad in listOf("https://192.0.2.20/frame/", "https://192.0.2.20/?q=1", "https://192.0.2.20/#x", "https://user@192.0.2.20", "javascript:alert(1)", "file:///sdcard/x", "not a url")) {
      assertNull(bad, FrameSetup.origin(bad))
    }
    assertEquals("https://192.0.2.20", FrameSetup.originOf("https://192.0.2.20/frame/?a=1#b"))
    assertNull(FrameSetup.originOf("about:blank"))
    assertNull(FrameSetup.originOf("data:text/html,hi"))
  }

  @Test
  fun allowsHttpOnlyToLoopback() {
    assertEquals("http://127.0.0.1:3000", FrameSetup.origin("http://127.0.0.1:3000"))
    assertEquals("http://localhost:3000", FrameSetup.origin("http://localhost:3000/"))
    assertNull(FrameSetup.origin("http://[::1]:3000"))
    assertNull(FrameSetup.origin("http://192.0.2.20:3000"))
    assertNull(FrameSetup.origin("https://192.0.2.20:99999"))
    assertNull(FrameSetup.origin("https://192.0.2.20:0"))
    assertEquals("https://192.0.2.20:65535", FrameSetup.origin("https://192.0.2.20:65535"))
    rejects(code(json("http://192.0.2.20", pin, pairing)), "isn't an https origin")
  }

  @Test
  fun rejectsMalformedCodes() {
    rejects(null, "empty")
    rejects("", "empty")
    rejects("not base64!", "isn't base64url")
    rejects("abcde", "isn't base64url")
    rejects(code("[1,2]"), "isn't Visor's setup JSON")
    rejects(code("{\"v\":2"), "isn't Visor's setup JSON")
    rejects(code(json("https://192.0.2.2", pin, pairing) + "x"), "isn't Visor's setup JSON")
    rejects(code("{\"v\":2.5,\"url\":\"https://192.0.2.2\",\"fingerprint\":\"$pin\",\"code\":\"$pairing\"}"), "isn't Visor's setup JSON")
    rejects(code("{\"v\":1,\"url\":\"https://192.0.2.2\",\"fingerprint\":\"$pin\",\"code\":\"$pairing\"}"), "another version")
    rejects(code("{\"v\":2,\"url\":\"https://192.0.2.2\",\"fingerprint\":\"$pin\"}"), "unexpected fields")
    rejects(code("{\"v\":2,\"v\":2,\"url\":\"https://192.0.2.2\",\"fingerprint\":\"$pin\",\"code\":\"$pairing\"}"), "isn't Visor's setup JSON")
    rejects(code(json("https://192.0.2.2", pin, pairing).replace("}", ",\"extra\":\"x\"}")), "unexpected fields")
    rejects(code(json("https://192.0.2.2", pin.uppercase(), pairing)), "64 lowercase hex")
    rejects(code(json("https://192.0.2.2", pin.substring(1), pairing)), "64 lowercase hex")
    rejects(code(json("https://192.0.2.2", pin, "short")), "wrong length")
    rejects(code(json("https://192.0.2.2/frame/", pin, pairing)), "isn't an https origin")
    rejects(code("{\"v\":2,\"url\":1,\"fingerprint\":\"$pin\",\"code\":\"$pairing\"}"), "isn't text")
  }

  @Test
  fun matchesOnlyThePinnedCertificate() {
    val der = "abc".toByteArray()
    val sha = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    assertEquals(sha, Pin.fingerprint(der))
    assertTrue(Pin.matches(sha, der))
    assertFalse("an uppercase pin doesn't match", Pin.matches(sha.uppercase(), der))
    assertFalse("another certificate doesn't match", Pin.matches(pin, der))
    assertFalse("no certificate doesn't match", Pin.matches(sha, null))
    assertFalse("an empty certificate doesn't match", Pin.matches(sha, ByteArray(0)))
    assertFalse("no pin doesn't match", Pin.matches(null, der))
  }

  @Test
  fun locksToTheOrigin() {
    val visor = "https://192.0.2.20:8443"
    assertTrue(FrameSetup.sameOrigin(visor, "https://192.0.2.20:8443/frame/?a=1#pair=x"))
    assertTrue(FrameSetup.sameOrigin(visor, "HTTPS://192.0.2.20:8443/api/frame/stream"))
    assertTrue(FrameSetup.sameOrigin("https://192.0.2.20", "https://192.0.2.20:443/x"))
    for (other in listOf(
      "https://192.0.2.20:9443/frame/", "https://192.0.2.20/frame/", "http://192.0.2.20:8443/frame/",
      "https://192.0.2.21:8443/frame/", "https://192.0.2.20.evil.example:8443/", "https://evil.example/?u=https://192.0.2.20:8443",
      "about:blank", "javascript:alert(1)",
    )) assertFalse(other, FrameSetup.sameOrigin(visor, other))
    assertFalse(FrameSetup.sameOrigin(null, "https://192.0.2.20:8443/"))
    assertFalse(FrameSetup.sameOrigin(visor, null))
  }
}
