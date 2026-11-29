package com.visor.frame.data

data class Part(val id: String, val name: String, val kind: String, val hours: Double?, val percent: Double?)

/** [problem] indicates whether `on == true` is an error state. */
data class DockFact(val id: String, val name: String, val on: Boolean, val problem: Boolean)

/** [from] and [to] are `HH:MM` when reported. */
data class Quiet(val id: String, val on: Boolean, val from: String?, val to: String?)

data class Volume(val id: String, val value: Double, val min: Double, val max: Double, val step: Double)

data class Totals(val cleans: Double?, val hours: Double?, val area: Double?, val areaUnit: String?)

data class Clean(val at: Long, val minutes: Double)

/** Empty [errors] means sensors reported none; null means the vacuum has no error sensors. */
data class VacuumUpkeep(
  val parts: List<Part> = emptyList(),
  val dock: List<DockFact> = emptyList(),
  val errors: List<String>? = null,
  val quiet: Quiet? = null,
  val volume: Volume? = null,
  val totals: Totals? = null,
  val cleans: List<Clean> = emptyList(),
) {
  val empty get() = parts.isEmpty() && dock.isEmpty() && errors == null && quiet == null && volume == null && totals == null && cleans.isEmpty()
}

data class CameraEvent(val ring: Boolean, val at: Long)

object Upkeeps {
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

  fun today(text: String): List<CameraEvent>? = try {
    JsonFields.parse(text).list("events") { event ->
      CameraEvent(event.string("kind") == "ring", Instants.parse(event.string("at")) ?: throw BadSection("at isn't an instant"))
    }
  } catch (e: BadSection) {
    null
  }
}
