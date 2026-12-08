package com.visor.frame.logic

import com.visor.frame.data.Entity
import com.visor.frame.data.EntityKind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class EntitiesTest {
  private fun thermostat(state: String, action: String?) = Entity(
    "climate.thermostat", EntityKind.CLIMATE, "Thermostat", "home", state, false,
    current = 72.0, target = 71.0, unit = "°F", humidity = 45.0, hvacAction = action,
    hvacModes = listOf("off", "heat", "cool"), fanModes = listOf("on", "auto", "diffuse"),
    presets = listOf("NoHold", "HoldUntil", "PermanentHold", "TemporaryHold", "VacationHold"),
  )

  @Test
  fun saysTheThermostatByWhatItIsDoingThenItsMode() {
    assertEquals(Entities.ClimateStatus("snowflake", "muted", "Idle, cool at 71°"), Entities.climateStatus(thermostat("cool", "idle")))
    assertEquals(Entities.ClimateStatus("flame", "orange", "Heating to 71°"), Entities.climateStatus(thermostat("heat", "heating")))
    assertEquals(Entities.ClimateStatus("snowflake", "blue", "Cooling to 71°"), Entities.climateStatus(thermostat("cool", "cooling")))
    assertEquals(Entities.ClimateStatus("power", "muted", "Off"), Entities.climateStatus(thermostat("off", "off")))
    assertEquals("thermometer", Entities.climateStatus(thermostat("heat_cool", "idle")).icon)
    assertEquals("Idle, heat and cool at 71°", Entities.climateStatus(thermostat("heat_cool", "idle")).text)
    assertEquals("fan", Entities.climateStatus(thermostat("fan_only", "idle")).icon)
    assertEquals("droplet", Entities.climateStatus(thermostat("dry", "idle")).icon)
    assertEquals("Idle, cool at 71°, 72° now, 45% humidity", Entities.climateText(thermostat("cool", "idle")))
  }

  @Test
  fun tintsTheThermostatByItsModeNotWhatItsDoing() {
    assertEquals("blue", Entities.modeTone("cool"))
    assertEquals("orange", Entities.modeTone("heat"))
    assertEquals("accent", Entities.modeTone("heat_cool"))
    assertEquals("accent", Entities.modeTone("auto"))
    assertEquals(null, Entities.modeTone("off"))
    assertEquals("snowflake", Entities.modeIcon("cool"))
    assertEquals("flame", Entities.modeIcon("heat"))
  }

  @Test
  fun humanizesHomeAssistantsNames() {
    assertEquals("Heat and cool", Entities.humanize("heat_cool"))
    assertEquals("Fan only", Entities.humanize("fan_only"))
    assertEquals("No hold", Entities.humanize("NoHold"))
    assertEquals("Permanent hold", Entities.humanize("PermanentHold"))
    assertEquals("Hold until", Entities.humanize("HoldUntil"))
    assertEquals("Diffuse", Entities.humanize("diffuse"))
    assertEquals("Off", Entities.humanize("off"))
  }

  @Test
  fun picksCoverIconsByDeviceClass() {
    fun cover(deviceClass: String?) = Entity("cover.x", EntityKind.COVER, "X", null, "closed", false, deviceClass = deviceClass)
    assertEquals("garage", Entities.coverIcon(cover("garage")))
    assertEquals("fence", Entities.coverIcon(cover("gate")))
    assertEquals("door", Entities.coverIcon(cover("door")))
    assertEquals("window", Entities.coverIcon(cover("window")))
    for (blind in listOf("blind", "shade", "shutter", "curtain", "awning")) assertEquals("blinds", Entities.coverIcon(cover(blind)))
    assertEquals("arrowUpDown", Entities.coverIcon(cover(null)))
    assertEquals("arrowUpDown", Entities.coverIcon(cover("damper")))
    for (name in listOf("arrowUpDown", "blinds", "fence", "window", "snowflake", "thermometer", "droplet", "power")) {
      assertTrue(name, com.visor.frame.generated.FrameGlyphs.SHAPES.containsKey(name))
    }
  }
}
