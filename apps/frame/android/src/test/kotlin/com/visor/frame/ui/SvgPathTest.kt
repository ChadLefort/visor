package com.visor.frame.ui

import com.visor.frame.generated.MascotPixels
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SvgPathTest {
  private class Recorder : PathSink {
    val points = mutableListOf<Pair<Float, Float>>()
    val commands = StringBuilder()
    override fun moveTo(x: Float, y: Float) { commands.append('M'); points += x to y }
    override fun lineTo(x: Float, y: Float) { commands.append('L'); points += x to y }
    override fun cubicTo(x1: Float, y1: Float, x2: Float, y2: Float, x: Float, y: Float) { commands.append('C'); points += x to y }
    override fun close() { commands.append('Z') }
  }

  private fun record(d: String) = Recorder().also { SvgPath.draw(d, it) }

  @Test
  fun readsRelativeAndImplicitCommands() {
    val r = record("m15 18-6-6 6-6")
    assertEquals("MLL", r.commands.toString())
    assertEquals(listOf(15f to 18f, 9f to 12f, 15f to 6f), r.points)
    assertEquals(listOf(12f to 12f, 12f to 12.01f), record("M12 12v.01").points)
    assertEquals(listOf(3f to 10f, 21f to 10f), record("M3 10h18").points)
  }

  @Test
  fun endsArcsWhereTheyShould() {
    val r = record("M3.34 19a10 10 0 1 1 17.32 0")
    assertTrue(r.commands.startsWith("MC"))
    val end = r.points.last()
    assertEquals(20.66f, end.first, 0.001f)
    assertEquals(19f, end.second, 0.001f)
    val cloud = record("M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242")
    assertEquals(20f, cloud.points.last().first, 0.001f)
    assertEquals(16.242f, cloud.points.last().second, 0.001f)
    // Arc flags may touch the next number, as minifiers write them.
    val packed = record("M0 0a1 1 0 011 1")
    assertEquals(1f to 1f, packed.points.last().let { (x, y) -> Math.round(x * 1000) / 1000f to Math.round(y * 1000) / 1000f })
  }

  @Test
  fun everyIconParsesToTheEnd() {
    for ((name, paths) in com.visor.frame.generated.FrameGlyphs.SHAPES + com.visor.frame.generated.FrameIcons.SHAPES) for (d in paths) {
      val r = record(d)
      assertTrue("$name: $d", r.points.isNotEmpty())
    }
  }

  @Test
  fun mascotsPupilMovesOnlyInsideTheLens() {
    val rest = MascotArt.grid(0, 0)
    val (lens, shell) = rest.indices.partition { MascotPixels.LENS[it] != '.' }
    val glow = MascotPixels.PUPIL.first { it != '.' } - 'a'
    for ((dx, dy) in listOf(-3 to 0, 1 to 1, 9 to 9)) {
      val grid = MascotArt.grid(dx, dy)
      assertEquals(shell.map { rest[it] }, shell.map { grid[it] })
      assertTrue(lens.any { grid[it] == glow })
      assertTrue(lens.any { grid[it] != rest[it] })
    }
  }

  @Test
  fun drawsEveryIconTheOwnerCanPick() {
    for ((name, paths) in com.visor.frame.generated.FrameIcons.SHAPES) {
      val points = paths.flatMap { record(it).points }
      assertTrue(name, points.isNotEmpty())
      assertTrue(name, points.all { (x, y) -> x in -0.5f..24.5f && y in -0.5f..24.5f })
    }
    val card = com.visor.frame.data.Layout.parse(
      """{"tabs":[{"id":"home","title":"Home","areaChips":false,"pages":[{"cards":[{"id":"t","kind":"entity","entity":"climate.thermostat","x":0,"y":1,"w":7,"h":6,"icon":"flame"}]}]}]}""",
    )!!.tabs[0].cards[0]
    assertEquals("flame", card.icon)
    assertTrue(com.visor.frame.generated.FrameIcons.SHAPES.getValue("flame").isNotEmpty())
  }
}
