package com.visor.frame.logic

import com.visor.frame.data.Entity
import com.visor.frame.data.EntityKind
import org.junit.Assert.assertEquals
import org.junit.Test

class VacuumsTest {
  private val scooter = Entity("vacuum.scooter", EntityKind.VACUUM, "Scooter", null, "docked", false, battery = 87.0)

  @Test
  fun statusSaysWhatItsDoingAndItsBattery() {
    assertEquals("Docked, 87%", Vacuums.status(scooter))
    assertEquals("Heading home, 87%", Vacuums.status(scooter, "returning"))
    // In trouble, the battery doesn't matter.
    assertEquals("Needs you", Vacuums.status(scooter, "error"))
    assertEquals("Idle", Vacuums.status(scooter.copy(battery = null), "idle"))
    assertEquals("Unavailable", Vacuums.status(scooter, "unavailable"))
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
