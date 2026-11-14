package com.visor.frame

import android.graphics.Bitmap
import android.graphics.Rect
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.visor.frame.Device.onMain
import com.visor.frame.Device.tapDescribed
import com.visor.frame.Device.waitFor
import com.visor.frame.data.Card
import com.visor.frame.ui.IconView
import com.visor.frame.ui.LightSlider
import java.io.File
import java.io.FileOutputStream
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The owner's Home tab exactly as on their frame (`ownerLayout` in the fake Visor: area chips on,
 * the thermostat 6 by 9, Office lights, Pig's Desk, the doorbell and the office sensor), laid out
 * by the app itself and measured on screen: every header the same, every small card's control the
 * same distance under it, the cover's squares and every glyph their size. At the standard scale
 * with 2 and 3 high cards, and at compact and large. Each look's screenshot and numbers go to
 * /sdcard/Download/visor-contact-sheets, which tools/device-test.sh pulls.
 */
@RunWith(AndroidJUnit4::class)
class OwnerLayoutTest {
  private val density get() = InstrumentationRegistry.getInstrumentation().targetContext.resources.displayMetrics.density

  @Before
  fun pair() {
    Fake.reset()
    Device.setup(Fake.setup())
    waitFor("the photos") { Device.described("Time")?.isShown == true }
    tapDescribed("Show today")
    waitFor("the dashboard") { Device.described("Back to photos")?.isShown == true }
  }

  @Test
  fun standardTwoHigh() = measure("standard", 1f, 2)

  @Test
  fun standardThreeHigh() = measure("standard", 1f, 3)

  @Test
  fun compactTwoHigh() = measure("compact", 0.85f, 2)

  @Test
  fun largeTwoHigh() = measure("large", 1.2f, 2)

  @Test
  fun packsTheOfficeRoom() {
    Fake.ownerLayout("standard", 2)
    waitFor("the owner's cards") { Device.described("Pig's Desk")?.isShown == true }
    Device.tapDescribed("Office")
    Device.settle()
    val lines = mutableListOf("standard, Office picked")
    val problems = mutableListOf<String>()
    onMain {
      val width = Device.rootView()?.width ?: 1280
      // The cards on the page on screen, left to right and top to bottom.
      val cards = Device.views(Device.rootView()).filter { it.isShown && it.getTag(com.visor.frame.R.id.grid_card) is Card }
        .map { it.getTag(com.visor.frame.R.id.grid_card) as Card to it.screen() }
        .filter { (_, rect) -> rect.left >= 0 && rect.right <= width }
        .sortedWith(compareBy({ it.second.top }, { it.second.left }))
        .toList()
      for ((card, rect) in cards) lines += "${card.entity}: cell ${card.x},${card.y} ${card.w}x${card.h}, on screen ${rect.toShortString()}"
      val expected = listOf(
        "light.office_lights_template" to (0 to 1),
        "cover.pigs_desk_custom" to (5 to 1),
        "sensor.office_temp_sensor_temperature" to (10 to 1),
        "sensor.office_temp_sensor_humidity" to (0 to 3),
      )
      val got = cards.map { (card, _) -> card.entity to (card.x to card.y) }
      if (got != expected) problems += "packed $got, not $expected"
      // No gaps: each card 16 px after the one before it in its row, the first rows at the grid's corner.
      cards.zipWithNext().filter { (a, b) -> a.second.top == b.second.top }.forEach { (a, b) ->
        if (b.second.left - a.second.right != 16) problems += "${b.first.entity} ${b.second.left - a.second.right} px after ${a.first.entity}"
      }
      val first = cards.firstOrNull()?.second
      val second = cards.getOrNull(3)?.second
      if (first != null && second != null && (second.left != first.left || second.top - first.bottom != 16)) problems += "the second row isn't under the first"
      if (cards.any { (card, _) -> card.w != 5 || card.h != 2 }) problems += "packed cards changed size"
    }
    save("owner-office", lines)
    if (problems.isNotEmpty()) fail(problems.joinToString("\n") + "\n\n" + lines.joinToString("\n"))
  }

  private fun px(dp: Float, scale: Float) = Math.round(dp * density * scale)

  /** A rectangle on screen. */
  private fun View.screen(): Rect {
    val at = IntArray(2).also(::getLocationOnScreen)
    return Rect(at[0], at[1], at[0] + width, at[1] + height)
  }

  private fun views(root: View): List<View> = listOf(root) + ((root as? ViewGroup)?.let { group -> (0 until group.childCount).flatMap { views(group.getChildAt(it)) } } ?: emptyList())

  private fun measure(scale: String, factor: Float, h: Int) {
    Fake.ownerLayout(scale, h)
    waitFor("the owner's cards") { Device.described("Pig's Desk")?.isShown == true && Device.views(Device.rootView()).any { it is com.visor.frame.ui.GraphView && it.isShown } }
    Device.settle()
    val lines = mutableListOf("$scale, small cards 5 by $h")
    val problems = mutableListOf<String>()
    onMain {
      val cards = Device.views(Device.rootView()).filter { it.isShown && it.getTag(com.visor.frame.R.id.grid_card) is Card }
      val box = px(48f, factor).coerceAtLeast(px(48f, 1f))
      val glyph = px(24f, factor)
      val gap = px(12f, factor)
      var place: Pair<Int, Int>? = null
      var title: Int? = null
      for (cardView in cards) {
        val card = cardView.getTag(com.visor.frame.R.id.grid_card) as Card
        val c = cardView.screen()
        val header = views(cardView).firstOrNull { it.isShown && it.getTag(com.visor.frame.R.id.card_header) == true }
        if (header == null) {
          problems += "${card.id}: no header row"
          continue
        }
        val boxView = (header as ViewGroup).getChildAt(0)
        val b = boxView.screen()
        val icon = views(boxView).filterIsInstance<IconView>().first().screen()
        val words = views(header).filterIsInstance<TextView>().filter { it.isShown && it.text.isNotEmpty() }
        val name = words.first()
        val n = name.screen()
        // The title's capitals' top: its baseline less the font's cap height.
        val capTop = n.top + name.totalPaddingTop + name.layout.getLineBaseline(0) - capHeight(name)
        val status = words.getOrNull(1)?.screen()
        lines += "${card.id} (${c.width()} by ${c.height()}): box ${b.width()}x${b.height()} at +${b.left - c.left},+${b.top - c.top}; glyph ${icon.width()}x${icon.height()}; " +
          "title at x +${n.left - c.left}, line top ${n.top - b.top} and capitals ${capTop - b.top} from the box's top" +
          (status?.let { "; status \"${words[1].text}\" at x +${it.left - c.left}, ${it.top - n.bottom} under the title, ending ${b.bottom - it.bottom} above the box's bottom" } ?: "; no status")
        // With a status, the title's line starts at the box's top; without one, its ink is centred on the box.
        val glyphs = Rect().also { name.paint.getTextBounds(name.text.toString(), 0, name.text.length, it) }
        val inkCentre = n.top + name.totalPaddingTop + name.layout.getLineBaseline(0) + glyphs.exactCenterY()
        if (status == null) {
          lines += "${card.id}: title's ink centred ${"%.1f".format(inkCentre - b.exactCenterY())} from the box's centre"
          if (kotlin.math.abs(inkCentre - b.exactCenterY()) > 2) problems += "${card.id}: title's ink ${"%.1f".format(inkCentre - b.exactCenterY())} from the box's centre"
        } else if (kotlin.math.abs(n.top - b.top) > 2) problems += "${card.id}: title's line ${n.top - b.top} from the box's top"
        if (status != null) {
          if (status.bottom > b.bottom) problems += "${card.id}: status ends ${status.bottom - b.bottom} below the box"
          if (status.top < n.bottom - 1) problems += "${card.id}: status not under the title"
          if (kotlin.math.abs(status.left - n.left) > 1) problems += "${card.id}: status at x ${status.left - c.left}, the title at ${n.left - c.left}"
        }
        if (b.width() != box || b.height() != box) problems += "${card.id}: box ${b.width()}x${b.height()}, not $box"
        if (icon.width() != glyph || icon.height() != glyph) problems += "${card.id}: glyph ${icon.width()}x${icon.height()}, not $glyph"
        val at = (b.left - c.left) to (b.top - c.top)
        if (place == null) place = at else if (at != place) problems += "${card.id}: box at $at, others at $place"
        if (title == null) title = n.left - c.left else if (n.left - c.left != title) problems += "${card.id}: title at x +${n.left - c.left}, others at +$title"
        val headerBottom = b.bottom
        if (card.id == "desk") {
          val faces = views(cardView)
            .filter { view -> view.isShown && view.isClickable && listOf("Open", "Stop", "Close").any { view.contentDescription?.startsWith(it) == true } }
            .map { (it as ViewGroup).getChildAt(0) }
          if (faces.isEmpty()) lines += "desk: no room for its buttons at this size"
          for (face in faces) {
            val f = face.screen()
            val g = views(face).filterIsInstance<IconView>().first().screen()
            lines += "desk button: ${f.width()}x${f.height()} at +${f.left - c.left}, ${f.top - headerBottom} under the header, ${c.bottom - f.bottom} above the card's bottom; glyph ${g.width()}x${g.height()}"
            // The buttons fill their row, so they're as tall as a square and at least as wide.
            val square = box - px(8f, 1f)
            if (f.width() < square || f.height() != square) problems += "desk button ${f.width()}x${f.height()}, not $square high and at least as wide"
            if (kotlin.math.abs(f.top - headerBottom - gap) > 1) problems += "desk button ${f.top - headerBottom} under the header, not $gap"
            if (c.bottom - f.bottom < gap - 1) problems += "desk button ${c.bottom - f.bottom} above the card's bottom, under $gap"
            if (g.width() != glyph || g.height() != glyph) problems += "desk glyph ${g.width()}x${g.height()}, not $glyph"
          }
          if (faces.isNotEmpty() && kotlin.math.abs(faces.first().screen().left - b.left) > 1) problems += "desk buttons not under the box"
          if (faces.isNotEmpty() && kotlin.math.abs(c.right - faces.last().screen().right - (b.left - c.left)) > 1) problems += "desk buttons don't reach the card's padding"
          faces.zipWithNext().forEach { (a, z) ->
            val apart = z.screen().left - a.screen().right
            lines += "desk buttons $apart apart"
            if (kotlin.math.abs(apart - maxOf(px(10f, factor), px(8f, 1f))) > 1) problems += "desk buttons $apart apart, not ${px(10f, factor)}"
          }
        }
        if (card.id == "thermostat") dial(cardView, headerBottom, factor, lines, problems)
        if (card.id == "desk") {
          val stop = views(cardView).filterIsInstance<IconView>().firstOrNull { it.isShown && it.name == "stop" }
          if (stop != null) {
            val ink = ink(stop)
            lines += "desk stop glyph: drawn ${ink.width()}x${ink.height()} in its ${stop.width}x${stop.height} box"
            if (factor == 1f && (ink.width() !in 18..20 || ink.height() !in 18..20)) problems += "desk stop glyph drawn ${ink.width()}x${ink.height()}, not about 19"
          }
        }
        if (card.id == "lights") {
          val slider = views(cardView).filterIsInstance<LightSlider>().firstOrNull { it.isShown }
          if (slider == null) lines += "lights: no room for the slider at this size" else {
            val track = slider.screen().top + slider.trackTop.toInt()
            lines += "lights track: ${track - headerBottom} under the header"
            if (kotlin.math.abs(track - headerBottom - gap) > 1) problems += "lights track ${track - headerBottom} under the header, not $gap"
          }
        }
      }
    }
    // The thermostat (cool, idle) tinted by its mode, as the temperature sensor's box is.
    if (scale == "standard" && h == 2) {
      fun channels(color: Int) = listOf(android.graphics.Color.red(color), android.graphics.Color.green(color), android.graphics.Color.blue(color))
      fun fills(): Pair<List<Int>, List<Int>> {
        val shot = InstrumentationRegistry.getInstrumentation().uiAutomation.takeScreenshot()
        val fills = onMain {
          listOf("thermostat", "temperature").associateWith { id ->
            val card = Device.views(Device.rootView()).first { it.isShown && (it.getTag(com.visor.frame.R.id.grid_card) as? Card)?.id == id }
            val box = (views(card).first { it.getTag(com.visor.frame.R.id.card_header) == true } as ViewGroup).getChildAt(0).screen()
            // Inside the fill, clear of the corners and the glyph.
            shot.getPixel(box.centerX(), box.top + 6)
          }
        }
        return channels(fills.getValue("thermostat")) to channels(fills.getValue("temperature"))
      }
      fun agree(fills: Pair<List<Int>, List<Int>>) = fills.first.zip(fills.second).all { (a, b) -> kotlin.math.abs(a - b) <= 3 }
      // The screen's pixels can trail its views a little, so it's read again until they agree or the wait runs out.
      var last = fills()
      runCatching { Device.waitOff("the thermostat's box to match the temperature's") { fills().also { last = it }.let(::agree) } }
      val (thermostat, temperature) = last
      lines += "box fills: thermostat $thermostat, temperature $temperature"
      if (!agree(last)) fail("The thermostat's box $thermostat isn't the temperature's blue $temperature")
    }
    save("owner-$scale-$h", lines)
    if (problems.isNotEmpty()) fail(problems.joinToString("\n") + "\n\n" + lines.joinToString("\n"))
  }

  /** A text's capitals' height in its font and size. */
  private fun capHeight(text: TextView): Int = Rect().also { text.paint.getTextBounds("H", 0, 1, it) }.height()

  /** What a glyph draws: its paths' bounds and the stroke's reach, rounded out. */
  private fun ink(icon: IconView): Rect {
    val bounds = android.graphics.RectF()
    val all = android.graphics.RectF()
    IconView.paths(icon.name, icon.size).forEachIndexed { index, path ->
      path.computeBounds(bounds, true)
      if (index == 0) all.set(bounds) else all.union(bounds)
    }
    val half = 2f * icon.size / 24f / 2
    all.inset(-half, -half)
    return Rect(Math.round(all.left), Math.round(all.top), Math.round(all.right), Math.round(all.bottom))
  }

  /**
   * The thermostat's dial against the web's on the owner's frame, each measured from the header's
   * bottom: the arc's top 62 px under it, the number's glyphs 206 to 289, the steps' centres 391.5,
   * the footer's words 541 to 551. Within 3 px, as the two draw text with their own font engines.
   */
  private fun dial(card: View, headerBottom: Int, factor: Float, lines: MutableList<String>, problems: MutableList<String>) {
    val dial = views(card).filterIsInstance<com.visor.frame.ui.DialView>().first { it.isShown }
    val d = dial.screen()
    // The ring's topmost drawn edge: the arc's stroke, or the knob's ring where the knob sits near
    // the top (the fake thermostat's 71 of 50 to 90 puts it there), 8 + 1.5 of the box's 200.
    val angle = Math.toRadians((com.visor.frame.logic.Dial.START + com.visor.frame.logic.Dial.fraction(71.0, 50.0 to 90.0) * com.visor.frame.logic.Dial.SWEEP).toDouble())
    val knobTop = dial.width * (0.5f + 0.4f * Math.sin(angle).toFloat() - 0.0475f)
    val arcTop = d.top + Math.round(minOf(dial.width * (0.5f - 0.4f - 0.03f), knobTop))
    val texts = views(card).filterIsInstance<TextView>().filter { it.isShown }
    val target = texts.first { it.text.toString().matches(Regex("^\\d+(\\.\\d)?$")) }
    val glyphs = Rect().also { target.paint.getTextBounds(target.text.toString(), 0, target.text.length, it) }
    val baseline = target.screen().top + target.totalPaddingTop + target.layout.getLineBaseline(0)
    val numberTop = baseline + glyphs.top
    val numberBottom = baseline + glyphs.bottom
    val steps = views(card).filter { it.isShown && it.contentDescription?.toString() in setOf("Lower target", "Raise target") }.map { it.screen() }
    val stepsCentre = steps.map { it.exactCenterY() }.average()
    val footer = texts.first { it.text.toString().startsWith("Fan ") }
    val footerGlyphs = Rect().also { footer.paint.getTextBounds(footer.text.toString(), 0, footer.text.length, it) }
    val footerBaseline = footer.screen().top + footer.totalPaddingTop + footer.layout.getLineBaseline(0)
    lines += "thermostat dial: ${dial.width} across; arc top +${arcTop - headerBottom} (web +62); number +${numberTop - headerBottom} to +${numberBottom - headerBottom} (web +206 to +289); " +
      "steps centred +${"%.1f".format(stepsCentre - headerBottom)} (web +391.5), ${steps.map { "${it.left},${it.top} ${it.width()}x${it.height()}" }}; " +
      "footer words +${footerBaseline + footerGlyphs.top - headerBottom} to +${footerBaseline + footerGlyphs.bottom - headerBottom} (web +541 to +551)"
    if (factor != 1f) return
    fun near(what: String, got: Double, web: Double) {
      if (kotlin.math.abs(got - web) > 3) problems += "thermostat $what at +${"%.1f".format(got)} under the header, the web's at +$web"
    }
    near("arc top", (arcTop - headerBottom).toDouble(), 62.0)
    near("number top", (numberTop - headerBottom).toDouble(), 206.0)
    near("number bottom", (numberBottom - headerBottom).toDouble(), 289.0)
    near("steps' centre", stepsCentre - headerBottom, 391.5)
  }

  /** The screen and the numbers, beside the contact sheets. */
  private fun save(name: String, lines: List<String>) {
    val instrumentation = InstrumentationRegistry.getInstrumentation()
    val folder = File(instrumentation.targetContext.getExternalFilesDir(null), "owner").apply { mkdirs() }
    instrumentation.uiAutomation.takeScreenshot()?.let { shot ->
      FileOutputStream(File(folder, "$name.png")).use { shot.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
    File(folder, "$name.txt").writeText(lines.joinToString("\n") + "\n")
    Device.shell("mkdir -p /sdcard/Download/visor-contact-sheets")
    Device.shell("cp ${folder.absolutePath}/$name.png ${folder.absolutePath}/$name.txt /sdcard/Download/visor-contact-sheets/")
  }
}
