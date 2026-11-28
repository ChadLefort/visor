package com.visor.frame.theme

import com.visor.frame.data.Theme
import com.visor.frame.generated.DefaultTokens
import kotlin.math.floor
import kotlin.math.pow
import kotlin.math.roundToInt

/**
 * The theme's colors as ARGB ints, by token name: One Dark's built in, the stream's `theme` section
 * over them, and what the frame works out from them (its grounds over photos, the dialog tint,
 * The mascot's glow and the night clock), as the web page's `theme/derived.ts`. Only `#rrggbb` and
 * `rgba()` values pass, since they come over the wire.
 */
class Tokens private constructor(private val colors: Map<String, Int>, val dark: Boolean) {
  operator fun get(name: String): Int = colors[name] ?: colors["text"] ?: FALLBACK

  companion object {
    private const val FALLBACK = 0xffeceef2.toInt()
    private val NAME = Regex("^[a-z][a-z0-9-]{0,60}$")
    private val HEX = Regex("^#([0-9a-fA-F]{6})$")
    private val RGBA = Regex("""^rgba\(\s*(\d{1,3}),\s*(\d{1,3}),\s*(\d{1,3}),\s*(0|1|0?\.\d+)\s*\)$""")

    val DEFAULT: Tokens = of(null)

    /** The theme's tokens over One Dark's, with the frame's own worked out from them. */
    fun of(theme: Theme?): Tokens {
      val merged = LinkedHashMap<String, Int>()
      for ((name, value) in DefaultTokens.COLORS) parse(value)?.let { merged[name] = it }
      theme?.tokens?.forEach { (name, value) ->
        if (NAME.matches(name)) parse(value)?.let { merged[name] = it }
      }
      merged.putAll(derived(merged))
      return Tokens(merged, theme?.dark ?: true)
    }

    /** `#rrggbb` or `rgba(r, g, b, a)` as ARGB, or null for anything else. */
    fun parse(value: String): Int? {
      HEX.matchEntire(value.trim())?.let { return (0xff shl 24) or it.groupValues[1].toInt(16) }
      val match = RGBA.matchEntire(value.trim()) ?: return null
      val (r, g, b) = match.groupValues.drop(1).take(3).map { it.toInt() }
      if (r > 255 || g > 255 || b > 255) return null
      val alpha = (match.groupValues[4].toDouble() * 255).roundToInt()
      return argb(alpha, r, g, b)
    }

    fun argb(a: Int, r: Int, g: Int, b: Int) = (a shl 24) or (r shl 16) or (g shl 8) or b

    fun red(color: Int) = (color shr 16) and 0xff
    fun green(color: Int) = (color shr 8) and 0xff
    fun blue(color: Int) = color and 0xff
    fun alpha(color: Int) = (color ushr 24) and 0xff

    /** A color at `alpha` (0 to 1), its own channels kept. */
    fun withAlpha(color: Int, alpha: Double) = argb((alpha * 255).roundToInt().coerceIn(0, 255), red(color), green(color), blue(color))

    /** Each channel times `share`, rounded down: toward black below 1. */
    fun scaled(color: Int, share: Double) =
      argb(0xff, floor(red(color) * share).toInt(), floor(green(color) * share).toInt(), floor(blue(color) * share).toInt())

    private fun lightened(color: Int, share: Double): Int {
      fun lift(value: Int) = (value + (255 - value) * share).roundToInt().coerceIn(0, 255)
      return argb(0xff, lift(red(color)), lift(green(color)), lift(blue(color)))
    }

    private fun luminance(color: Int) = (0.2126 * red(color) + 0.7152 * green(color) + 0.0722 * blue(color)) / 255

    /** WCAG's relative luminance, for contrast. */
    private fun relative(color: Int): Double {
      fun linear(value: Int): Double {
        val share = value / 255.0
        return if (share <= 0.03928) share / 12.92 else ((share + 0.055) / 1.055).pow(2.4)
      }
      return 0.2126 * linear(red(color)) + 0.7152 * linear(green(color)) + 0.0722 * linear(blue(color))
    }

    /** A color lifted toward white just enough to read at 4.5:1 on black. */
    fun readableOnBlack(color: Int): Int {
      var share = 0.0
      while (share < 1) {
        val lifted = lightened(color, share)
        if ((relative(lifted) + 0.05) / 0.05 >= 4.5) return lifted
        share += 0.05
      }
      return 0xffffffff.toInt()
    }

    /** How two opaque colors contrast, by WCAG's ratio. */
    fun contrast(a: Int, b: Int): Double {
      val (light, dark) = listOf(relative(a), relative(b)).sortedDescending()
      return (light + 0.05) / (dark + 0.05)
    }

    /**
     * `color` lifted toward `toward` just enough to read at `ratio` on `surface`, as the night
     * clock lifts its colors: the theme's palette stays, only made legible where it isn't.
     */
    fun readableOn(color: Int, surface: Int, toward: Int, ratio: Double = 3.0): Int {
      var share = 0.0
      while (share <= 1.0) {
        val mixed = argb(
          0xff,
          (red(color) + (red(toward) - red(color)) * share).roundToInt(),
          (green(color) + (green(toward) - green(color)) * share).roundToInt(),
          (blue(color) + (blue(toward) - blue(color)) * share).roundToInt(),
        )
        if (contrast(mixed, surface) >= ratio) return mixed
        share += 0.05
      }
      return toward
    }

    private fun opaque(colors: Map<String, Int>, name: String) = colors[name]?.takeIf { alpha(it) == 0xff }

    /**
     * What the frame needs beyond a theme's tokens. The night clock stays black in every theme,
     * its text in the theme's `dim` and `accent` lifted to read on black.
     */
    fun derived(colors: Map<String, Int>): Map<String, Int> {
      val out = LinkedHashMap<String, Int>()
      out["night"] = 0xff000000.toInt()
      out["night-panel"] = argb((0.9 * 255).roundToInt(), 0, 0, 0)
      opaque(colors, "bg-solid")?.let { bg ->
        out["over-photo"] = withAlpha(bg, 0.74)
        out["over-photo-strong"] = withAlpha(bg, 0.9)
        out["scrim"] = withAlpha(scaled(bg, if (luminance(bg) > 0.5) 0.1 else 0.4), 0.72)
      }
      opaque(colors, "accent")?.let { accent ->
        out["accent-dim"] = scaled(accent, 0.5)
        out["accent-glow"] = withAlpha(accent, 0.28)
        out["accent-glow-near"] = withAlpha(accent, 0.2)
        out["night-accent"] = readableOnBlack(accent)
      }
      opaque(colors, "dim")?.let { out["night-text"] = readableOnBlack(it) }
      val blue = opaque(colors, "blue")
      val orange = opaque(colors, "orange")
      val bg = opaque(colors, "bg-solid")
      if (blue != null && orange != null && bg != null) out += series(blue, orange, luminance(bg) > 0.5)
      return out
    }

    private fun linear(value: Int): Double {
      val share = value / 255.0
      return if (share <= 0.04045) share / 12.92 else ((share + 0.055) / 1.055).pow(2.4)
    }

    private fun gamma(value: Double): Int {
      val clamped = value.coerceIn(0.0, 1.0)
      val share = if (clamped <= 0.0031308) 12.92 * clamped else 1.055 * clamped.pow(1 / 2.4) - 0.055
      return (share * 255).roundToInt().coerceIn(0, 255)
    }

    // A color's OKLab hue, in radians.
    private fun hue(color: Int): Double {
      val r = linear(red(color))
      val g = linear(green(color))
      val b = linear(blue(color))
      val l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
      val m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
      val s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
      return Math.atan2(
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      )
    }

    /** `color`'s hue at OKLCH lightness and chroma, as the desktop's `oklch(from …)` steps it. */
    fun stepped(color: Int, lightness: Double, chroma: Double): Int {
      val h = hue(color)
      val a = chroma * Math.cos(h)
      val b = chroma * Math.sin(h)
      val l = (lightness + 0.3963377774 * a + 0.2158037573 * b).pow(3)
      val m = (lightness - 0.1055613458 * a - 0.0638541728 * b).pow(3)
      val s = (lightness - 0.0894841775 * a - 1.291485548 * b).pow(3)
      return argb(
        0xff,
        gamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
        gamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
        gamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
      )
    }

    /**
     * The charts' two series from the theme's blue and orange, at steps checked for color
     * blindness: lighter and softer on a dark ground, deeper on a light one, as the web draws them.
     */
    private fun series(blue: Int, orange: Int, light: Boolean) = if (light) {
      mapOf("series-first" to stepped(blue, 0.55, 0.15), "series-second" to stepped(orange, 0.58, 0.14))
    } else {
      mapOf("series-first" to stepped(blue, 0.6, 0.11), "series-second" to stepped(orange, 0.63, 0.12))
    }
  }
}
