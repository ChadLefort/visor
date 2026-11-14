package com.visor.frame.theme

import com.visor.frame.data.Theme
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

  /** The values the web page's derivedTokens gives for three built-in themes. */
  @Test
  fun derivesWhatTheWebPageDerives() {
    val cases = mapOf(
      Triple("#1b1f24", "#4ec9b0", "#9199a8") to listOf("rgba(10, 12, 14, 0.72)", "#276458", "#4ec9b0", "#9199a8"),
      Triple("#eaeef2", "#0964cf", "#59636e") to listOf("rgba(23, 23, 24, 0.72)", "#043267", "#2274d4", "#727a84"),
      Triple("#191a21", "#bd93f9", "#9aa0c4") to listOf("rgba(10, 10, 13, 0.72)", "#5e497c", "#bd93f9", "#9aa0c4"),
    )
    for ((input, expected) in cases) {
      val derived = Tokens.derived(mapOf("bg-solid" to hex(input.first), "accent" to hex(input.second), "dim" to hex(input.third)))
      assertEquals(hex(expected[0]), derived["scrim"])
      assertEquals(hex(expected[1]), derived["accent-dim"])
      assertEquals(hex(expected[2]), derived["night-accent"])
      assertEquals(hex(expected[3]), derived["night-text"])
      assertEquals(Tokens.withAlpha(hex(input.first), 0.74), derived["over-photo"])
      assertEquals(Tokens.withAlpha(hex(input.second), 0.28), derived["accent-glow"])
      assertEquals(0xff000000.toInt(), derived["night"])
    }
  }

  /** The chart colors the web page's derivedTokens gives on One Dark and GitHub Light. */
  @Test
  fun stepsTheChartColorsAsTheWebPageDoes() {
    val dark = Tokens.derived(mapOf("bg-solid" to hex("#1b1f24"), "blue" to hex("#569cd6"), "orange" to hex("#ffb86c")))
    assertEquals(hex("#4186be"), dark["series-first"])
    assertEquals(hex("#b9792d"), dark["series-second"])
    val light = Tokens.derived(mapOf("bg-solid" to hex("#eaeef2"), "blue" to hex("#0969da"), "orange" to hex("#bc4c00")))
    assertEquals(hex("#3270c7"), light["series-first"])
    assertEquals(hex("#bc5a29"), light["series-second"])
  }

  @Test
  fun aThemeOverridesOneDarkAndBadValuesKeepTheDefaults() {
    assertEquals(hex("#4ec9b0"), Tokens.DEFAULT["accent"])
    val light = Tokens.of(Theme("github-light", "GitHub Light", false, mapOf("accent" to "#0964cf", "bg-solid" to "#eaeef2", "text" to "var(--x)", "Bad Name" to "#000000")))
    assertFalse(light.dark)
    assertEquals(hex("#0964cf"), light["accent"])
    assertEquals(hex("#eceef2"), light["text"])
    assertEquals(hex("#043267"), light["accent-dim"])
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
    // A color that already reads stays as it is.
    assertEquals(yellow, Tokens.readableOn(yellow, hex("#282c34"), hex("#eceef2")))
    // Every One Dark weather color reads on its panel.
    val t = Tokens.DEFAULT
    for (token in listOf("yellow", "purple", "muted", "dim", "cyan", "text", "teal", "orange")) {
      assertEquals(token, true, Tokens.contrast(Tokens.readableOn(t[token], t["panel"], t["text"]), t["panel"]) >= 3.0)
    }
  }
}
