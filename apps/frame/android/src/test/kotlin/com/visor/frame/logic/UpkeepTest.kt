package com.visor.frame.logic

import com.visor.frame.data.Camera
import com.visor.frame.data.Instants
import com.visor.frame.data.Part
import com.visor.frame.data.Section
import com.visor.frame.data.Sections
import com.visor.frame.data.Upkeeps
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UpkeepTest {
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
