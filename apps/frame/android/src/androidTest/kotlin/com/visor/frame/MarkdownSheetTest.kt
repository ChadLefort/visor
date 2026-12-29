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
import com.visor.frame.data.ReplyAlign
import com.visor.frame.data.ReplyBlock
import com.visor.frame.data.ReplyCell
import com.visor.frame.data.ReplyInline
import com.visor.frame.data.ReplyStyle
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
    if (!sameCode(expected, code)) problems += "the code isn't the encoder's"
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

  @Test
  fun theHeaviestReplyLaysOutQuickly() {
    val row = List(2) { ReplyCell(null, words("a")) }
    val reply = List(5) { ReplyBlock.Table(row, List(99) { row }) }
    var ms = 0L
    InstrumentationRegistry.getInstrumentation().runOnMainSync {
      val ui = Ui(context)
      val started = SystemClock.uptimeMillis()
      val view = ReplyView(ui, reply) { _, _ -> }
      lay(view, WIDTH)
      ms = SystemClock.uptimeMillis() - started
    }
    Log.i(MainActivity.TAG, "Reply: a thousand table cells took $ms ms to build and lay out")
    assertTrue("took $ms ms", ms < 1000)
  }

  private fun lay(view: View, width: Int) {
    view.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.AT_MOST), View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED))
    view.layout(0, 0, view.measuredWidth, view.measuredHeight)
  }

  private fun sheet(scale: Float, out: File): List<String> {
    val ui = Ui(context).scaled(scale)
    val problems = mutableListOf<String>()
    val views = SAMPLES.map { (name, blocks) ->
      val view = ReplyView(ui, blocks) { _, _ -> }
      lay(view, WIDTH)
      problems += check(view).map { "$name at $scale: $it" }
      name to view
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
    private fun words(text: String): List<ReplyInline> = listOf(ReplyInline.Text(text))

    private fun line(text: String) = ReplyBlock.Paragraph(words(text))

    private fun nested(depth: Int): ReplyBlock =
      ReplyBlock.Items(depth % 2 == 0, 1, listOf(listOf(line("level $depth")) + if (depth < 6) listOf(nested(depth + 1)) else emptyList()))

    private fun table(columns: Int, cell: String) =
      List(columns) { ReplyCell(ReplyAlign.entries[it % 3], words(cell)) }.let { ReplyBlock.Table(it, listOf(it, it)) }

    val SAMPLES: List<Pair<String, List<ReplyBlock>>> = listOf(
      "styles and a link" to listOf(
        ReplyBlock.Paragraph(
          ReplyStyle.entries.map { ReplyInline.Styled(it, words(it.name)) } +
            listOf(ReplyInline.Break, ReplyInline.Code("ha core restart"), ReplyInline.Link("mailto:me@example.com", words("the docs"))),
        ),
      ),
      "headings and a rule" to (1..6).map { ReplyBlock.Heading(it, words("Heading $it")) } + ReplyBlock.Rule,
      "lists to the limit" to listOf(nested(1)),
      "an empty item" to listOf(ReplyBlock.Items(false, 1, listOf(emptyList(), listOf(line("after it"))))),
      "quotes to the limit" to listOf((1..6).fold(line("deep") as ReplyBlock) { inside, _ -> ReplyBlock.Quote(listOf(inside)) }),
      "a long word" to listOf(line("a".repeat(1000))),
      "long code in an item" to listOf(
        ReplyBlock.Items(false, 1, listOf(listOf(ReplyBlock.Paragraph(listOf(ReplyInline.Code("~/.homeassistant/backups/automations-before-porch-lights.yaml")))))),
      ),
      "wide code" to listOf(ReplyBlock.Code("x".repeat(300) + "\n  short")),
      "a wide table" to listOf(table(12, "Brightness")),
      "a table of long words" to listOf(table(3, "Sunset moves through the year, so this follows the sun")),
    )

    /** A reply's room in a chat at 1280 px: the screen less the body's padding, the list's and the mark's. */
    const val WIDTH = 1280 - 64 - 48 - 36 - 14
    const val TALLEST = 700
    const val LABEL = 32
  }
}
