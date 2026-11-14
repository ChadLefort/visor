package com.visor.frame.logic

import com.visor.frame.data.Entity
import kotlin.math.roundToInt

/** A vacuum's phases, statuses and option names, as the web frame's `home/vacuum.ts` has them. */
object Vacuums {
  /** What a vacuum is doing, as the frame draws it: its robot, its status and its buttons. */
  enum class Phase { CLEANING, HOME, DOCKED, PAUSED, IDLE, NEEDS }

  /** Home Assistant's vacuum states as phases; anything else is idle. */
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

  /** "Docked, 87%", "Cleaning, 64%" or "Needs you". */
  fun status(entity: Entity, state: String = entity.state): String {
    if (state == "unavailable") return "Unavailable"
    val phase = phase(state)
    val words = WORDS.getValue(phase)
    return entity.battery?.takeIf { phase != Phase.NEEDS }?.let { "$words, ${it.roundToInt()}%" } ?: words
  }

  /** Just what it's doing, "Docked", for a card too narrow for the battery too. */
  fun phaseText(state: String): String = if (state == "unavailable") "Unavailable" else WORDS.getValue(phase(state))

  /** Whether it's out cleaning or on its way back. */
  fun working(phase: Phase) = phase == Phase.CLEANING || phase == Phase.HOME

  /** Whether it stopped partway: paused, or stuck. */
  fun stopped(phase: Phase) = phase == Phase.PAUSED || phase == Phase.NEEDS

  private val NAMES = mapOf(
    "vac_and_mop" to "Vacuum and mop",
    "max_plus" to "Max+",
    "deep_plus" to "Deep+",
    "smart_mode" to "Smart",
  )

  /** An option as the frame names it: "vac_and_mop" is "Vacuum and mop", "max_plus" is "Max+". */
  fun optionLabel(option: String) = NAMES[option] ?: Entities.humanize(option)

  // Set up in the vacuum's own app, so they mean nothing picked here.
  private val CUSTOM = setOf("custom", "custom_water_flow")

  /** The options worth a button: a custom one only while it's in use. */
  fun shownOptions(options: List<String>?, current: String?): List<String>? =
    options?.filter { it !in CUSTOM || it == current }
}
