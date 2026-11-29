package com.visor.frame.logic

import com.visor.frame.data.Brightness
import kotlin.math.roundToInt

object Quick {
  const val AWAKE_MS = 3_600_000L

  fun awake(until: Long?, now: Long) = until != null && until > now

  fun nightClock(nightHours: Boolean, awakeUntil: Long?, now: Long, asked: Boolean) =
    asked || (nightHours && !awake(awakeUntil, now))

  fun level(brightness: Brightness, dark: Boolean, preview: Int?): Int? = preview ?: if (dark) brightness.night else brightness.day

  fun along(raw: Int, range: IntRange): Int = (range.first + raw.coerceIn(0, 100) / 100f * (range.last - range.first)).roundToInt()

  fun share(level: Int, range: IntRange): Int = ((level.coerceIn(range) - range.first) * 100f / (range.last - range.first)).roundToInt()

  fun photoCount(count: Int) = if (count == 1) "1 photo" else "${String.format(java.util.Locale.US, "%,d", count)} photos"
}
