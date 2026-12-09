package com.visor.frame.logic

import java.util.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

class PhotoOrderTest {
  @Test
  fun ordersPhotosByAlbumShuffleOrRandom() {
    val album = PhotoOrder().apply { reset(4, "album") }
    assertEquals(0, album.first())
    assertEquals(listOf(1, 2, 3, 0), generateSequence(0) { album.next(it) }.drop(1).take(4).toList())

    val seeded = Random(7)
    val shuffle = PhotoOrder(seeded::nextDouble).apply { reset(5, "shuffle") }
    var at = shuffle.first()
    val firstRound = mutableListOf(at)
    repeat(4) { at = shuffle.next(at).also { firstRound += it } }
    assertEquals((0 until 5).toSet(), firstRound.toSet())
    val peeked = shuffle.peek(at)
    assertNotEquals(at, peeked)
    assertEquals(peeked, shuffle.next(at))
    at = peeked
    val secondRound = mutableListOf(at)
    repeat(4) { at = shuffle.next(at).also { secondRound += it } }
    assertEquals((0 until 5).toSet(), secondRound.toSet())
    assertEquals("album", PhotoOrder().apply { reset(3, "random") }.mode)
    assertEquals("album", PhotoOrder().apply { reset(3, "sideways") }.mode)
  }
}
