package com.visor.frame.logic

import com.visor.frame.data.Layout
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PanelTest {
  private fun layout(fields: String) =
    Layout.parse("""{"tabs":[{"id":"home","title":"Home","areaChips":false,"pages":[{"cards":[]}]}]$fields}""")!!

  @Test
  fun readsTheOwnersPanelsOrTodaysLook() {
    assertEquals(Panel(40, 12), layout(""","panelOpacity":40,"panelBlur":12""").panel)
    assertEquals(Panel(0, 24), layout(""","panelOpacity":0,"panelBlur":24""").panel)
    // Unset, or anything Settings doesn't offer, is 74% and no blur.
    assertEquals(Panel(74, 0), layout("").panel)
    for (other in listOf("-1", "101", "40.5", "\"40\"", "null"))
      assertEquals(other, Panel(74, 0), layout(""","panelOpacity":$other,"panelBlur":$other""").panel)
    assertEquals(Panel(74, 0), layout(""","panelBlur":25""").panel)
  }

  @Test
  fun givesTheNeedsPillAStepMore() {
    assertEquals(0.74, Panel().alpha, 1e-9)
    assertEquals(0.9, Panel().strong, 1e-9)
    assertEquals(1.0, Panel(95, 0).strong, 1e-9)
  }

  @Test
  fun blursOnACopyAQuarterTheSize() {
    assertEquals(0, PhotoBlur.radius(0, 1280))
    // At least one pixel of blur once there's any.
    assertEquals(1, PhotoBlur.radius(1, 1280))
    assertEquals(6, PhotoBlur.radius(24, 1280))
    assertEquals(3, PhotoBlur.radius(24, 640))
  }

  @Test
  fun keepsAFlatColorAndSpreadsAPointEvenly() {
    val flat = IntArray(30 * 20) { 0xff336699.toInt() }
    PhotoBlur.blur(flat, 30, 20, 3)
    assertTrue(flat.all { it == 0xff336699.toInt() })

    // One white pixel on black spreads the same way each side of it, every pixel still opaque.
    val size = 21
    val point = IntArray(size * size) { 0xff000000.toInt() }
    point[10 * size + 10] = 0xffffffff.toInt()
    PhotoBlur.blur(point, size, size, 2)
    val red = { x: Int, y: Int -> (point[y * size + x] shr 16) and 0xff }
    assertEquals(red(8, 10), red(12, 10))
    assertEquals(red(10, 8), red(10, 12))
    assertEquals(red(8, 10), red(10, 8))
    assertTrue(red(10, 10) in 1 until 255)
    assertTrue(red(10, 10) > red(12, 10))
    assertArrayEquals(IntArray(size) { 0xff }, IntArray(size) { point[it] ushr 24 })
  }
}
