package com.visor.frame.logic

import com.visor.frame.data.Camera
import com.visor.frame.data.DockFact
import com.visor.frame.data.Instants
import com.visor.frame.data.Part
import com.visor.frame.data.Section
import com.visor.frame.data.Sections
import com.visor.frame.data.Upkeeps
import java.util.Locale
import java.util.TimeZone
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UpkeepTest {
  private val zone = TimeZone.getTimeZone("America/New_York")
  private val formats = Formats(Locale.US, zone, is24 = false)
  /** Friday, November 13, 2026, 6:00 PM in New York. */
  private val now = Instants.parse("2026-11-13T18:00:00", zone) ?: 0
  private fun local(text: String) = Instants.parse(text, zone) ?: 0

  private val brush = Part("sensor.a", "Main brush", "brush", null, null)

  @Test
  fun aPartSaysWhatItHasLeftOrThatItIsDue() {
    assertEquals("212 h left", UpkeepText.part(brush.copy(hours = 212.0, percent = 71.0)))
    assertEquals("3.9 h left", UpkeepText.part(brush.copy(hours = 3.94)))
    assertEquals("43% left", UpkeepText.part(brush.copy(percent = 43.0)))
    assertEquals("Replace soon", UpkeepText.part(brush.copy(hours = 20.0, percent = 10.0)))
    assertEquals("Clean soon", UpkeepText.part(brush.copy(kind = "sensor", hours = 3.9, percent = 13.0)))
    assertEquals("Replace soon", UpkeepText.part(brush.copy(hours = 0.0)))
  }

  @Test
  fun dockFactsReadAsFittedOrFine() {
    val tank = DockFact("b", "Water tank", on = true, problem = false)
    val shortage = DockFact("c", "Water shortage", on = false, problem = true)
    assertEquals("Attached", UpkeepText.fact(tank))
    assertFalse(UpkeepText.wants(tank))
    assertEquals("Not attached", UpkeepText.fact(tank.copy(on = false)))
    assertTrue(UpkeepText.wants(tank.copy(on = false)))
    assertEquals("Fine", UpkeepText.fact(shortage))
    assertEquals("Check it", UpkeepText.fact(shortage.copy(on = true)))
    assertTrue(UpkeepText.wants(shortage.copy(on = true)))
  }

  @Test
  fun lengthsTotalsAndHoursReadAsTheWebSaysThem() {
    assertEquals(listOf("46 min", "1 h 32 min", "2 h"), listOf(46.0, 92.0, 120.0).map(UpkeepText::length))
    assertEquals("6,240 m²", UpkeepText.total(6240.0, "m²"))
    assertEquals("10:00 PM to 8:00 AM", UpkeepText.hoursSpan("22:00", "08:00"))
    assertEquals("12:30 AM to 12:00 PM", UpkeepText.hoursSpan("00:30", "12:00"))
  }

  @Test
  fun aPastMomentSaysItsTimeInFullWithItsDayOnceNotToday() {
    assertEquals("4:57 PM", formats.moment(local("2026-11-13T16:57:00"), now))
    assertEquals("Today, 1:12 PM", formats.moment(local("2026-11-13T13:12:00"), now, today = true))
    assertEquals("Yesterday, 7:30 PM", formats.moment(local("2026-11-12T19:30:00"), now))
    assertEquals("Tuesday, 7:30 PM", formats.moment(local("2026-11-10T19:30:00"), now))
    assertEquals("Nov 3, 7:05 AM", formats.moment(local("2026-11-03T07:05:00"), now))
  }

  @Test
  fun readsVisorsUpkeepAndLeavesOutWhatTheVacuumDoesntReport() {
    val upkeep = Upkeeps.parse(
      """{"parts":[{"id":"sensor.b","name":"Main brush","kind":"brush","hours":212,"percent":71}],
        "dock":[{"id":"binary_sensor.m","name":"Mop","on":true,"problem":false}],"errors":[],
        "quiet":{"id":"switch.d","on":true,"from":"22:00","to":"08:00"},
        "volume":{"id":"number.v","value":60,"min":0,"max":100,"step":1},
        "totals":{"cleans":212,"hours":187,"area":6240,"areaUnit":"m²"},
        "cleans":[{"at":"2026-11-13T18:00:00.000Z","minutes":46}]}""",
    )
    assertEquals(Part("sensor.b", "Main brush", "brush", 212.0, 71.0), upkeep?.parts?.single())
    assertEquals(emptyList<String>(), upkeep?.errors)
    assertEquals("08:00", upkeep?.quiet?.to)
    assertEquals(60.0, upkeep?.volume?.value)
    assertEquals(Instants.parse("2026-11-13T18:00:00.000Z"), upkeep?.cleans?.single()?.at)
    assertFalse(upkeep?.empty ?: true)

    val plain = Upkeeps.parse("{}")
    assertTrue(plain?.empty ?: false)
    assertNull(plain?.errors)
    assertNull(Upkeeps.parse("[]"))
  }

  @Test
  fun readsACamerasDayAndItsQuietHour() {
    val events = Upkeeps.today("""{"events":[{"kind":"motion","at":"2026-11-13T22:50:00.000Z"},{"kind":"ring","at":"2026-11-13T21:57:00.000Z"}]}""")
    assertEquals(listOf(false, true), events?.map { it.ring })
    assertNull(Upkeeps.today("""{"events":[{"kind":"ring","at":"soon"}]}"""))

    @Suppress("UNCHECKED_CAST")
    val cameras = Sections.parse(
      Section.CAMERAS,
      """[{"id":"camera.door","name":"Front Door","ring":"2026-11-13T21:57:00.000Z","quiet":"2026-11-13T23:57:00.000Z"}]""",
    ) as Map<String, Camera>
    val door = cameras.getValue("camera.door")
    assertEquals(Instants.parse("2026-11-13T21:57:00.000Z"), door.ring)
    assertNull(door.motion)
    assertEquals(Instants.parse("2026-11-13T23:57:00.000Z"), door.quiet)
  }
}
