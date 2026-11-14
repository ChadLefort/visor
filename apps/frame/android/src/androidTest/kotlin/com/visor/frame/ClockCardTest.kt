package com.visor.frame

import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import androidx.test.platform.app.InstrumentationRegistry
import com.visor.frame.data.Card
import com.visor.frame.data.Grid
import com.visor.frame.data.Section
import com.visor.frame.data.Sections
import com.visor.frame.data.Store
import com.visor.frame.logic.Formats
import com.visor.frame.net.VisorApi
import com.visor.frame.theme.Tokens
import com.visor.frame.ui.CardDeps
import com.visor.frame.ui.CardGrid
import com.visor.frame.ui.Ui
import com.visor.frame.ui.makeCard
import com.visor.frame.ui.widthOf
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.Executors
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The idle clock over the photos, in the owner's place for it, as the minutes tick past an hour. */
class ClockCardTest {
  private val context = InstrumentationRegistry.getInstrumentation().targetContext

  @Test
  fun aNewTimeLaysTheClockOutAgain() {
    val store = Store()
    for (section in listOf(Section.TODAY, Section.THEME)) {
      val data = runCatching { Fake.section(section.wire).toString() }.getOrNull() ?: continue
      store.set(Store.keyOf(section), Sections.parse(section, data))
    }
    val zone = TimeZone.getTimeZone("America/Chicago")
    fun at(hour: Int, minute: Int) = Calendar.getInstance(zone).apply {
      clear()
      set(2026, Calendar.NOVEMBER, 12, hour, minute)
    }.timeInMillis
    InstrumentationRegistry.getInstrumentation().runOnMainSync {
      val ui = Ui(context)
      ui.applyTheme(View(context), Tokens.of(store.theme))
      val formats = Formats().apply { update(zone, Locale.US, false) }
      val deps = CardDeps(ui, store, formats, Actions(VisorApi(Fake.ORIGIN, OkHttpClient()), store, Executors.newSingleThreadExecutor())) {}
      // The owner's idle layout: the clock 5 wide and 3 tall in the lower left.
      val card = Card("clock", "clock", null, 0, 7, 5, 3)
      val grid = CardGrid(context, ui, firstRow = 0, rows = Grid.ROWS)
      val clock = makeCard(deps, card, idle = true)
      grid.add(clock, card)
      val time = find(clock.view) { it.contentDescription == "Time" } as TextView
      fun layOut() {
        grid.measure(View.MeasureSpec.makeMeasureSpec(1280, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(800, View.MeasureSpec.EXACTLY))
        grid.layout(0, 0, 1280, 800)
      }
      clock.bind(at(21, 59))
      layOut()
      clock.bind(at(21, 59))
      layOut()
      // Each minute the frame binds the card; only a requested layout measures it again. Without
      // one, the clock's box kept the width "9:59" had and the frame showed "10:…".
      clock.bind(at(22, 0))
      assertTrue("10:00 didn't ask for a new layout", grid.isLayoutRequested)
      layOut()
      assertEquals("10:00", time.text.toString())
      assertEquals("10:00 cut short", 0, time.layout.getEllipsisCount(0))
      assertTrue("10:00 wider than its view", time.widthOf(time.text) <= time.width)
    }
  }

  private fun find(view: View, test: (View) -> Boolean): View? {
    if (test(view)) return view
    if (view !is ViewGroup) return null
    for (i in 0 until view.childCount) find(view.getChildAt(i), test)?.let { return it }
    return null
  }
}
