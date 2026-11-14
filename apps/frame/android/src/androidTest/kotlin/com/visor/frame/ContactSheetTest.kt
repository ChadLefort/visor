package com.visor.frame

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import androidx.test.platform.app.InstrumentationRegistry
import com.visor.frame.data.Card
import com.visor.frame.data.Entity
import com.visor.frame.data.EntityKind
import com.visor.frame.data.Grid
import com.visor.frame.data.Section
import com.visor.frame.data.Sections
import com.visor.frame.data.Store
import com.visor.frame.logic.Entities
import com.visor.frame.logic.Formats
import com.visor.frame.logic.SensorText
import com.visor.frame.net.VisorApi
import com.visor.frame.theme.Tokens
import com.visor.frame.ui.CardDeps
import com.visor.frame.ui.CardGrid
import com.visor.frame.ui.CardView
import com.visor.frame.ui.Ui
import com.visor.frame.ui.isName
import com.visor.frame.ui.makeCard
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.Executors
import okhttp3.OkHttpClient
import org.junit.Assert.fail
import org.junit.Test

/**
 * Every card kind, with the fake Visor's data, at sizes from 3 by 2 to 16 by 9 (every threshold's
 * edge and a step either side), at the owner's three scales and with area chips taking room. Each
 * is laid out as a screen's grid lays it out and checked: every view inside its parent, text and
 * controls inside the padding of the panel they sit on, no two overlapping, nothing cut short but
 * names, and every tap target at least 48 px. One contact sheet per kind goes to
 * /sdcard/Download/visor-contact-sheets, which tools/device-test.sh pulls into build/contact-sheets.
 */
class ContactSheetTest {
  private val context = InstrumentationRegistry.getInstrumentation().targetContext
  private val widths = listOf(3, 4, 5, 6, 7, 8, 10, 12, 16)
  private val heights = listOf(2, 3, 4, 5, 6, 7, 9)

  private data class Kind(val name: String, val card: (Int, Int) -> Card, val idle: Boolean = false)

  private data class Look(val scale: Float, val chips: Boolean, val sheet: Boolean)

  private val looks = listOf(Look(1f, chips = false, sheet = true), Look(1f, chips = true, sheet = false), Look(1.2f, chips = true, sheet = false), Look(0.85f, chips = false, sheet = false))

  @Test
  fun everyCardFitsEverySize() {
    val store = Store()
    for (section in listOf(Section.TODAY, Section.HOME, Section.WEATHER, Section.HISTORY, Section.THEME, Section.SERVERS)) {
      // A section the fake Visor doesn't send stays empty, as on a frame.
      val data = runCatching { Fake.section(section.wire).toString() }.getOrNull() ?: continue
      store.set(Store.keyOf(section), Sections.parse(section, data))
    }
    val kinds = kinds(store.home?.entities ?: emptyList())
    val problems = mutableListOf<String>()
    val out = File(context.getExternalFilesDir(null), "contact-sheets").apply {
      deleteRecursively()
      mkdirs()
    }
    for (look in looks) {
      for (kind in kinds) {
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
          problems += sheet(kind, look, store, if (look.sheet) out else null)
        }
      }
    }
    // tools/device-test.sh empties the folder before a run; other tests' files go there too.
    shell("mkdir -p /sdcard/Download/visor-contact-sheets")
    shell("cp -r ${out.absolutePath}/. /sdcard/Download/visor-contact-sheets/")
    if (problems.isNotEmpty()) fail("${problems.size} problems:\n" + problems.take(60).joinToString("\n"))
  }

  @Test
  fun drawsTheOwnersIconOnEveryCard() {
    val store = Store()
    for (section in listOf(Section.TODAY, Section.HOME, Section.WEATHER, Section.HISTORY, Section.THEME, Section.SERVERS)) {
      val data = runCatching { Fake.section(section.wire).toString() }.getOrNull() ?: continue
      store.set(Store.keyOf(section), Sections.parse(section, data))
    }
    // Each kind at a size that shows its icon today: entities in a row and large (a narrow speaker
    // drops its icon to keep its controls, the owner's as its own), the rest at their defaults.
    val sizes = mapOf("entity" to listOf(7 to 2, 7 to 6), "camera" to listOf(6 to 4), "weather-hourly" to listOf(10 to 4), "weather-daily" to listOf(10 to 5))
    val missing = mutableListOf<String>()
    for (kind in kinds(store.home?.entities ?: emptyList()).filter { !it.idle && it.name !in setOf("clock", "weather-now") }) {
      for ((w, h) in sizes[kind.card(1, 1).kind] ?: listOf(5 to 6)) {
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
          val ui = Ui(context)
          ui.applyTheme(View(context), Tokens.of(store.theme))
          val deps = CardDeps(ui, store, Formats(), Actions(VisorApi(Fake.ORIGIN, OkHttpClient()), store, Executors.newSingleThreadExecutor())) {}
          val card = kind.card(w, h).copy(icon = "heart")
          val grid = CardGrid(context, ui, firstRow = 1, rows = Grid.ROWS - 1)
          val view = makeCard(deps, card, false)
          grid.add(view, card)
          settle(view, grid, 800 - ui.px(80))
          val parts = mutableListOf<Part>()
          walk(view.view, 0, 0, emptyList(), parts)
          if (parts.none { (it.view as? com.visor.frame.ui.IconView)?.name == "heart" && it.view.width > 0 }) missing += "${kind.name} ${w}x$h"
        }
      }
    }
    if (missing.isNotEmpty()) fail("The owner's icon isn't drawn on: ${missing.joinToString()}")
  }

  @Test
  fun smallCardsHeadersLineUpWithTheLights() {
    val store = Store()
    for (section in listOf(Section.TODAY, Section.HOME, Section.WEATHER, Section.HISTORY, Section.THEME, Section.SERVERS)) {
      val data = runCatching { Fake.section(section.wire).toString() }.getOrNull() ?: continue
      store.set(Store.keyOf(section), Sections.parse(section, data))
    }
    val kinds = kinds(store.home?.entities ?: emptyList()).filter { it.name.startsWith("entity-") && it.name != "entity-climate" && it.name != "entity-climate-icon" }
    val light = kinds.first { it.name == "entity-light-dimmable" }
    val off = mutableListOf<String>()
    for ((w, h) in listOf(3 to 2, 4 to 2, 4 to 3, 6 to 2)) {
      InstrumentationRegistry.getInstrumentation().runOnMainSync {
        val ui = Ui(context)
        ui.applyTheme(View(context), Tokens.of(store.theme))
        val deps = CardDeps(ui, store, Formats(), Actions(VisorApi(Fake.ORIGIN, OkHttpClient()), store, Executors.newSingleThreadExecutor())) {}
        // The header row's top and its name's baseline in the card, or null for a card without the row.
        fun header(kind: Kind): Pair<Int, Int>? {
          val card = kind.card(w, h)
          val grid = CardGrid(context, ui, firstRow = 1, rows = Grid.ROWS - 1)
          val view = makeCard(deps, card, false)
          grid.add(view, card)
          settle(view, grid, 800 - ui.px(80))
          val parts = mutableListOf<Part>()
          walk(view.view, 0, 0, emptyList(), parts)
          val row = parts.firstOrNull { it.view.getTag(com.visor.frame.R.id.card_header) == true } ?: return null
          val name = parts.first { row.view in it.ancestors && (it.view as? TextView)?.isName == true }
          // A card without a status centres its title on the box: no baseline to share with the light's.
          val words = parts.count { row.view in it.ancestors && (it.view as? TextView)?.text?.isNotEmpty() == true }
          if (words < 2) {
            val box = parts.first { it.ancestors.lastOrNull() === row.view }.rect
            val text = name.view as TextView
            val glyphs = Rect().also { text.paint.getTextBounds(text.text.toString(), 0, text.text.length, it) }
            val ink = name.rect.top + text.totalPaddingTop + text.layout.getLineBaseline(0) + glyphs.exactCenterY()
            return if (kotlin.math.abs(ink - box.exactCenterY()) <= 2) null else row.rect.top to -1
          }
          return row.rect.top to name.rect.top + (name.view as TextView).baseline
        }
        val expected = checkNotNull(header(light)) { "the light's header" }
        // The small cards with no status: their titles centre on the box.
        val alone = setOf("entity-scene")
        for (kind in kinds) {
          // Sensors with a graph (from 5 wide) have their own look.
          // Sensors share the header row at every size.
          val got = header(kind)
          // Null: a lone title, centred on its box as it should be.
          if (got == null && kind.name in alone) continue
          if (got != expected) off += "${kind.name} ${w}x$h: ${got ?: "no header row"}, the light's $expected"
        }
      }
    }
    if (off.isNotEmpty()) fail("Headers off the light's:\n" + off.joinToString("\n"))
  }

  @Test
  fun controlRowsAndHeaderBoxesLineUp() {
    val store = Store()
    for (section in listOf(Section.TODAY, Section.HOME, Section.WEATHER, Section.HISTORY, Section.THEME, Section.SERVERS)) {
      val data = runCatching { Fake.section(section.wire).toString() }.getOrNull() ?: continue
      store.set(Store.keyOf(section), Sections.parse(section, data))
    }
    val kinds = kinds(store.home?.entities ?: emptyList()).associateBy { it.name }
    val off = mutableListOf<String>()
    InstrumentationRegistry.getInstrumentation().runOnMainSync {
      val ui = Ui(context)
      ui.applyTheme(View(context), Tokens.of(store.theme))
      val deps = CardDeps(ui, store, Formats(), Actions(VisorApi(Fake.ORIGIN, OkHttpClient()), store, Executors.newSingleThreadExecutor())) {}
      /** A card's parts at a size, laid out as a tab lays it out. */
      fun parts(kind: Kind, w: Int, h: Int): List<Part> {
        val card = kind.card(w, h)
        val grid = CardGrid(context, ui, firstRow = 1, rows = Grid.ROWS - 1)
        val view = makeCard(deps, card, false)
        grid.add(view, card)
        settle(view, grid, 800 - ui.px(80))
        return mutableListOf<Part>().also { walk(view.view, 0, 0, emptyList(), it) }
      }
      fun tagged(parts: List<Part>, id: Int) = parts.firstOrNull { it.view.getTag(id) == true }?.rect
      fun box(parts: List<Part>): Rect? {
        val row = parts.firstOrNull { it.view.getTag(com.visor.frame.R.id.card_header) == true } ?: return null
        return parts.first { it.ancestors.lastOrNull() === row.view }.rect
      }
      val cover = kinds.getValue("entity-cover")
      // The cover's buttons where the light's slider is, and a vacuum's: the same row, top for top.
      for ((w, h) in listOf(3 to 2, 4 to 2, 5 to 2, 6 to 2, 4 to 3)) {
        val slider = tagged(parts(kinds.getValue("entity-light-dimmable"), w, h), com.visor.frame.R.id.card_control)?.top
        for (name in listOf("entity-cover", "entity-vacuum-buttons")) {
          val buttons = tagged(parts(kinds.getValue(name), w, h), com.visor.frame.R.id.card_control)?.top
          if (slider == null || slider != buttons) off += "$name ${w}x$h: control row at $buttons, the light's slider at $slider"
        }
      }
      // The camera's and the thermostat's header boxes as a small card's at the same size.
      for ((name, sizes) in listOf("camera" to listOf(4 to 2, 6 to 4), "entity-climate" to listOf(5 to 4, 7 to 6))) {
        for ((w, h) in sizes) {
          val expected = box(parts(cover, w, h))
          val got = box(parts(kinds.getValue(name), w, h))
          if (got == null || got != expected) off += "$name ${w}x$h: header box $got, a small card's $expected"
        }
      }
    }
    if (off.isNotEmpty()) fail("Off the light's lines:\n" + off.joinToString("\n"))
  }

  /** The kinds: every list and weather card, a camera, one card per kind of entity, and the cards over the photos. */
  private fun kinds(entities: List<Entity>): List<Kind> {
    val fixed = listOf("needs", "events", "working", "todos", "clock", "weather-now", "weather-hourly", "weather-daily").map { kind ->
      Kind(kind, { w, h -> Card(kind, kind, null, 0, 1, w, h) })
    }
    val camera = Kind("camera", { w, h -> Card("camera", "camera", "camera.front_door", 0, 1, w, h) })
    // One entity of each look: a dimmable light and a plain one, a numeric sensor and a door, and so on.
    val looks = entities.groupBy {
      when (it.kind) {
        EntityKind.LIGHT -> "light-${if (Entities.dimmable(it)) "dimmable" else "plain"}"
        EntityKind.COVER -> if (com.visor.frame.logic.Devices.coverHasView(it)) "cover-position" else "cover"
        EntityKind.SENSOR -> when {
          SensorText.number(it.state) == null -> "sensor-text"
          it.unit?.startsWith("°") == true -> "sensor-temperature"
          it.unit == "%" -> "sensor-humidity"
          else -> "sensor-number"
        }
        else -> it.kind.wire
      }
    }
    val entity = looks.toSortedMap().map { (look, list) ->
      Kind("entity-$look", { w, h -> Card(look, "entity", list.first().id, 0, 1, w, h) })
    }
    // The owner's cases: a thermostat with the icon they picked, and a vacuum showing its buttons
    // instead of its routines, at every size.
    val climate = entities.firstOrNull { it.kind == EntityKind.CLIMATE }
    val vacuum = entities.firstOrNull { it.kind == EntityKind.VACUUM }
    val owned = listOfNotNull(
      climate?.let { Kind("entity-climate-icon", { w, h -> Card("climate-icon", "entity", it.id, 0, 1, w, h, icon = "flame") }) },
      vacuum?.let { Kind("entity-vacuum-buttons", { w, h -> Card("vacuum-buttons", "entity", it.id, 0, 1, w, h, controls = true) }) },
    )
    // Beszel's: a system that's up with a disk filling, one that's down, and the busiest containers.
    val servers = listOf(
      Kind("server", { w, h -> Card("atlas", "server", null, 0, 1, w, h, system = "atlas") }),
      Kind("server-down", { w, h -> Card("corezero", "server", null, 0, 1, w, h, system = "corezero") }),
      Kind("containers", { w, h -> Card("containers", "containers", null, 0, 1, w, h) }),
    )
    val idle = listOf("clock", "weather-now", "events", "todos", "needs").map { kind ->
      Kind("idle-$kind", { w, h -> Card(kind, kind, null, 0, 0, w, h) }, idle = true)
    }
    return fixed + camera + entity + owned + servers + idle
  }

  /** Lays one kind out at every size in a look and checks it; draws the contact sheet when `out` is given. */
  private fun sheet(kind: Kind, look: Look, store: Store, out: File?): List<String> {
    val ui = Ui(context).scaled(look.scale)
    ui.applyTheme(View(context), Tokens.of(store.theme))
    val api = VisorApi(Fake.ORIGIN, OkHttpClient())
    val deps = CardDeps(ui, store, Formats(), Actions(api, store, Executors.newSingleThreadExecutor())) {}
    val rows = if (kind.idle) Grid.ROWS else Grid.ROWS - 1
    val firstRow = if (kind.idle) 0 else 1
    // The tab's grid: the screen less the header and, with chips, their row.
    val gridHeight = if (kind.idle) 800 else 800 - ui.px(80) - if (look.chips) ui.touch(48f) + ui.px(8) else 0
    val problems = mutableListOf<String>()
    val scale = 0.3f
    val cellW = (1280 - ui.pxf(16f)) / Grid.COLUMNS
    val cellH = (gridHeight - ui.pxf(16f)) / rows
    val columnWidth = widths.map { (cellW * it * scale).toInt() + 24 }
    val rowHeight = heights.map { (cellH * it * scale).toInt() + 40 }
    val bitmap = out?.let { Bitmap.createBitmap(columnWidth.sum() + 24, rowHeight.sum() + 24, Bitmap.Config.ARGB_8888) }
    val canvas = bitmap?.let(::Canvas)
    val t = ui.tokens
    canvas?.drawColor(if (kind.idle) Color.rgb(70, 82, 96) else t["bg"])
    val label = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      textSize = 14f
      color = if (kind.idle) Color.WHITE else t["muted"]
    }
    val alarm = Paint().apply {
      style = Paint.Style.STROKE
      strokeWidth = 4f
      color = Color.RED
    }
    var y = 24f
    for ((row, h) in heights.withIndex()) {
      var x = 24f
      for ((column, w) in widths.withIndex()) {
        val card = kind.card(w, h).copy(y = firstRow)
        val grid = CardGrid(context, ui, firstRow = firstRow, rows = rows)
        val view = makeCard(deps, card, kind.idle)
        grid.add(view, card)
        settle(view, grid, gridHeight)
        val found = check(view.view).map { "${kind.name} ${w}x$h at ${look.scale}${if (look.chips) " with chips" else ""}: $it" }
        problems += found
        if (canvas != null) {
          canvas.drawText("$w x $h", x, y - 6, label)
          canvas.save()
          canvas.translate(x, y)
          canvas.scale(scale, scale)
          view.view.draw(canvas)
          if (found.isNotEmpty()) canvas.drawRect(0f, 0f, view.view.width.toFloat(), view.view.height.toFloat(), alarm)
          canvas.restore()
        }
        x += columnWidth[column]
      }
      y += rowHeight[row]
    }
    if (bitmap != null && out != null) {
      FileOutputStream(File(out, "${kind.name}.png")).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
      bitmap.recycle()
    }
    return problems
  }

  /** Binds and lays out twice, as the app does when the card first shows and when its data comes in. */
  private fun settle(view: CardView, grid: CardGrid, height: Int) {
    val now = System.currentTimeMillis()
    repeat(2) {
      view.bind(now)
      grid.measure(View.MeasureSpec.makeMeasureSpec(1280, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY))
      grid.layout(0, 0, 1280, height)
    }
  }

  private class Part(val view: View, val rect: Rect, val ancestors: List<View>)

  /** What's wrong with a laid-out card: each problem said once. */
  private fun check(root: View): List<String> {
    val parts = mutableListOf<Part>()
    walk(root, 0, 0, emptyList(), parts)
    val problems = LinkedHashSet<String>()
    val touch = 47.5f * context.resources.displayMetrics.density
    fun mark(part: Part) = (part.view.isClickable && part.view.isEnabled) || ((part.view as? TextView)?.text?.isNotEmpty() == true)
    // The card's ground: its outermost panels, the views with a background and none behind them.
    // A button or a text with its own background counts only when it is most of the card, as a
    // tile is; buttons floating outside every panel then show up.
    val area = root.width.toFloat() * root.height
    val ground = parts.filter { part ->
      part.view.background != null && part.ancestors.none { it.background != null } &&
        (!mark(part) || part.rect.width().toFloat() * part.rect.height() >= area * 0.4f)
    }.map { it.rect }
    for (part in parts) {
      val view = part.view
      val parent = part.ancestors.lastOrNull()
      if (parent != null && (view.left < -1 || view.top < -1 || view.right > parent.width + 1 || view.bottom > parent.height + 1)) {
        problems += "${say(view)} spills out of ${say(parent)}"
      }
      val control = view.isClickable && view.isEnabled
      val text = view as? TextView
      if (control && (view.width < touch || view.height < touch)) problems += "${say(view)} is a ${view.width} by ${view.height} tap target"
      if (text != null && text.text.isNotEmpty()) {
        val layout = text.layout
        if (layout != null) {
          if ((0 until layout.lineCount).any { layout.getEllipsisCount(it) > 0 } && !text.isName) problems += "${say(view)} is cut short"
          val bottom = text.totalPaddingTop + layout.getLineBottom(layout.lineCount - 1)
          if (bottom > text.height - text.totalPaddingBottom + 2 && !text.isName) problems += "${say(view)} is cut off at the bottom"
        }
      }
      if (control || (text != null && text.text.isNotEmpty())) {
        val drawn = drawn(part)
        if (ground.none { it.left - 1 <= drawn.left && it.top - 1 <= drawn.top && drawn.right <= it.right + 1 && drawn.bottom <= it.bottom + 1 }) {
          problems += "${say(view)} sits off the card's panels: ${drawn.toShortString()}"
        }
        val panel = part.ancestors.lastOrNull { it.background != null } ?: continue
        val box = rectOf(panel, parts, root).let { Rect(it.left + panel.paddingLeft, it.top + panel.paddingTop, it.right - panel.paddingRight, it.bottom - panel.paddingBottom) }
        if (drawn.left < box.left - 1 || drawn.top < box.top - 1 || drawn.right > box.right + 1 || drawn.bottom > box.bottom + 1) {
          problems += "${say(view)} leaves ${say(panel)}'s padding: ${drawn.toShortString()} in ${box.toShortString()}"
        }
      }
    }
    // A sensor's graph never sits under text: its left edge is right of every text.
    for (graph in parts.filter { it.view is com.visor.frame.ui.GraphView }) {
      for (text in parts.filter { (it.view as? TextView)?.text?.isNotEmpty() == true }) {
        if (drawn(text).right > graph.rect.left + 1) problems += "${say(text.view)} reaches into the graph"
      }
    }
    val marks = parts.filter(::mark)
    for (i in marks.indices) for (j in i + 1 until marks.size) {
      val a = marks[i]
      val b = marks[j]
      if (a.view in b.ancestors || b.view in a.ancestors) continue
      val first = drawn(a)
      val second = drawn(b)
      val overlap = Rect()
      if (overlap.setIntersect(first, second) && overlap.width() > 1 && overlap.height() > 1) problems += "${say(a.view)} overlaps ${say(b.view)}"
    }
    return problems.toList()
  }

  /** A view's rectangle, or a text's lines' rectangle, in the card's coordinates. */
  private fun drawn(part: Part): Rect {
    val text = part.view as? TextView ?: return part.rect
    val layout = text.layout ?: return part.rect
    if (layout.lineCount == 0) return part.rect
    val left = (0 until layout.lineCount).minOf { layout.getLineLeft(it) }.toInt()
    val right = (0 until layout.lineCount).maxOf { layout.getLineRight(it) }.toInt()
    val top = text.totalPaddingTop + layout.getLineTop(0)
    val bottom = text.totalPaddingTop + layout.getLineBottom(layout.lineCount - 1)
    // A name cut short still reports its whole width; what's drawn stops at the view's padding.
    val x = part.rect.left + text.totalPaddingLeft
    val end = part.rect.right - text.totalPaddingRight
    return Rect(x + left, part.rect.top + top, minOf(x + right, end), part.rect.top + minOf(bottom, text.height))
  }

  private fun rectOf(view: View, parts: List<Part>, root: View): Rect =
    if (view === root) Rect(0, 0, root.width, root.height) else parts.first { it.view === view }.rect

  private fun walk(view: View, x: Int, y: Int, ancestors: List<View>, into: MutableList<Part>) {
    if (view.visibility != View.VISIBLE) return
    val left = x + view.left
    val top = y + view.top
    // The root's own place on the grid doesn't count: the card's coordinates start at its corner.
    val rect = if (ancestors.isEmpty()) Rect(0, 0, view.width, view.height) else Rect(left, top, left + view.width, top + view.height)
    into += Part(view, rect, ancestors)
    if (view is ViewGroup) {
      for (i in 0 until view.childCount) walk(view.getChildAt(i), rect.left, rect.top, ancestors + view, into)
    }
  }

  private fun say(view: View): String {
    val text = (view as? TextView)?.text?.toString()?.take(30)
    val label = view.contentDescription?.toString()?.take(30)
    return "${view.javaClass.simpleName}${text?.let { " \"$it\"" } ?: ""}${label?.let { " ($it)" } ?: ""}"
  }

  private fun shell(command: String) {
    InstrumentationRegistry.getInstrumentation().uiAutomation.executeShellCommand(command).use { pipe ->
      android.os.ParcelFileDescriptor.AutoCloseInputStream(pipe).use { it.readBytes() }
    }
  }
}
