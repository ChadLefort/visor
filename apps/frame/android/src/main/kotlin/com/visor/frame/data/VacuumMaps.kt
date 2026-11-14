package com.visor.frame.data

/** A room on a vacuum's map: its letter in the cells, its name, the area it cleans, and the cell its name goes on. */
class MapRoom(val letter: Char, val name: String, val area: String?, val x: Float, val y: Float)

/**
 * A vacuum's map from Visor: `width` by `height` cells, each `.` outside, `#` a wall or furniture,
 * or a room's letter; its rooms; the robot's cell, when the map shows it; and whether an area drawn
 * on it can be cleaned. `version` changes whenever Home Assistant draws a new map.
 */
class VacuumMap(
  val version: String,
  val width: Int,
  val height: Int,
  val cells: CharArray,
  val rooms: List<MapRoom>,
  val robot: Pair<Float, Float>?,
  val zones: Boolean = false,
) {
  fun at(x: Int, y: Int): Char = if (x in 0 until width && y in 0 until height) cells[y * width + x] else '.'
}

object VacuumMaps {
  private val RUN = Regex("(\\d+)(\\D)")
  private const val MOST = 400

  /** Visor's map, or null when it isn't one: rows of runs, `12.3#40a`, each as wide as the map. */
  fun parse(text: String): VacuumMap? = try {
    val j = JsonFields.parse(text)
    val width = j.number("width").toInt()
    val height = j.number("height").toInt()
    require(width in 1..MOST && height in 1..MOST)
    val rows = j.stringsOrNull("rows") ?: emptyList()
    require(rows.size == height)
    val cells = CharArray(width * height) { '.' }
    rows.forEachIndexed { y, row ->
      var x = 0
      for (run in RUN.findAll(row)) {
        val count = run.groupValues[1].toInt()
        val symbol = run.groupValues[2][0]
        repeat(count) { if (x < width) cells[y * width + x++] = symbol }
      }
    }
    VacuumMap(
      version = j.string("version"),
      width = width,
      height = height,
      cells = cells,
      rooms = j.list("rooms") {
        MapRoom(it.string("letter").first(), it.string("name"), it.stringOrNull("area"), it.number("x").toFloat(), it.number("y").toFloat())
      },
      robot = j.objOrNull("robot")?.let { it.number("x").toFloat() to it.number("y").toFloat() },
      zones = j.booleanOrNull("zones") == true,
    )
  } catch (e: BadSection) {
    null
  } catch (e: IllegalArgumentException) {
    null
  }
}
