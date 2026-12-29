package com.visor.frame.logic

import com.visor.frame.cases.Cases
import com.visor.frame.cases.int
import com.visor.frame.data.Focus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PhotoFitTest {
  @Test
  fun coversTheScreenAsTheSharedRulesDo() {
    for (case in Cases.of("fit")) {
      val photo = case.obj("photo")
      val box = case.obj("box")
      val covers = PhotoFit.covers(photo.int("width"), photo.int("height"), box.int("width"), box.int("height"))
      assertEquals(case.string("name"), case.boolean("covers"), covers)
    }
  }

  @Test
  fun fitsPhotosWithoutOddCrops() {
    val filled = PhotoFit.place(1280, 720, 0, 0, 1280, 800, false)
    assertEquals(800f, filled.height, 0.01f)
    val square = PhotoFit.place(800, 800, 0, 0, 1280, 800, false)
    assertEquals(240f, square.left, 0.01f)
    assertEquals(800f, square.width, 0.01f)
    val forced = PhotoFit.place(800, 800, 0, 0, 1280, 800, true)
    assertEquals(1280f, forced.width, 0.01f)
    assertEquals(listOf(listOf(0, 0, 632, 800), listOf(648, 0, 632, 800)), PhotoFit.boxes(2, 1280, 800).map { it.toList() })
    val tall = PhotoFit.place(533, 800, 648, 0, 632, 800, false)
    assertEquals(648f + (632 - 533) / 2f, tall.left, 0.5f)
    assertTrue(PhotoFit.portrait(533, 800))
    assertFalse(PhotoFit.portrait(800, 800))
  }

  @Test
  fun cropsFilledPhotosAroundTheirFocus() {
    val top = PhotoFit.place(1200, 900, 0, 0, 1280, 800, true)
    assertEquals(0f, top.top, 0.01f)
    assertEquals(0f, top.left, 0.01f)
    val tallFilled = PhotoFit.place(1200, 1600, 0, 0, 1280, 800, true)
    assertEquals(400f, tallFilled.top + 0.4f * tallFilled.height, 0.01f)
    assertEquals(-80f, PhotoFit.place(1200, 900, 0, 0, 1280, 800, true, Focus(0.5f, 0.5f)).top, 0.01f)
    assertEquals(-160f, PhotoFit.place(1200, 900, 0, 0, 1280, 800, true, Focus(0.5f, 0.95f)).top, 0.01f)
    assertEquals(0f, PhotoFit.place(1200, 900, 0, 0, 1280, 800, true, Focus(0.5f, 0.1f)).top, 0.01f)
    val wide = PhotoFit.place(2400, 800, 0, 0, 1280, 800, true, Focus(0.4f, 0.5f))
    assertEquals(640f, wide.left + 0.4f * wide.width, 0.01f)
    assertEquals(0f, wide.top, 0.01f)
    assertEquals(0f, PhotoFit.place(2400, 800, 0, 0, 1280, 800, true, Focus(0.1f, 0.5f)).left, 0.01f)
    assertEquals(-560f, PhotoFit.place(2400, 800, 0, 0, 1280, 800, true).left, 0.01f)
    val half = PhotoFit.place(600, 1200, 648, 0, 632, 800, true, Focus(0.5f, 0.6f))
    assertEquals(648f, half.left, 0.01f)
    assertEquals(400f, half.top + 0.6f * half.height, 0.01f)
    val whole = PhotoFit.place(800, 800, 0, 0, 1280, 800, false, Focus(0.1f, 0.9f))
    assertEquals(240f, whole.left, 0.01f)
    assertEquals(0f, whole.top, 0.01f)
  }
}
