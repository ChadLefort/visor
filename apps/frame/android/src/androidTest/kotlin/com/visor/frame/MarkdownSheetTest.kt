package com.visor.frame

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.os.SystemClock
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.widget.HorizontalScrollView
import android.widget.TextView
import androidx.test.platform.app.InstrumentationRegistry
import com.visor.frame.generated.FrameMarkdownCases
import com.visor.frame.logic.Markdown
import com.visor.frame.logic.Qr
import com.visor.frame.ui.LinkCard
import com.visor.frame.ui.QrView
import com.visor.frame.ui.ReplyView
import com.visor.frame.ui.Ui
import java.io.File
import java.io.FileOutputStream
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * Every shared markdown case drawn as a reply at the owner's three scales, as a chat lays it out,
 * and checked: nothing outside the reply but what scrolls sideways in its box, no text cut off,
 * nothing to tap but links. One contact sheet per scale goes to /sdcard/Download/visor-contact-sheets,
 * as `markdown-<scale>.png`. Then the link card at each scale, and the heaviest reply Visor can send,
 * timed from its words to laid out.
 */
class MarkdownSheetTest {
  private val context = InstrumentationRegistry.getInstrumentation().targetContext

  @Test
  fun everyCaseFitsItsReplyAtEveryScale() {
    val out = File(context.getExternalFilesDir(null), "markdown-sheets").apply {
      deleteRecursively()
      mkdirs()
    }
    val problems = mutableListOf<String>()
    for (scale in listOf(0.85f, 1f, 1.2f)) {
      InstrumentationRegistry.getInstrumentation().runOnMainSync { problems += sheet(scale, out) }
    }
    shell("mkdir -p /sdcard/Download/visor-contact-sheets")
    shell("cp -r ${out.absolutePath}/. /sdcard/Download/visor-contact-sheets/")
    if (problems.isNotEmpty()) fail("${problems.size} problems:\n" + problems.take(60).joinToString("\n"))
  }

  /**
   * The link card at each scale, for a short address, a reply's link, a long one and one too long
   * for any code: in the middle of the 1280 by 800 screen and all on it, its code in whole pixels
   * per module with its quiet zone, as large as the scale asks, and the same modules as the
   * encoder makes. One sheet per scale goes beside the others, as `link-card-<scale>.png`.
   */
  @Test
  fun theLinkCardFitsTheScreenAtEveryScale() {
    val out = File(context.getExternalFilesDir(null), "link-sheets").apply {
      deleteRecursively()
      mkdirs()
    }
    val links = listOf(
      "https://example.com" to "Example",
      "https://www.home-assistant.io/docs/automation/" to "the automation docs",
      "https://example.com/search?q=" + "porch+lights+".repeat(30) to "a long search",
      "https://example.com/?" + "x".repeat(2400) to "too long for a code",
    )
    val problems = mutableListOf<String>()
    for (scale in listOf(0.85f, 1f, 1.2f)) {
      val cards = links.map { (href, words) ->
        val card = Device.onMain { LinkCard(Ui(context).scaled(scale)).also { it.show(href, words) } }
        // The code is made off the main thread; the card shows without one past version 40.
        Device.waitFor("the code for $words at $scale") {
          val image = Device.views(card.view).filterIsInstance<QrView>().first()
          image.code != null || image.visibility == View.GONE
        }
        Device.onMain {
          card.view.measure(View.MeasureSpec.makeMeasureSpec(1280, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(800, View.MeasureSpec.EXACTLY))
          card.view.layout(0, 0, 1280, 800)
          problems += checkCard(card, href).map { "$words at $scale: $it" }
        }
        card
      }
      Device.onMain { drawCards(cards.map { (it.view as ViewGroup).getChildAt(0) }, File(out, "link-card-$scale.png")) }
    }
    shell("mkdir -p /sdcard/Download/visor-contact-sheets")
    shell("cp -r ${out.absolutePath}/. /sdcard/Download/visor-contact-sheets/")
    if (problems.isNotEmpty()) fail(problems.joinToString("\n"))
  }

  private fun checkCard(card: LinkCard, href: String): List<String> {
    val problems = mutableListOf<String>()
    val panel = (card.view as ViewGroup).getChildAt(0)
    if (panel.top < 0 || panel.bottom > 800) problems += "the card runs off the screen: ${panel.top} to ${panel.bottom}"
    if (Math.abs((panel.top + panel.bottom) / 2 - 400) > 2) problems += "the card isn't in the middle: ${panel.top} to ${panel.bottom}"
    val image = Device.views(card.view).filterIsInstance<QrView>().first()
    val code = image.code
    val expected = Qr.encode(href)
    if (code == null) {
      if (expected != null) problems += "no code for an address that has one"
      return problems
    }
    if (expected == null || Qr.describe(code) != Qr.describe(expected)) problems += "the code isn't the encoder's"
    if (image.width != (code.size + 2 * Qr.QUIET_ZONE) * image.module || image.height != image.width) problems += "${image.width} px isn't whole modules"
    if (image.width < 280 && code.size <= 41) problems += "a small code only ${image.width} px wide"
    return problems
  }

  private fun drawCards(cards: List<View>, file: File) {
    val bitmap = Bitmap.createBitmap(cards.sumOf { it.width + 16 } + 16, 800, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    canvas.drawColor(Ui(context).tokens["bg"])
    var x = 16f
    for (card in cards) {
      canvas.save()
      canvas.translate(x, card.top.toFloat())
      card.draw(canvas)
      canvas.restore()
      x += card.width + 16
    }
    FileOutputStream(file).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    bitmap.recycle()
  }

  /**
   * Visor clips each reply to 2,000 characters: the most views one can make is a reply of tables,
   * whose cells are views. Parsing, building and laying it out stays well under a second.
   */
  @Test
  fun theHeaviestReplyLaysOutQuickly() {
    val reply = "| a | b |\n|---|---|\n".repeat(100).take(2000)
    var ms = 0L
    InstrumentationRegistry.getInstrumentation().runOnMainSync {
      val ui = Ui(context)
      val started = SystemClock.uptimeMillis()
      val view = ReplyView(ui, Markdown.parse(reply)) { _, _ -> }
      lay(view, WIDTH)
      ms = SystemClock.uptimeMillis() - started
    }
    Log.i(MainActivity.TAG, "Markdown: a 2000-character reply of tables took $ms ms to parse, build and lay out")
    assertTrue("took $ms ms", ms < 1000)
  }

  private fun lay(view: View, width: Int) {
    view.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.AT_MOST), View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED))
    view.layout(0, 0, view.measuredWidth, view.measuredHeight)
  }

  /** Every case at one scale, checked, onto a sheet at half size, each case at most [TALLEST] high. */
  private fun sheet(scale: Float, out: File): List<String> {
    val ui = Ui(context).scaled(scale)
    val problems = mutableListOf<String>()
    val views = FrameMarkdownCases.CASES.map { case ->
      val view = ReplyView(ui, Markdown.parse(case.source)) { _, _ -> }
      lay(view, WIDTH)
      problems += check(view).map { "${case.name} at $scale: $it" }
      case.name to view
    }
    val half = 0.5f
    val height = views.sumOf { (_, view) -> minOf(view.height, TALLEST) + LABEL } + LABEL
    val bitmap = Bitmap.createBitmap((WIDTH * half).toInt() + 16, (height * half).toInt() + 16, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    canvas.drawColor(ui.tokens["bg"])
    val label = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      textSize = 22f
      color = ui.tokens["muted"]
    }
    var y = 8f
    canvas.scale(half, half)
    for ((name, view) in views) {
      canvas.drawText(name, 16f, y + LABEL - 8, label)
      y += LABEL
      canvas.save()
      canvas.translate(16f, y)
      canvas.clipRect(0, 0, view.width, minOf(view.height, TALLEST))
      view.draw(canvas)
      canvas.restore()
      y += minOf(view.height, TALLEST)
    }
    FileOutputStream(File(out, "markdown-$scale.png")).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    bitmap.recycle()
    return problems
  }

  /** What's wrong with a laid-out reply: anything past its edge outside a sideways scroll, text cut off, a tap target. */
  private fun check(reply: View): List<String> {
    val problems = mutableListOf<String>()
    fun walk(view: View, left: Int, scrolls: Boolean) {
      val right = left + view.width
      if (!scrolls && right > reply.width + 1) problems += "${say(view)} reaches ${right - reply.width} px past the reply"
      if (view.isClickable) problems += "${say(view)} takes taps"
      val text = view as? TextView
      val layout = text?.layout
      if (text != null && layout != null && layout.lineCount > 0) {
        val bottom = text.totalPaddingTop + layout.getLineBottom(layout.lineCount - 1)
        if (bottom > text.height + 1) problems += "${say(view)} is cut off at the bottom"
      }
      if (view is ViewGroup) for (i in 0 until view.childCount) walk(view.getChildAt(i), left + view.getChildAt(i).left, scrolls || view is HorizontalScrollView)
    }
    walk(reply, 0, false)
    return problems.distinct()
  }

  private fun say(view: View) = "${view.javaClass.simpleName}${(view as? TextView)?.text?.toString()?.take(30)?.let { " \"$it\"" } ?: ""}"

  private fun shell(command: String) {
    InstrumentationRegistry.getInstrumentation().uiAutomation.executeShellCommand(command).use { pipe ->
      android.os.ParcelFileDescriptor.AutoCloseInputStream(pipe).use { it.readBytes() }
    }
  }

  private companion object {
    /** A reply's room in a chat at 1280 px: the screen less the body's padding, the list's and the mark's. */
    const val WIDTH = 1280 - 64 - 48 - 36 - 14
    const val TALLEST = 700
    const val LABEL = 32
  }
}
