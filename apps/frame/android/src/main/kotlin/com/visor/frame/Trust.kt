package com.visor.frame

import com.visor.frame.generated.FrameWire
import java.io.ByteArrayInputStream
import java.security.GeneralSecurityException
import java.security.cert.CertificateException
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate

/**
 * What Visor handed over, on a connection the frame already trusted, to trust beside the pin: its
 * certificate authorities, and the SHA-256 of each public key (SPKI DER) it serves its origin with.
 * Null keys: handed over before Visor named them, so the frame trusts as it did then until it next
 * asks, on launch, and keeps the keys from then on.
 */
class Trusted(val authorities: List<X509Certificate>, val keys: List<String>?)

/** Visor's answer at `/api/frame/authorities`: its authorities as PEM, and the keys it serves with. */
class Handed(val authorities: List<String>, val keys: List<String>?)

/** What the frame keeps of [Handed]: the authorities as PEM text and the keys, comma separated. */
data class Kept(val pem: String, val keys: String)

/**
 * What the frame trusts of Visor's certificates: the one its setup code pinned, and a server
 * certificate one of Visor's certificate authorities signed for a key Visor serves its own origin
 * with. Visor keeps that key through renewals and renames, so a renewed or reissued certificate
 * keeps working without pairing again, while another certificate from the same authority, like a
 * removed member's of a linked group, never passes. Plain Kotlin, so the JVM tests check it.
 *
 * Like the pin, it checks no dates, so a frame whose clock reset after a power cut still reaches
 * Visor, and no names: the frame reaches Visor by address, and Visor's certificates name only
 * `visor-<name>.local`, since Bun refuses an address under the authority's name constraints.
 */
class Trust(private val pin: String?, private val trusted: Trusted) {
  fun accepts(der: ByteArray?): Boolean = Pin.matches(pin, der) || signed(der)

  private fun signed(der: ByteArray?): Boolean {
    if (der == null || der.isEmpty() || trusted.authorities.isEmpty()) return false
    val leaf = certificate(der) ?: return false
    // A server certificate only: an authority itself never stands in for Visor.
    if (leaf.basicConstraints != -1) return false
    if (trusted.keys != null && Pin.fingerprint(leaf.publicKey.encoded) !in trusted.keys) return false
    return trusted.authorities.any { it.subjectX500Principal == leaf.issuerX500Principal && verifies(leaf, it) }
  }

  companion object {
    private val BLOCK = Regex("-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\\s]{1,${FrameWire.PEM_MAX}}?-----END CERTIFICATE-----")

    /** The certificate authorities in PEM text, at most `FrameWire.AUTHORITIES_MAX`; anything else in it is left out. */
    fun authorities(pem: String?): List<X509Certificate> =
      if (pem == null) emptyList() else BLOCK.findAll(pem).take(FrameWire.AUTHORITIES_MAX).mapNotNull { authority(it.value) }.toList()

    /** The keys as the frame keeps them, or null for none kept yet; anything that isn't one is left out. */
    fun keys(kept: String?): List<String>? = kept?.split(',')?.filter { FrameSetup.isFingerprint(it) }

    /**
     * What to keep of Visor's answer: its authorities, when each one is a certificate authority and,
     * if the setup code named one, that one is among them, and the keys it serves with, at least one
     * and each a SHA-256. Null keeps what's kept.
     */
    fun keep(answer: Handed, ca: String?): Kept? {
      val listed = answer.authorities
      val keys = answer.keys ?: return null
      if (listed.isEmpty() || listed.size > FrameWire.AUTHORITIES_MAX) return null
      if (keys.isEmpty() || keys.size > FrameWire.KEYS_MAX || !keys.all { FrameSetup.isFingerprint(it) }) return null
      val blocks = listed.map { it.trim() }
      val certificates = blocks.map { block -> authority(block)?.takeIf { BLOCK.matches(block) } ?: return null }
      if (ca != null && certificates.none { Pin.fingerprint(it.encoded) == ca }) return null
      return Kept(blocks.joinToString("\n"), keys.joinToString(","))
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
