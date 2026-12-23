package com.visor.frame.theme

import com.visor.frame.data.Theme
import com.visor.frame.generated.DefaultTokens
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

class TokensTest {
  private fun hex(value: String) = Tokens.parse(value) ?: error("not a color: $value")

  @Test
  fun readsOnlySixDigitHexAndRgba() {
    assertEquals(0xff4ec9b0.toInt(), Tokens.parse("#4ec9b0"))
    assertEquals(Tokens.argb(71, 27, 31, 36), Tokens.parse("rgba(27, 31, 36, 0.28)"))
    for (bad in listOf("#fff", "#4ec9b0ff", "color-mix(in srgb, red, blue)", "var(--accent)", "rgba(300, 0, 0, 1)", "red")) assertNull(bad, Tokens.parse(bad))
  }

  @Test
  fun derivesWhatTheWebPageDerives() {
    for (case in DefaultTokens.DERIVED_CASES) {
      val derived = Tokens.derived(case.colors.mapValues { hex(it.value) })
      for ((token, value) in case.shows) assertEquals("${case.name} $token", hex(value), derived[token])
    }
  }

  @Test
  fun aThemeOverridesOneDarkAndBadValuesKeepTheDefaults() {
    assertEquals(hex("#4ec9b0"), Tokens.DEFAULT["accent"])
    val light = Tokens.of(Theme("github-light", "GitHub Light", false, mapOf("accent" to "#0964cf", "bg-solid" to "#eaeef2", "text" to "var(--x)", "Bad Name" to "#000000")))
    assertFalse(light.dark)
    assertEquals(hex("#0964cf"), light["accent"])
    assertEquals(hex("#eceef2"), light["text"])
    assertEquals(Tokens.withAlpha(hex("#0964cf"), 0.28), light["accent-glow"])
    assertEquals(Tokens.withAlpha(hex("#eaeef2"), 0.9), light["over-photo-strong"])
  }

  @Test
  fun liftsAColorUntilItReadsAtThreeToOne() {
    val white = hex("#ffffff")
    val yellow = hex("#dcdcaa")
    val ink = hex("#1f2328")
    assertEquals(true, Tokens.contrast(yellow, white) < 3.0)
    val lifted = Tokens.readableOn(yellow, white, ink)
    assertEquals(true, Tokens.contrast(lifted, white) >= 3.0)
    assertEquals(yellow, Tokens.readableOn(yellow, hex("#282c34"), hex("#eceef2")))
    val t = Tokens.DEFAULT
    for (token in listOf("yellow", "purple", "muted", "dim", "cyan", "text", "teal", "orange")) {
      assertEquals(token, true, Tokens.contrast(Tokens.readableOn(t[token], t["panel"], t["text"]), t["panel"]) >= 3.0)
    }
  }
}
