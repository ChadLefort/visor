package com.visor.frame.logic

import com.visor.frame.data.Brightness
import kotlin.math.roundToInt

/** What the quick controls decide: the night clock, Stay awake, the screen's level and the sliders' ranges. */
object Quick {
  /** How long Stay awake keeps the frame off the photos and the night clock. */
  const val AWAKE_MS = 3_600_000L

  /** Whether Stay awake runs at `now`. */
  fun awake(until: Long?, now: Long) = until != null && until > now

  /** Whether the idle screen shows the night clock: asked for now, or the night hours unless Stay awake runs. */
  fun nightClock(nightHours: Boolean, awakeUntil: Long?, now: Long, asked: Boolean) =
    asked || (nightHours && !awake(awakeUntil, now))

  /**
   * The level the screen shows, in whole percent, or null to keep the system's: one being dragged
   * first, then the night clock's, else the day's.
   */
  fun level(brightness: Brightness, dark: Boolean, preview: Int?): Int? = preview ?: if (dark) brightness.night else brightness.day

  /** The level `raw` percent along a slider's track picks in `range`. */
  fun along(raw: Int, range: IntRange): Int = (range.first + raw.coerceIn(0, 100) / 100f * (range.last - range.first)).roundToInt()

  /** How far along a slider's track `level` sits, in percent. */
  fun share(level: Int, range: IntRange): Int = ((level.coerceIn(range) - range.first) * 100f / (range.last - range.first)).roundToInt()

  /** "412 photos", "1,208 photos", "1 photo". */
  fun photoCount(count: Int) = if (count == 1) "1 photo" else "${String.format(java.util.Locale.US, "%,d", count)} photos"
}
