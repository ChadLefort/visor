package com.visor.frame.data

/** A part a vacuum wears out: what it is, and its hours and share of its life left, as it reports them. */
data class Part(val id: String, val name: String, val kind: String, val hours: Double?, val percent: Double?)

/** A fact about the dock or what's fitted: on as Home Assistant says, and whether on means a problem. */
data class DockFact(val id: String, val name: String, val on: Boolean, val problem: Boolean)

/** Do Not Disturb: its switch, whether it's on, and its hours as `HH:MM` when the vacuum reports them. */
data class Quiet(val id: String, val on: Boolean, val from: String?, val to: String?)

/** The vacuum's voice: its volume number and the range it takes. */
data class Volume(val id: String, val value: Double, val min: Double, val max: Double, val step: Double)

/** Lifetime totals, each when the vacuum reports it. */
data class Totals(val cleans: Double?, val hours: Double?, val area: Double?, val areaUnit: String?)

/** One clean: when it set off, in epoch ms, and its minutes cleaning. */
data class Clean(val at: Long, val minutes: Double)

/**
 * A pinned vacuum's upkeep from Visor, each part only when the vacuum reports it. `errors` empty
 * means its error sensors report none; null means it has none to report.
 */
data class VacuumUpkeep(
  val parts: List<Part> = emptyList(),
  val dock: List<DockFact> = emptyList(),
  val errors: List<String>? = null,
  val quiet: Quiet? = null,
  val volume: Volume? = null,
  val totals: Totals? = null,
  val cleans: List<Clean> = emptyList(),
) {
  /** Whether it reports anything at all. */
  val empty get() = parts.isEmpty() && dock.isEmpty() && errors == null && quiet == null && volume == null && totals == null && cleans.isEmpty()
}

/** A camera's ring or motion today, in epoch ms. */
data class CameraEvent(val ring: Boolean, val at: Long)

object Upkeeps {
  /** Visor's upkeep, or null when it isn't one. */
  fun parse(text: String): VacuumUpkeep? = try {
    val j = JsonFields.parse(text)
    VacuumUpkeep(
      parts = j.listOrEmpty("parts") {
        Part(it.string("id"), it.string("name"), it.string("kind"), it.numberOrNull("hours"), it.numberOrNull("percent"))
      },
      dock = j.listOrEmpty("dock") { DockFact(it.string("id"), it.string("name"), it.boolean("on"), it.boolean("problem")) },
      errors = j.stringsOrNull("errors"),
      quiet = j.objOrNull("quiet")?.let { Quiet(it.string("id"), it.boolean("on"), it.stringOrNull("from"), it.stringOrNull("to")) },
      volume = j.objOrNull("volume")?.let {
        Volume(it.string("id"), it.number("value"), it.number("min"), it.number("max"), it.number("step"))
      },
      totals = j.objOrNull("totals")?.let {
        Totals(it.numberOrNull("cleans"), it.numberOrNull("hours"), it.numberOrNull("area"), it.stringOrNull("areaUnit"))
      },
      cleans = j.listOrEmpty("cleans") { clean ->
        Clean(Instants.parse(clean.string("at")) ?: throw BadSection("at isn't an instant"), clean.number("minutes"))
      },
    )
  } catch (e: BadSection) {
    null
  }

  /** A camera's day from Visor, newest first, or null when it isn't one. */
  fun today(text: String): List<CameraEvent>? = try {
    JsonFields.parse(text).list("events") { event ->
      CameraEvent(event.string("kind") == "ring", Instants.parse(event.string("at")) ?: throw BadSection("at isn't an instant"))
    }
  } catch (e: BadSection) {
    null
  }
}
