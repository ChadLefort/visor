package com.visor.frame.camera

import com.visor.frame.net.TestScheduler
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CameraTest {
  private class Host {
    val scheduler = TestScheduler()
    val placed = mutableListOf<Placement<String>?>()
    var destroyed = 0
    val lifecycle = CameraLifecycle<String>(scheduler, { placed += it }, { destroyed++ }, lingerMs = 10_000L)
  }

  @Test
  fun showsTheLastCardAndTheDoorbellOverAll() {
    val host = Host()
    host.lifecycle.show("home card", "camera.door")
    host.lifecycle.show("garage card", "camera.garage")
    assertEquals(Placement("garage card", "camera.garage"), host.placed.last())

    host.lifecycle.ring("camera.door")
    assertEquals(Placement(null, "camera.door"), host.placed.last())

    // The doorbell gives the frame back to the card still showing.
    host.lifecycle.ring(null)
    assertEquals(Placement("garage card", "camera.garage"), host.placed.last())
    host.lifecycle.hide("garage card")
    assertEquals(Placement("home card", "camera.door"), host.placed.last())
    assertTrue(host.lifecycle.streaming)
  }

  @Test
  fun keepsTheViewTenSecondsAfterTheLastCameraGoes() {
    val host = Host()
    host.lifecycle.show("card", "camera.door")
    host.lifecycle.hide("card")
    assertNull(host.placed.last())
    assertFalse(host.lifecycle.streaming)
    assertEquals(10_000L, host.scheduler.delayed.single().second)
    assertEquals(0, host.destroyed)

    // Back within the ten seconds: the same view, nothing destroyed.
    host.lifecycle.show("card", "camera.door")
    assertTrue(host.scheduler.delayed.isEmpty())
    host.scheduler.fire()
    assertEquals(0, host.destroyed)

    host.lifecycle.hide("card")
    host.scheduler.fire()
    assertEquals(1, host.destroyed)
  }

  @Test
  fun endsAtOnceWhenTheFrameLeavesTheScreen() {
    val host = Host()
    host.lifecycle.stop()
    assertEquals(0, host.destroyed)

    host.lifecycle.show("card", "camera.door")
    host.lifecycle.ring("camera.door")
    host.lifecycle.stop()
    assertNull(host.placed.last())
    assertEquals(1, host.destroyed)
    assertTrue(host.scheduler.delayed.isEmpty())
    // A card hidden later changes nothing more.
    host.lifecycle.hide("card")
    assertEquals(1, host.destroyed)
  }

  @Test
  fun ringsForAMinuteUntilATapAndYieldToVoice() {
    val gate = RingGate()
    assertNull(gate.showing(0L, voiceActive = false))

    gate.heard("camera.door", 1_000L)
    assertEquals("camera.door", gate.showing(1_000L, voiceActive = false))
    assertEquals(61_000L, gate.endsAt(1_000L))

    // A voice satellite in use comes first; the doorbell is back after it, within its minute.
    assertNull(gate.showing(20_000L, voiceActive = true))
    assertEquals("camera.door", gate.showing(30_000L, voiceActive = false))
    assertNull(gate.showing(61_000L, voiceActive = false))
    assertNull(gate.endsAt(61_000L))

    gate.heard("camera.door", 70_000L)
    gate.dismiss()
    assertNull(gate.showing(71_000L, voiceActive = false))
    assertNull(gate.endsAt(71_000L))
    // A new press shows even after the last one was tapped away.
    gate.heard("camera.door", 90_000L)
    assertEquals("camera.door", gate.showing(90_000L, voiceActive = false))
  }

  @Test
  fun readsOnlyACameraFromARing() {
    assertEquals("camera.front_gate_doorbell", RingGate.parse("""{"camera":"camera.front_gate_doorbell","at":"2026-11-12T20:00:00.000Z"}"""))
    assertNull(RingGate.parse("""{"camera":"light.porch"}"""))
    assertNull(RingGate.parse("""["camera.door"]"""))
    assertNull(RingGate.parse("not json"))
  }

  @Test
  fun opensTheCameraPageToCoverACardOrShowTheWholeDoorbell() {
    assertEquals(
      "https://192.0.2.20:8443/frame/camera/camera.front_gate_doorbell?embed=card",
      CameraPage.url("https://192.0.2.20:8443/", "camera.front_gate_doorbell", ring = false),
    )
    assertEquals(
      "https://192.0.2.20:8443/frame/camera/camera.front_gate_doorbell?embed=ring",
      CameraPage.url("https://192.0.2.20:8443", "camera.front_gate_doorbell", ring = true),
    )
    assertEquals("document.documentElement.dataset.fit='contain'", CameraPage.fitScript(ring = true))
  }
}
