package com.visor.frame.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PhotoChoicesTest {
  @Test
  fun readsTheChoicesAndRefusesOnesOutsideTheContract() {
    val choices = PhotoChoices.parse(
      """{"connected":true,"source":{"kind":"album","id":"family"},"order":"shuffle","albums":[{"id":"family","name":"Family","count":412}]}""",
    )
    assertEquals(PhotoChoices(true, PhotoSource("family"), "shuffle", listOf(Album("family", "Family", 412))), choices)
    assertEquals(PhotoSource.RECENT, PhotoChoices.parse("""{"connected":true,"source":{"kind":"recent"},"order":"album","albums":[]}""")?.source)
    assertNull(PhotoChoices.parse("""{"connected":false,"order":"album","albums":[]}""")?.source)
    assertNull(PhotoChoices.parse("""{"connected":true,"order":"sideways","albums":[]}"""))
    assertNull(PhotoChoices.parse("""{"connected":true,"source":{"kind":"video"},"order":"album","albums":[]}"""))
    assertNull(PhotoChoices.parse("""{"connected":"yes","order":"album","albums":[]}"""))
  }

  @Test
  fun writesASourceAsTheContractTakesIt() {
    assertEquals("""{"kind":"recent"}""", PhotoSource.RECENT.json().toString())
    assertEquals("""{"kind":"album","id":"trips"}""", PhotoSource("trips").json().toString())
  }
}
