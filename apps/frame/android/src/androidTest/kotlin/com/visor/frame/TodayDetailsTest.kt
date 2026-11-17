package com.visor.frame

import android.graphics.Rect
import android.text.Spanned
import android.view.Gravity
import android.view.View
import android.widget.HorizontalScrollView
import android.widget.TableLayout
import android.widget.TextView
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.visor.frame.Device.described
import com.visor.frame.Device.onMain
import com.visor.frame.Device.shell
import com.visor.frame.Device.tapDescribed
import com.visor.frame.Device.tapText
import com.visor.frame.Device.text
import com.visor.frame.Device.waitFor
import com.visor.frame.logic.Qr
import com.visor.frame.theme.Tokens
import com.visor.frame.ui.CodeSpan
import com.visor.frame.ui.FaceSpan
import com.visor.frame.ui.IconView
import com.visor.frame.ui.LeadSpan
import com.visor.frame.ui.LinkSpan
import com.visor.frame.ui.MarkdownText
import com.visor.frame.ui.PhotosView
import com.visor.frame.ui.QrView
import com.visor.frame.ui.ReplyView
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Today's rows and the weather cards open their detail screens: an event, a to-do marked done there,
 * a chat read-only with a satellite to answer it by, and the full weather. Each screen is captured to
 * /sdcard/Download/visor-today-details for a look at the real layout.
 */
@RunWith(AndroidJUnit4::class)
class TodayDetailsTest {
  @Before
  fun pair() {
    Fake.reset()
    Device.setup(Fake.setup())
    waitFor("the photos and the clock") {
      described("Time")?.isShown == true && Device.views(Device.rootView()).filterIsInstance<PhotosView>().any { it.alive >= 1 }
    }
    tapDescribed("Show today")
    waitFor("Today's cards") { text("Standup") != null }
  }

  private fun capture(name: String) {
    Device.settle()
    shell("mkdir -p $SHOTS")
    shell("screencap -p $SHOTS/$name.png")
  }

  /** Every clickable view on screen is at least 48 px each way, as the frame's touch targets are. */
  private fun targetsFit() = onMain {
    Device.views(Device.rootView()).filter { it.isShown && it.isClickable && it.width > 0 }
      .filter { it.width < 48 || it.height < 48 }
      .map { "${it.javaClass.simpleName} ${it.contentDescription} ${it.width}x${it.height}" }
      .toList()
  }

  private fun paths() = Fake.calls().let { calls -> (0 until calls.length()).map { calls.getJSONObject(it).optString("path") } }

  private fun posted(path: String) = path in paths()

  @Test
  fun anEventOpensAsACardOverToday() {
    tapDescribed("Dentist")
    waitFor("the dentist's card") {
      text("Maple Dental, 12 Main St") != null && text("Family") != null && text { it.startsWith("Bring the insurance card.") } != null
    }
    // Today stays behind it.
    assertEquals(true, onMain { text("Needs you")?.isShown })
    assertEquals(emptyList<String>(), targetsFit())
    capture("event")
    tapDescribed("Close")
    waitFor("the card closed") { text("Maple Dental, 12 Main St") == null }
    // An event without a place leaves its row out, and a tap outside closes it.
    tapDescribed("Standup")
    waitFor("the standup's card") { text("Calendar") != null }
    assertEquals(null, onMain { text("Where") })
    Device.tapAt(40f, 760f)
    waitFor("the card closed") { text("Calendar") == null }
  }

  @Test
  fun aToDoOpensAsACardAndIsMarkedDoneThere() {
    tapDescribed("Call the plumber")
    waitFor("the to-do's card") {
      text("The kitchen sink drains slowly. Ask for Thursday morning.") != null && text("Overdue") != null &&
        text("TEST-1187 Fix the export") != null && text("plumbing.example.com") != null
    }
    assertEquals(emptyList<String>(), targetsFit())
    capture("todo")
    tapText("Mark done")
    Device.waitOff("its save") { posted("/todos/plumber") }
    waitFor("the to-do marked done") { text("Mark not done") != null }
    // A chat it links opens its conversation in place of the card.
    Device.tap { Device.topDescribed("Porch lights at sunset") }
    waitFor("the linked chat") { text("Read only here") != null }
    tapDescribed("Back to Today")
    // Its box still ticks it from the list.
    tapDescribed("Done: Replace furnace filter")
    Device.waitOff("the box's tick") { posted("/todos/filter") }
    capture("today")
  }

  @Test
  fun aChatOpensReadOnlyAndTalkStartsASatellite() {
    tapDescribed("Porch lights at sunset")
    waitFor("the conversation") { text("Setting it up for Monday to Friday now.") != null && text("Read only here") != null }
    assertEquals(emptyList<String>(), targetsFit())
    capture("chat")
    tapDescribed("Talk about it")
    waitFor("the satellite listening") { text("Listening on Kitchen Voice") != null && text("Listening…") != null }
    capture("chat-listening")
    tapDescribed("Stop listening")
    Device.waitOff("the stop") { paths().any { it.endsWith("/stop") } }
    waitFor("the bar again") { text("Read only here") != null }
  }

  @Test
  fun aLinkedInstancesReportShowsUnderItsNameAndBadgeInEachTheme() {
    tapDescribed("Porch lights at sunset")
    val report = { text { it.startsWith("Yes. With the porch lights at 80%") } }
    waitFor("the report") { report() != null && text("GLaDOS") != null }
    Device.settle()
    onMain {
      val words = report() ?: error("no report")
      val name = text("GLaDOS") ?: error("no name")
      val question = text("@glados can the porch camera still see the steps then?") ?: error("no question")
      fun at(view: View) = IntArray(2).also(view::getLocationOnScreen)
      // In its place after the question that asked, as the instance's own message: its name over its
      // words, and its badge, the server icon in the badge's ink, to their left.
      assertTrue("after the question", at(words)[1] > at(question)[1] + question.height)
      assertTrue("name over the words", at(name)[1] + name.height <= at(words)[1])
      val badge = (name.parent.parent as android.view.ViewGroup).getChildAt(0)
      assertTrue("badge to the left", at(badge)[0] + badge.width <= at(words)[0])
      val icon = Device.views(badge).filterIsInstance<IconView>().single()
      assertEquals("server" to 0xff1b1f24.toInt(), icon.name to icon.color)
      assertTrue("inside the screen", at(words)[0] + words.width <= 1280)
    }
    // The app's link to the chat on GLaDOS isn't there: the frame opens nothing.
    assertNull(onMain { text { it.contains("Open it on") } })
    assertEquals(emptyList<String>(), targetsFit())
    capture("chat-report-one-dark")
    for (theme in listOf("github-light", "dracula")) {
      Fake.theme(theme)
      val color = Tokens.parse(Fake.section("theme").getJSONObject("tokens").getString("text")) ?: 0
      waitFor("the name in $theme") { text("GLaDOS")?.currentTextColor == color }
      capture("chat-report-$theme")
    }
    Fake.theme("one-dark")
  }

  @Test
  fun aReplyShowsItsMarkdownAndATappedLinkItsAddress() {
    tapDescribed("Porch lights at sunset")
    waitFor("the conversation") { text("Setting it up for Monday to Friday now.") != null }
    Device.settle()
    // Visor's first reply: the owner's messages are drawn from their markdown too.
    val reply = onMain {
      Device.views(Device.rootView()).filterIsInstance<ReplyView>().first { view ->
        view.isShown && Device.views(view).filterIsInstance<MarkdownText>().any { it.text.startsWith("Yes. I can add") }
      }
    }
    val texts = onMain { Device.views(reply).filterIsInstance<MarkdownText>().filter { it.parent === reply }.toList() }
    // Its words with their styles as spans, none of markdown's characters left showing.
    val words = onMain { texts.joinToString("\n") { it.text.toString() } }
    for (mark in listOf("**", "`", "| :--", "](", "> Sunset", "1. Turn")) assertFalse("$mark in $words", words.contains(mark))
    val first = onMain { texts.first().text as Spanned }
    val faces = covered(first, FaceSpan::class.java)
    assertTrue("bold in $faces", "Home Assistant automation" in faces)
    assertTrue("italic in $faces", "on" in faces)
    // Inline code on its ground, a space that never breaks either side of it.
    assertEquals(listOf("\u00A023:00\u00A0"), covered(first, CodeSpan::class.java))
    // Two numbered items and the bullet under the second, each with its hanging indent.
    assertEquals(3, first.getSpans(0, first.length, LeadSpan::class.java).size)
    // Code blocks come as Visor sent them, and the owner's messages show their markdown too.
    assertNotNull("the reply's code block", onMain { text { it.startsWith("trigger:") } })
    assertNotNull("the owner's code block", onMain { text("weekday: [mon, tue, wed, thu, fri]") })
    // The table: real columns, a number set right, in a box that scrolls sideways.
    val table = onMain { Device.views(reply).filterIsInstance<TableLayout>().single() }
    assertTrue(onMain { table.parent is HorizontalScrollView })
    val cells = onMain { Device.views(table).filterIsInstance<TextView>().toList() }
    assertEquals(listOf("When", "Lights", "Brightness", "Sunset", "On", "80%", "11 PM", "Off", "0%"), onMain { cells.map { it.text.toString() } })
    assertEquals(Gravity.END, onMain { cells[5].gravity and Gravity.RELATIVE_HORIZONTAL_GRAVITY_MASK })
    // Every column starts where the header's does.
    assertEquals(onMain { cells.take(3).map { it.left } }, onMain { cells.drop(3).take(3).map { it.left } })
    assertEquals(emptyList<String>(), targetsFit())
    capture("chat-markdown")
    // A tapped link opens a modal in the middle of the screen with a QR code of its address, the
    // address under it, and opens nothing.
    val address = "https://www.home-assistant.io/docs/automation/"
    val (x, y) = onMain { linkPoint(texts.last(), address) }
    Device.tapAt(x, y)
    waitFor("the link's card and its code") {
      text(address) != null && text("the automation docs") != null && Device.find<QrView>()?.code != null
    }
    assertNotNull("still the frame", Device.activity)
    assertEquals(emptyList<String>(), targetsFit())
    Device.settle()
    onMain {
      val image = Device.views(Device.rootView()).filterIsInstance<QrView>().first { it.isShown }
      val code = image.code ?: error("no code")
      // Version 4, 33 modules, as the shared cases make it.
      assertEquals(4, code.version)
      assertEquals(listOf(Qr.encode(address)?.let(Qr::describe)), listOf(Qr.describe(code)))
      // Whole pixels per module, the quiet zone included, and big enough to scan across a room.
      assertEquals((code.size + 2 * Qr.QUIET_ZONE) * image.module, image.width)
      assertEquals(image.width, image.height)
      assertTrue("${image.module} px modules", image.module >= 8)
      // The address under the code, the card in the middle of the screen.
      val words = Device.views(Device.rootView()).filterIsInstance<TextView>().first { it.isShown && it.text.toString() == address }
      val at = IntArray(2).also(image::getLocationOnScreen)
      val under = IntArray(2).also(words::getLocationOnScreen)
      assertTrue("address under the code", under[1] >= at[1] + image.height)
      val card = image.parent.parent as View
      val box = IntArray(2).also(card::getLocationOnScreen)
      assertTrue("centered: ${box[1]} + ${card.height}", Math.abs(box[1] + card.height / 2 - 400) <= 2)
      assertTrue("on screen", box[1] >= 0 && box[1] + card.height <= 800)
    }
    // The screenshot to read with a real decoder.
    capture("chat-link-qr")
    tapDescribed("Close")
    waitFor("the card closed") { text(address) == null }
    assertTrue(onMain { text("Read only here")?.isShown == true })
  }

  /** The words each span of a kind covers. */
  private fun covered(spanned: Spanned, kind: Class<*>) =
    spanned.getSpans(0, spanned.length, kind).map { spanned.subSequence(spanned.getSpanStart(it), spanned.getSpanEnd(it)).toString() }

  /** The middle of a link's first line on screen, brought into view first. */
  private fun linkPoint(view: MarkdownText, href: String): Pair<Float, Float> {
    val spanned = view.text as Spanned
    val link = spanned.getSpans(0, spanned.length, LinkSpan::class.java).first { it.href == href }
    val layout = view.layout
    val start = spanned.getSpanStart(link)
    val line = layout.getLineForOffset(start)
    val end = minOf(spanned.getSpanEnd(link), layout.getLineEnd(line))
    val x = (layout.getPrimaryHorizontal(start) + layout.getPrimaryHorizontal(end)) / 2
    val y = (layout.getLineTop(line) + layout.getLineBaseline(line)) / 2f
    view.requestRectangleOnScreen(Rect(x.toInt(), y.toInt() - 20, x.toInt() + 1, y.toInt() + 20), true)
    val at = IntArray(2).also(view::getLocationOnScreen)
    return at[0] + view.totalPaddingLeft + x to at[1] + view.totalPaddingTop + y
  }

  @Test
  fun aLinkedInstancesRowsAndChatShowItsBadge() {
    // One waiting on GLaDOS in Needs you, beside what runs on Mac M3 in Working.
    val today = Fake.section("today")
    val need = org.json.JSONObject(
      """{"id":"linked:paint","kind":"question","title":"Pick a paint for the porch","detail":"GLaDOS · Green or blue?","actions":[],
        "instance":{"name":"GLaDOS","color":"#4ec9b0","ink":"#1b1f24","icon":"server"}}""",
    )
    today.put("needs", org.json.JSONArray().put(need))
    Fake.push("today", today)
    waitFor("the linked rows") { text("GLaDOS · Green or blue?") != null && text("Mac M3") != null }
    Device.settle()
    fun badges() = onMain { Device.views(Device.rootView()).filterIsInstance<IconView>().filter { it.isShown && it.name in setOf("server", "laptop") }.map { it.name to it.width }.toList() }
    // Each row's badge is its instance's icon, small beside the name.
    assertEquals(setOf("server", "laptop"), badges().map { it.first }.toSet())
    assertTrue("small beside the rows: ${badges()}", badges().all { it.second <= 16 })
    assertEquals(emptyList<String>(), targetsFit())
    capture("today-linked")
    // Its chat opens under the same badge, larger, before its title.
    tapDescribed("Sync the photo albums")
    waitFor("the linked chat") { text("On Mac M3") != null }
    Device.settle()
    assertTrue("the chat's badge: ${badges()}", badges().any { it.first == "laptop" && it.second >= 20 })
  }

  @Test
  fun aQuestionInNeedsYouAndALinkedChatOpenTheirConversations() {
    // The question first, where a small card shows it; its words open its chat, and its answers
    // stay buttons of their own.
    val today = Fake.section("today")
    val needs = today.getJSONArray("needs")
    today.put("needs", org.json.JSONArray().put(needs.getJSONObject(1)).put(needs.getJSONObject(0)))
    Fake.push("today", today)
    tapDescribed("Turn them on at sunset on weekdays only, or every day?")
    waitFor("the question's chat") { text("Setting it up for Monday to Friday now.") != null }
    tapDescribed("Back to Today")
    tapDescribed("Sync the photo albums")
    waitFor("the linked chat") { text("This chat is on Mac M3. Answer it there.") != null && text("On Mac M3") != null }
    // Voice answers only this Visor's chats.
    assertEquals(null, described("Talk about it"))
    assertEquals(emptyList<String>(), targetsFit())
    capture("chat-linked")
  }

  @Test
  fun aWeatherCardOpensTheFullWeather() {
    tapText("Weather")
    waitFor("the weather tab") { text("7 days") != null }
    capture("weather-tab")
    tapText("7 days")
    waitFor("the full weather") {
      text("Next 7 days") != null && text("Dew point") != null && text("30.1 inHg") != null && text("UV index") != null &&
        text { it.startsWith("Sunrise ") } != null && text("Feels like 44°") != null
    }
    assertEquals(emptyList<String>(), targetsFit())
    capture("weather")
    tapDescribed("Back to Weather")
    waitFor("the weather tab again") { text("Next 12 hours")?.isShown == true }
  }

  private companion object {
    const val SHOTS = "/sdcard/Download/visor-today-details"
  }
}
