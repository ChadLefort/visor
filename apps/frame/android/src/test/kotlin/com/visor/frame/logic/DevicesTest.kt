package com.visor.frame.logic

import com.visor.frame.data.Entity
import com.visor.frame.data.EntityKind
import com.visor.frame.data.HomeCall
import com.visor.frame.data.Home
import com.visor.frame.data.Section
import com.visor.frame.data.Sections
import com.visor.frame.net.VisorApi
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Covers, locks and fans as the web frame's `home/devices.test.ts` reads them. */
class DevicesTest {
  private val fan = Entity("fan.bedroom", EntityKind.FAN, "Bedroom fan", null, "on", false, percentage = 50.0, speeds = 4, oscillating = true, direction = "forward")
  private val plainFan = Entity("fan.plain", EntityKind.FAN, "Plain", null, "on", false)
  private val desk = Entity("cover.study_desk", EntityKind.COVER, "Study Desk", null, "closed", false, canStop = true)
  private val blinds = desk.copy(id = "cover.blinds", deviceClass = "blind", position = 50.0, tilt = 50.0)

  @Test
  fun givesAFanAButtonPerSpeedOrQuarterStepsWhenItHasMany() {
    assertEquals(listOf(25, 50, 75, 100), Devices.fanSpeeds(fan).map { it.percent })
    assertEquals(listOf("1", "2", "3", "4"), Devices.fanSpeeds(fan).map { it.label })
    assertEquals(listOf(33, 67, 100), Devices.fanSpeeds(fan.copy(speeds = 3)).map { it.percent })
    assertEquals(listOf("25%", "50%", "75%", "100%"), Devices.fanSpeeds(fan.copy(speeds = 100)).map { it.label })
    assertTrue(Devices.fanSpeeds(plainFan).isEmpty())
  }

  @Test
  fun saysTheSpeedAFanRunsAt() {
    assertEquals(1, Devices.fanSpeedAt(fan, 50.0))
    assertEquals(2, Devices.fanSpeedAt(fan, 70.0))
    assertNull(Devices.fanSpeedAt(fan, 0.0))
    assertEquals("Speed 2 of 4", Devices.fanStatus(fan, true))
    assertEquals("On, 40%", Devices.fanStatus(fan.copy(speeds = 100, percentage = 40.0), true))
    assertEquals("Off", Devices.fanStatus(fan, false))
    assertEquals("On", Devices.fanStatus(plainFan, true))
    assertEquals("Speed 2 of 4", Entities.stateText(fan))
  }

  @Test
  fun opensAScreenOnlyForAFanOrCoverThatDoesMoreThanItsCard() {
    assertTrue(Devices.fanHasView(fan))
    assertFalse(Devices.fanHasView(plainFan))
    assertTrue(Devices.fanHasView(plainFan.copy(oscillating = false)))
    assertTrue(Devices.coverHasView(blinds))
    assertFalse(Devices.coverHasView(desk))
  }

  @Test
  fun fitsTheSpeedsOnAFanCardOnlyWith48PxEach() {
    assertFalse(Devices.speedsFit(fan, 188f, 1f))
    assertTrue(Devices.speedsFit(fan, 348f, 1f))
    assertFalse(Devices.speedsFit(plainFan, 1000f, 1f))
  }

  @Test
  fun wordsACoversDirectionsPositionAndTilt() {
    assertEquals("Up" to "Down", Devices.coverWords(desk))
    assertEquals("Open" to "Close", Devices.coverWords(blinds))
    assertEquals(listOf("Closed", "40% open", "Open"), listOf(0, 40, 100).map(Devices::positionText))
    assertEquals(listOf(0, 50, 100), listOf(10.0, 40.0, 80.0).map(Devices::tiltAt))
    assertEquals(70, Devices.openAt(0.3f))
    assertEquals(100, Devices.openAt(-1f))
  }

  @Test
  fun readsCoverFanAndLockFieldsAndSendsTheirCalls() {
    val home = Sections.parse(
      Section.HOME,
      """{"connected":true,"areas":[],"entities":[
        {"id":"cover.b","kind":"cover","name":"B","state":"open","sensitive":false,"position":50,"tilt":30},
        {"id":"fan.c","kind":"fan","name":"C","state":"on","sensitive":false,"percentage":50,"speeds":4,"oscillating":true,"direction":"sideways"},
        {"id":"lock.d","kind":"lock","name":"D","state":"locked","sensitive":true,"battery":82,"doorOpen":false}]}""",
    ) as Home
    val (cover, fan, lock) = home.entities
    assertEquals(50.0, cover.position)
    assertEquals(30.0, cover.tilt)
    assertEquals(4, fan.speeds)
    assertEquals(true, fan.oscillating)
    assertNull(fan.direction)
    assertEquals(82.0, lock.battery)
    assertEquals(false, lock.doorOpen)
    // Each call carries only its own value.
    val data = { call: HomeCall -> VisorApi.homeCallJson(call).getJSONObject("data").toString() }
    assertEquals("""{"position":70}""", data(HomeCall("cover.b", "set_cover_position", position = 70.0)))
    assertEquals("""{"oscillating":false}""", data(HomeCall("fan.c", "oscillate", oscillating = false)))
    assertEquals("""{"percentage":25}""", data(HomeCall("fan.c", "set_percentage", percentage = 25)))
  }
}
