package com.visor.frame.logic

import com.visor.frame.cases.Cases
import com.visor.frame.cases.entity
import com.visor.frame.cases.float
import com.visor.frame.cases.int
import com.visor.frame.data.Entity
import com.visor.frame.data.EntityKind
import com.visor.frame.data.Home
import com.visor.frame.data.HomeCall
import com.visor.frame.data.Section
import com.visor.frame.data.Sections
import com.visor.frame.net.VisorApi
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class DevicesTest {
  @Test
  fun saysHowAFanRunsAsTheSharedRulesDo() {
    for (case in Cases.of("fanStatus")) {
      assertEquals(case.string("name"), case.string("shows"), Devices.fanStatus(case.obj("device").entity(), case.boolean("on")))
    }
    val fan = Entity("fan.bedroom", EntityKind.FAN, "Bedroom fan", null, "on", false, percentage = 50.0, speeds = 4)
    assertEquals("Speed 2 of 4", Entities.stateText(fan))
  }

  @Test
  fun opensAScreenOnlyForAFanOrCoverThatDoesMoreThanItsCard() {
    for (case in Cases.of("deviceView")) {
      val device = case.obj("device").entity()
      val opens = if (device.kind == EntityKind.FAN) Devices.fanHasView(device) else Devices.coverHasView(device)
      assertEquals(case.string("name"), case.boolean("opens"), opens)
    }
  }

  @Test
  fun fitsTheSpeedsOnAFanCardOnlyWith48PxEach() {
    for (case in Cases.of("speedsFit")) {
      val width = case.float("width")
      assertEquals("width $width", case.boolean("fits"), Devices.speedsFit(case.obj("device").entity(), width, 1f))
    }
  }

  @Test
  fun wordsACoversDirectionsAndPosition() {
    for (case in Cases.of("coverWords")) {
      val shows = case.obj("shows")
      assertEquals(shows.string("up") to shows.string("down"), Devices.coverWords(case.obj("device").entity()))
    }
    for (case in Cases.of("positionText")) assertEquals(case.string("shows"), Devices.positionText(case.int("position")))
  }

  @Test
  fun opensACoverToWhereItIsDragged() {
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
    val data = { call: HomeCall -> VisorApi.homeCallJson(call).getJSONObject("data").toString() }
    assertEquals("""{"position":70}""", data(HomeCall("cover.b", "set_cover_position", position = 70.0)))
    assertEquals("""{"oscillating":false}""", data(HomeCall("fan.c", "oscillate", oscillating = false)))
    assertEquals("""{"percentage":25}""", data(HomeCall("fan.c", "set_percentage", percentage = 25)))
  }
}
