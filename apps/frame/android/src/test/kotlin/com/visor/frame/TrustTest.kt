package com.visor.frame

import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Trusting Visor's certificate authority for the keys Visor serves with, with certificates Visor's
 * own authority.ts made (src/test/resources/authorities): its authority, with the name constraints
 * Android 6 parses, and the certificates it and others issue, each for a key of its own.
 */
class TrustTest {
  private fun pem(name: String) = javaClass.getResource("/authorities/$name.crt")!!.readText()

  private fun certificate(name: String) =
    CertificateFactory.getInstance("X.509").generateCertificate(pem(name).byteInputStream()) as X509Certificate

  private fun der(name: String) = certificate(name).encoded

  /** The SHA-256 of a certificate's key, as Visor lists the keys it serves with. */
  private fun key(name: String) = Pin.fingerprint(certificate(name).publicKey.encoded)

  private fun trusting(authorities: List<X509Certificate>, vararg keys: String) = Trusted(authorities, keys.map(::key))

  private val authority = Trust.authorities(pem("authority"))
  private val ca = Pin.fingerprint(authority.single().encoded)

  @Test
  fun trustsOnlyWhatVisorsAuthoritySignedForAKeyVisorServesWith() {
    val trust = Trust(null, trusting(authority, "own", "reissued", "other", "forged"))
    assertTrue("its certificate", trust.accepts(der("own")))
    assertTrue("one issued again under a new name", trust.accepts(der("reissued")))
    assertFalse("another Visor's", trust.accepts(der("other")))
    assertFalse("one naming the authority but signed by another key", trust.accepts(der("forged")))
    assertFalse("the authority itself", Trust(null, trusting(authority, "authority")).accepts(der("authority")))
    assertFalse("no certificate", trust.accepts(null))
    assertFalse("an empty one", trust.accepts(ByteArray(0)))
    assertFalse("bytes that aren't one", trust.accepts("not a certificate".toByteArray()))
    assertFalse("no authorities", Trust(null, trusting(emptyList(), "own")).accepts(der("own")))
  }

  @Test
  fun hashesAKeyAsVisorDoes() {
    // `openssl pkey -pubin -outform der | shasum -a 256` of own.crt's key: SPKI DER, as Visor's
    // keyFingerprint hashes the key it serves with.
    assertEquals("5b91a6873fb9d98e8d4c90ae96b121b3d6151e491a1af4473328e54d0c011851", key("own"))
  }

  @Test
  fun refusesWhatTheAuthoritySignedForAnyOtherKey() {
    // Like a removed member's certificate from the group's authority: signed, but not for Visor's key.
    val trust = Trust(null, trusting(authority, "own"))
    assertTrue(trust.accepts(der("own")))
    assertFalse(trust.accepts(der("reissued")))
    assertFalse("no keys", Trust(null, trusting(authority)).accepts(der("own")))
    // Handed over before Visor named its keys: trusted as then, until the frame next asks.
    assertTrue(Trust(null, Trusted(authority, null)).accepts(der("reissued")))
  }

  @Test
  fun keepsThePinBesideTheAuthority() {
    // A frame paired with the owner's own certificate keeps it while it trusts the authority too.
    val pin = Pin.fingerprint(der("other"))
    val trust = Trust(pin, trusting(authority, "own"))
    assertTrue(trust.accepts(der("other")))
    assertTrue(trust.accepts(der("own")))
    assertTrue("nothing handed over", Trust(pin, trusting(emptyList())).accepts(der("other")))
    assertFalse(Trust(pin, trusting(emptyList(), "own")).accepts(der("own")))
  }

  @Test
  fun trustsAGroupsAuthorityBesideItsOwn() {
    val both = Trust.authorities(pem("group-authority") + pem("authority") + "trailing text")
    assertEquals(2, both.size)
    assertTrue(Trust(null, trusting(both, "group", "own")).accepts(der("group")))
    assertTrue(Trust(null, trusting(both, "group", "own")).accepts(der("own")))
    assertFalse(Trust(null, trusting(authority, "group")).accepts(der("group")))
    assertEquals(emptyList<X509Certificate>(), Trust.authorities(pem("own")))
    assertEquals(emptyList<X509Certificate>(), Trust.authorities(null))
  }

  @Test
  fun keepsOnlyAuthoritiesTheSetupCodeAllowsWithTheKeysVisorServesWith() {
    val keys = listOf(key("own"), key("group"))
    val kept = Trust.keep(Handed(listOf(pem("group-authority"), pem("authority")), keys), ca)
    assertEquals(Kept(pem("group-authority").trim() + "\n" + pem("authority").trim(), keys.joinToString(",")), kept)
    assertEquals(listOf(Pin.fingerprint(der("group-authority")), ca), Trust.fingerprints(Trust.authorities(kept?.pem)))
    assertEquals(keys, Trust.keys(kept?.keys))
    assertNull("none kept yet", Trust.keys(null))
    // Without the one the setup code named, or with a code that named none.
    assertNull(Trust.keep(Handed(listOf(pem("group-authority")), keys), ca))
    assertEquals(pem("group-authority").trim(), Trust.keep(Handed(listOf(pem("group-authority")), keys), null)?.pem)
    assertNull("a server certificate", Trust.keep(Handed(listOf(pem("authority"), pem("own")), keys), null))
    assertNull("not PEM", Trust.keep(Handed(listOf("hello"), keys), null))
    assertNull("text around it", Trust.keep(Handed(listOf("x" + pem("authority")), keys), null))
    assertNull("none", Trust.keep(Handed(emptyList(), keys), null))
    assertNull("too many", Trust.keep(Handed(List(5) { pem("authority") }, keys), null))
    // Visor names the keys it serves with, each a SHA-256, and no more than it hands out.
    assertNull("no keys named", Trust.keep(Handed(listOf(pem("authority")), null), null))
    assertNull("no keys", Trust.keep(Handed(listOf(pem("authority")), emptyList()), null))
    assertNull("not a key", Trust.keep(Handed(listOf(pem("authority")), listOf("AB:CD")), null))
    assertNull("too many keys", Trust.keep(Handed(listOf(pem("authority")), List(5) { key("own") }), null))
  }
}
