package com.visor.frame.logic

import com.visor.frame.data.Entity
import kotlin.math.roundToInt

/** Mirrors web `home/vacuum.ts`. */
object Vacuums {
  enum class Phase { CLEANING, HOME, DOCKED, PAUSED, IDLE, NEEDS }

  fun phase(state: String): Phase = when (state) {
    "cleaning" -> Phase.CLEANING
    "returning" -> Phase.HOME
    "docked" -> Phase.DOCKED
    "paused" -> Phase.PAUSED
    "error" -> Phase.NEEDS
    else -> Phase.IDLE
  }

  private val WORDS = mapOf(
    Phase.CLEANING to "Cleaning",
    Phase.HOME to "Heading home",
    Phase.DOCKED to "Docked",
    Phase.PAUSED to "Paused",
    Phase.IDLE to "Idle",
    Phase.NEEDS to "Needs you",
  )

  fun status(entity: Entity, state: String = entity.state): String {
    if (state == "unavailable") return "Unavailable"
    val phase = phase(state)
    val words = WORDS.getValue(phase)
    return entity.battery?.takeIf { phase != Phase.NEEDS }?.let { "$words, ${it.roundToInt()}%" } ?: words
  }

  fun phaseText(state: String): String = if (state == "unavailable") "Unavailable" else WORDS.getValue(phase(state))

  fun working(phase: Phase) = phase == Phase.CLEANING || phase == Phase.HOME

  fun stopped(phase: Phase) = phase == Phase.PAUSED || phase == Phase.NEEDS

  private val NAMES = mapOf(
    "vac_and_mop" to "Vacuum and mop",
    "max_plus" to "Max+",
    "deep_plus" to "Deep+",
    "smart_mode" to "Smart",
  )

  fun optionLabel(option: String) = NAMES[option] ?: Entities.humanize(option)

  // Set up in the vacuum's own app, so they mean nothing picked here.
  private val CUSTOM = setOf("custom", "custom_water_flow")

  fun shownOptions(options: List<String>?, current: String?): List<String>? =
    options?.filter { it !in CUSTOM || it == current }
}
