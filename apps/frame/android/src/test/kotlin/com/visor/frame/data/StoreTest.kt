package com.visor.frame.data

import org.junit.Assert.assertEquals
import org.junit.Test

class StoreTest {
  @Test
  fun callsOnlyTheChangedKeysListenersAndOnlyOnARealChange() {
    val store = Store()
    var today = 0
    var home = 0
    store.subscribe(Key.TODAY) { today++ }
    val unsubscribe = store.subscribe(Key.HOME) { home++ }
    store.set(Key.NIGHT, Night("22:00", "07:00"))
    store.set(Key.NIGHT, Night("22:00", "07:00"))
    store.set(Key.HOME, Home(true, emptyList(), emptyList()))
    store.set(Key.HOME, Home(true, emptyList(), emptyList()))
    assertEquals(0, today)
    assertEquals(1, home)
    unsubscribe()
    store.set(Key.HOME, Home(false, emptyList(), emptyList()))
    assertEquals(1, home)
    assertEquals(Night("22:00", "07:00"), store.night)
  }
}
