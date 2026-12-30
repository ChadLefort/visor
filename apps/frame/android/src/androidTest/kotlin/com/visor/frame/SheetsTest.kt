package com.visor.frame

import android.widget.TextView
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.visor.frame.Device.described
import com.visor.frame.Device.tapDescribed
import com.visor.frame.Device.tapText
import com.visor.frame.Device.text
import com.visor.frame.Device.waitFor
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class SheetsTest {
  private val ids = listOf("switch.coffee", "binary_sensor.mudroom_door", "scene.movie_night", "alarm.home", "cover.garage", "person.resident")

  @Before
  fun pair() {
    Device.pair()
    Fake.homeCards(ids)
    tapDescribed("Show today")
    waitFor("the smaller kinds' cards") { text("Coffee Maker") != null && text("Home Alarm") != null }
  }

  private fun capture(name: String) = Device.capture("visor-sheets", name)

  private fun tapLast(match: (android.view.View) -> Boolean) = Device.tap { Device.views(Device.rootView()).lastOrNull { it.isShown && match(it) } }

  private fun close() {
    tapDescribed("Close")
    waitFor("the sheet to close") { described("Close, outside the card")?.isShown != true }
  }

  @Test
  fun aSwitchShowsItsPowerAndTogglesThere() {
    tapDescribed("Coffee Maker settings")
    waitFor("the switch's sheet") { text { it.startsWith("Kitchen, on for ") } != null && text("1.2 kW") != null }
    assertEquals(emptyList<String>(), Device.smallTargets())
    capture("switch")
    tapLast { it.contentDescription?.toString() == "Coffee Maker power" }
    Device.waitOff("the switch's call") { Fake.homeCalls("switch.coffee") == listOf("turn_off") }
    waitFor("the switch off") { text("Off") != null }
    close()
  }

  @Test
  fun aDoorAPersonAndASceneShowTheirState() {
    tapDescribed("Back Door settings")
    waitFor("the door's sheet") { text { it.startsWith("Outside, open for ") } != null }
    capture("door")
    close()
    tapDescribed("Chell settings")
    waitFor("the person's sheet") { text("76% battery") != null && text { it.startsWith("Home since ") } != null }
    capture("person")
    close()
    tapDescribed("Movie Night settings")
    waitFor("the scene's sheet") { text("Living room, scene, 4 devices") != null && text("Living room lights") != null }
    capture("scene")
    tapLast { (it as? TextView)?.text?.toString() == "Run" }
    Device.waitOff("the scene's call") { Fake.homeCalls("scene.movie_night") == listOf("turn_on") }
  }

  @Test
  fun anAlarmArmsAtOnceAndDisarmsWithItsCodeAfterAsking() {
    tapDescribed("Arm away Home Alarm")
    waitFor("the alarm armed") { text("Armed away") != null }
    tapDescribed("Disarm Home Alarm")
    waitFor("the keypad") { text("None yet") != null }
    for (digit in listOf("1", "2", "3", "5")) tapText(digit)
    tapDescribed("Erase a digit")
    tapText("4")
    waitFor("the code as dots") { text("••••") != null }
    assertEquals(emptyList<String>(), Device.smallTargets())
    capture("alarm")
    tapDescribed("Disarm")
    waitFor("the question") { text("Disarm Home Alarm?") != null }
    capture("alarm-asks")
    tapLast { (it as? TextView)?.text?.toString() == "Disarm" }
    Device.waitOff("the alarm's calls") {
      Fake.homeCalls("alarm.home") == listOf("alarm_arm_away", "alarm_disarm{\"code\":\"1234\"}", "alarm_disarm{\"code\":\"1234\"} confirmed")
    }
    waitFor("the alarm disarmed") { described("Arm home") != null }
  }

  @Test
  fun aGarageDoorOffersTheMoveItsStateCallsFor() {
    tapDescribed("Garage door settings")
    waitFor("the garage's sheet") { described("Open") != null && described("Close") != null }
    capture("garage")
    tapDescribed("Open")
    waitFor("the question") { text("Open Garage door?") != null }
  }
}
