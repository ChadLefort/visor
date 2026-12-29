package com.visor.frame.cases

import com.visor.frame.data.Entity
import com.visor.frame.data.EntityKind
import com.visor.frame.data.JsonFields

object Cases {
  private val all = JsonFields.parse(resource("cases"))

  fun resource(name: String) = javaClass.getResource("/$name.json")?.readText() ?: error("No test resource $name.json")

  fun of(name: String): List<JsonFields> = all.list(name) { it }

  fun group(name: String): JsonFields = all.obj(name)
}

fun JsonFields.int(key: String) = number(key).toInt()
fun JsonFields.intOrNull(key: String) = numberOrNull(key)?.toInt()
fun JsonFields.long(key: String) = number(key).toLong()
fun JsonFields.float(key: String) = number(key).toFloat()
fun JsonFields.numbers(key: String) = numbersOrNull(key) ?: error("$key isn't numbers")
fun JsonFields.ints(key: String) = numbers(key).map { it.toInt() }
fun JsonFields.strings(key: String) = stringsOrNull(key) ?: error("$key isn't texts")

fun JsonFields.entity(
  kind: EntityKind = EntityKind.of(string("kind")) ?: error("Unknown kind ${string("kind")}"),
) = Entity(
  "${kind.wire}.case", kind, "Case", null, stringOrNull("state") ?: "on", false,
  brightness = numberOrNull("brightness"),
  colorTemp = numberOrNull("colorTemp"),
  minColorTemp = numberOrNull("minColorTemp"),
  rgb = numbersOrNull("rgb"),
  dimmable = booleanOrNull("dimmable"),
  target = numberOrNull("target"),
  unit = stringOrNull("unit"),
  hvacAction = stringOrNull("hvacAction"),
  mediaTitle = stringOrNull("mediaTitle"),
  battery = numberOrNull("battery"),
  speeds = intOrNull("speeds"),
  percentage = numberOrNull("percentage"),
  oscillating = booleanOrNull("oscillating"),
  position = numberOrNull("position"),
  tilt = numberOrNull("tilt"),
  deviceClass = stringOrNull("deviceClass"),
)

