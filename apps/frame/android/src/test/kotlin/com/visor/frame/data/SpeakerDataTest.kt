package com.visor.frame.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SpeakerDataTest {
  @Test
  fun readsWhatASpeakersViewShowsAndDropsWhatItDoesntKnow() {
    val home = Sections.parse(
      Section.HOME,
      """{"connected":true,"areas":[],"entities":[{"id":"media_player.living","kind":"media","name":"Living Room","state":"playing",
        "sensitive":false,"mediaTitle":"Holocene","mediaAlbum":"Bon Iver","mediaDuration":336,"mediaPosition":134,
        "mediaPositionAt":"2026-11-12T19:40:00.000Z","mediaSource":"Spotify","mediaArt":"abc123","volume":45,"muted":false,
        "shuffle":true,"repeat":"forever","groupMembers":["media_player.living","media_player.kitchen"],
        "mediaControls":["seek","volume"]},
        {"id":"media_player.bad","kind":"media","name":"Bad","state":"idle","sensitive":false,"mediaArt":"../secret"}]}""",
    ) as Home
    val living = home.entities[0]
    assertEquals("Bon Iver", living.mediaAlbum)
    assertEquals(336.0, living.mediaDuration)
    assertEquals(1_794_512_400_000L, living.mediaPositionAt)
    assertEquals("abc123", living.mediaArt)
    assertEquals(45.0, living.volume)
    assertEquals(true, living.shuffle)
    // A repeat Visor never sends reads as none.
    assertNull(living.repeat)
    assertEquals(listOf("media_player.living", "media_player.kitchen"), living.groupMembers)
    assertEquals(listOf("seek", "volume"), living.mediaControls)
    // An artwork version that isn't one can't reach a URL.
    assertNull(home.entities[1].mediaArt)
  }

  @Test
  fun readsASensorsRangeAndASpeakersQueue() {
    val range = History.range("""{"unit":"°F","points":[[1794500000,70.1],[1794490000,69.5],["x",1]]}""")
    assertEquals("°F", range?.unit)
    assertEquals(listOf(1_794_490_000_000L to 69.5, 1_794_500_000_000L to 70.1), range?.points)
    assertNull(History.range("not json"))
    assertEquals(
      listOf(QueueItem("Towers", "Bon Iver", 188.0)),
      MediaQueues.parse("""{"items":[{"title":"Towers","artist":"Bon Iver","duration":188}]}"""),
    )
    assertNull(MediaQueues.parse("""{"items":"no"}"""))
  }
}
