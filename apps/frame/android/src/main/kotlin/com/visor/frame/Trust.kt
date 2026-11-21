package com.visor.frame

import java.io.ByteArrayInputStream
import java.security.GeneralSecurityException
import java.security.cert.CertificateException
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate

/**
 * What the frame trusts of Visor's certificates: the one its setup code pinned, and any server
 * certificate one of Visor's certificate authorities signed. Visor hands those over at
 * `/api/frame/authorities`, on a connection the pin already trusts, so a renewed or reissued
 * certificate keeps working without pairing again. Plain Kotlin, so the JVM tests check it.
 *
 * Like the pin, it checks no dates, so a frame whose clock reset after a power cut still reaches
 * Visor, and no names: the frame reaches Visor by address, and Visor's certificates name only
 * `visor-<name>.local`, since Bun refuses an address under the authority's name constraints. So a
 * certificate the authority signed for any instance of a linked group passes for Visor's origin.
 */
class Trust(private val pin: String?, private val authorities: List<X509Certificate>) {
  /** Whether a server certificate, DER, is the pinned one or one an authority signed. */
  fun accepts(der: ByteArray?): Boolean = Pin.matches(pin, der) || signed(der)

  private fun signed(der: ByteArray?): Boolean {
    if (der == null || der.isEmpty() || authorities.isEmpty()) return false
    val leaf = certificate(der) ?: return false
    // A server certificate only: an authority itself never stands in for Visor.
    if (leaf.basicConstraints != -1) return false
    return authorities.any { it.subjectX500Principal == leaf.issuerX500Principal && verifies(leaf, it) }
  }

  companion object {
    /** As many as `FrameAuthoritiesSchema` allows. */
    const val MAX_AUTHORITIES = 4
    private val BLOCK = Regex("-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\\s]{1,8192}?-----END CERTIFICATE-----")

    /** The certificate authorities in PEM text, at most four; anything else in it is left out. */
    fun authorities(pem: String?): List<X509Certificate> =
      if (pem == null) emptyList() else BLOCK.findAll(pem).take(MAX_AUTHORITIES).mapNotNull { authority(it.value) }.toList()

    /**
     * What to keep of Visor's answer: its authorities as PEM text, when each one is a certificate
     * authority and, if the setup code named one, that one is among them. Null keeps what's kept.
     */
    fun keep(answer: List<String>, ca: String?): String? {
      if (answer.isEmpty() || answer.size > MAX_AUTHORITIES) return null
      val blocks = answer.map { it.trim() }
      val certificates = blocks.map { block -> authority(block)?.takeIf { BLOCK.matches(block) } ?: return null }
      if (ca != null && certificates.none { Pin.fingerprint(it.encoded) == ca }) return null
      return blocks.joinToString("\n")
    }

    /** Each authority's SHA-256, as the frame tells Visor in `x-visor-frame-ca`. */
    fun fingerprints(authorities: List<X509Certificate>) = authorities.map { Pin.fingerprint(it.encoded) }

    private fun authority(pem: String) = certificate(pem.toByteArray(Charsets.US_ASCII))?.takeIf { it.basicConstraints >= 0 }

    private fun certificate(bytes: ByteArray): X509Certificate? = try {
      CertificateFactory.getInstance("X.509").generateCertificate(ByteArrayInputStream(bytes)) as? X509Certificate
    } catch (e: CertificateException) {
      null
    } catch (e: RuntimeException) {
      // Some providers throw on malformed bytes instead of reporting them.
      null
    }

    private fun verifies(leaf: X509Certificate, authority: X509Certificate) = try {
      leaf.verify(authority.publicKey)
      true
    } catch (e: GeneralSecurityException) {
      false
    } catch (e: RuntimeException) {
      false
    }
  }
}
