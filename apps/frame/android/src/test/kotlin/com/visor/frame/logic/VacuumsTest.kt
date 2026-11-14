package com.visor.frame.logic

import com.visor.frame.data.Entity
import com.visor.frame.data.EntityKind
import org.junit.Assert.assertEquals
import org.junit.Test

class VacuumsTest {
  private val doretta = Entity("vacuum.doretta", EntityKind.VACUUM, "Doretta", null, "docked", false, battery = 87.0)

  @Test
  fun statusSaysWhatItsDoingAndItsBattery() {
    assertEquals("Docked, 87%", Vacuums.status(doretta))
    assertEquals("Heading home, 87%", Vacuums.status(doretta, "returning"))
    // In trouble, the battery doesn't matter.
    assertEquals("Needs you", Vacuums.status(doretta, "error"))
    assertEquals("Idle", Vacuums.status(doretta.copy(battery = null), "idle"))
    assertEquals("Unavailable", Vacuums.status(doretta, "unavailable"))
  }

  @Test
  fun optionsReadAsPeopleSayThem() {
    assertEquals("Vacuum and mop", Vacuums.optionLabel("vac_and_mop"))
    assertEquals("Max+", Vacuums.optionLabel("max_plus"))
    assertEquals("Deep+", Vacuums.optionLabel("deep_plus"))
    assertEquals("Balanced", Vacuums.optionLabel("balanced"))
  }

  @Test
  fun customOptionsShowOnlyWhileInUse() {
    val levels = listOf("quiet", "balanced", "custom")
    assertEquals(listOf("quiet", "balanced"), Vacuums.shownOptions(levels, "balanced"))
    assertEquals(levels, Vacuums.shownOptions(levels, "custom"))
  }
}
