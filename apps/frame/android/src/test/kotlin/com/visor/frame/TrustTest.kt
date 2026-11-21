package com.visor.frame

import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Trusting Visor's certificate authority, with certificates Visor's own authority.ts made
 * (src/test/resources/authorities): its authority, with the name constraints Android 6 parses,
 * and the certificates it and others issue.
 */
class TrustTest {
  private fun pem(name: String) = javaClass.getResource("/authorities/$name.crt")!!.readText()

  private fun der(name: String) =
    (CertificateFactory.getInstance("X.509").generateCertificate(pem(name).byteInputStream()) as X509Certificate).encoded

  private val authority = Trust.authorities(pem("authority"))
  private val ca = Pin.fingerprint(authority.single().encoded)

  @Test
  fun trustsOnlyWhatVisorsAuthoritySigned() {
    val trust = Trust(null, authority)
    assertTrue("its certificate", trust.accepts(der("own")))
    assertTrue("one issued again under a new name", trust.accepts(der("reissued")))
    assertFalse("another Visor's", trust.accepts(der("other")))
    assertFalse("one naming the authority but signed by another key", trust.accepts(der("forged")))
    assertFalse("the authority itself", trust.accepts(der("authority")))
    assertFalse("no certificate", trust.accepts(null))
    assertFalse("an empty one", trust.accepts(ByteArray(0)))
    assertFalse("bytes that aren't one", trust.accepts("not a certificate".toByteArray()))
    assertFalse("no authorities", Trust(null, emptyList()).accepts(der("own")))
  }

  @Test
  fun keepsThePinBesideTheAuthority() {
    // A frame paired with the owner's own certificate keeps it while it trusts the authority too.
    val pin = Pin.fingerprint(der("other"))
    val trust = Trust(pin, authority)
    assertTrue(trust.accepts(der("other")))
    assertTrue(trust.accepts(der("own")))
    assertFalse(Trust(pin, emptyList()).accepts(der("own")))
  }

  @Test
  fun trustsAGroupsAuthorityBesideItsOwn() {
    val both = Trust.authorities(pem("group-authority") + pem("authority") + "trailing text")
    assertEquals(2, both.size)
    assertTrue(Trust(null, both).accepts(der("group")))
    assertTrue(Trust(null, both).accepts(der("own")))
    assertFalse(Trust(null, authority).accepts(der("group")))
    assertEquals(emptyList<X509Certificate>(), Trust.authorities(pem("own")))
    assertEquals(emptyList<X509Certificate>(), Trust.authorities(null))
  }

  @Test
  fun keepsOnlyAuthoritiesTheSetupCodeAllows() {
    val kept = Trust.keep(listOf(pem("group-authority"), pem("authority")), ca)
    assertEquals(pem("group-authority").trim() + "\n" + pem("authority").trim(), kept)
    assertEquals(listOf(Pin.fingerprint(der("group-authority")), ca), Trust.fingerprints(Trust.authorities(kept)))
    // Without the one the setup code named, or with a code that named none.
    assertNull(Trust.keep(listOf(pem("group-authority")), ca))
    assertEquals(pem("group-authority").trim(), Trust.keep(listOf(pem("group-authority")), null))
    assertNull("a server certificate", Trust.keep(listOf(pem("authority"), pem("own")), null))
    assertNull("not PEM", Trust.keep(listOf("hello"), null))
    assertNull("text around it", Trust.keep(listOf("x" + pem("authority")), null))
    assertNull("none", Trust.keep(emptyList(), null))
    assertNull("too many", Trust.keep(List(5) { pem("authority") }, null))
  }
}
