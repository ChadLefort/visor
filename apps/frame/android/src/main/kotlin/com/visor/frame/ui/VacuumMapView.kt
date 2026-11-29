package com.visor.frame.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.view.MotionEvent
import android.widget.FrameLayout
import com.visor.frame.data.MapRoom
import com.visor.frame.data.VacuumMap
import com.visor.frame.logic.Vacuums.Phase
import kotlin.math.hypot

class VacuumMapView(
  context: Context,
  private val ui: Ui,
  private val onPick: (String) -> Unit,
  /** A drawn area, in cells (x, y, x, y), or null when a drag was too small to be one. */
  private val onZone: (List<Float>?) -> Unit = {},
) : FrameLayout(context) {
  var map: VacuumMap? = null
    set(value) {
      field = value
      seams = value?.let(::seamsOf) ?: FloatArray(0)
      widths = value?.let(::widthsOf) ?: emptyMap()
      paintCells()
      requestLayout()
      invalidate()
    }

  var picked: Set<String> = emptySet()
    set(value) {
      if (field == value) return
      field = value
      paintCells()
      invalidate()
    }

  var drawing = false
    set(value) {
      if (field == value) return
      field = value
      start = null
      contentDescription = if (value) "Map: drag across it to mark an area to clean" else "Map of the rooms"
      invalidate()
    }

  var zone: List<Float>? = null
    set(value) {
      if (field == value) return
      field = value
      invalidate()
    }

  private var start: Pair<Float, Float>? = null

  var phase: Phase
    get() = robot.phase
    set(value) {
      robot.phase = value
    }

  private val robot = RobotView(context, ui, mini = true)
  private var bitmap: Bitmap? = null
  private var seams = FloatArray(0)
  private var widths = emptyMap<Char, Int>()
  private val cellsPaint = Paint().apply { isFilterBitmap = false }
  private val seam = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
  private val label = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    typeface = ui.font(500)
    textAlign = Paint.Align.CENTER
  }
  private val box = RectF()
  private val zoneFill = Paint(Paint.ANTI_ALIAS_FLAG)
  private val zoneEdge = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }

  init {
    setWillNotDraw(false)
    isClickable = true
    contentDescription = "Map of the rooms"
    addView(robot, LayoutParams(ui.px(40), ui.px(40)))
    ui.bind(this) {
      paintCells()
      invalidate()
    }
  }

  private fun pickedLetters(map: VacuumMap) = map.rooms.filter { it.area != null && it.area in picked }.map { it.letter }.toSet()

  private fun paintCells() {
    val map = map ?: return
    val t = ui.tokens
    val on = pickedLetters(map)
    val panel = t["panel-light"]
    val pickedFill = blend(panel, t["accent"], 0.22f)
    val colors = IntArray(map.cells.size) { i ->
      when (val cell = map.cells[i]) {
        '.' -> 0
        '#' -> t["border"]
        else -> if (cell in on) pickedFill else panel
      }
    }
    bitmap = Bitmap.createBitmap(colors, map.width, map.height, Bitmap.Config.ARGB_8888)
  }

  private fun blend(under: Int, over: Int, share: Float): Int {
    fun mix(shift: Int) = (((under shr shift) and 255) * (1 - share) + ((over shr shift) and 255) * share).toInt() shl shift
    return (255 shl 24) or mix(16) or mix(8) or mix(0)
  }

  private fun seamsOf(map: VacuumMap): FloatArray {
    val lines = ArrayList<Float>()
    fun room(c: Char) = c != '.' && c != '#'
    for (y in 0 until map.height) for (x in 0 until map.width) {
      val here = map.at(x, y)
      if (!room(here)) continue
      val right = map.at(x + 1, y)
      val below = map.at(x, y + 1)
      if (room(right) && right != here) lines += listOf(x + 1f, y.toFloat(), x + 1f, y + 1f)
      if (room(below) && below != here) lines += listOf(x.toFloat(), y + 1f, x + 1f, y + 1f)
    }
    return lines.toFloatArray()
  }

  private fun widthsOf(map: VacuumMap): Map<Char, Int> {
    val spans = HashMap<Char, IntArray>()
    for (i in map.cells.indices) {
      val cell = map.cells[i]
      if (cell == '.' || cell == '#') continue
      val x = i % map.width
      val span = spans.getOrPut(cell) { intArrayOf(x, x) }
      span[0] = minOf(span[0], x)
      span[1] = maxOf(span[1], x)
    }
    return spans.mapValues { (_, span) -> span[1] - span[0] + 1 }
  }

  private fun lines(name: String, room: Float): List<String> {
    if (label.measureText(name) <= room || ' ' !in name) return listOf(name)
    val split = name.indices.filter { name[it] == ' ' }.minBy { kotlin.math.abs(it - name.length / 2) }
    return listOf(name.substring(0, split), name.substring(split + 1))
  }

  private fun fit(map: VacuumMap): Float {
    val scale = minOf(width / map.width.toFloat(), height / map.height.toFloat())
    val left = (width - map.width * scale) / 2
    val top = (height - map.height * scale) / 2
    box.set(left, top, left + map.width * scale, top + map.height * scale)
    return scale
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    val map = map
    val spot = map?.robot
    robot.shown(spot != null)
    if (map == null || spot == null) return
    val scale = fit(map)
    val x = (box.left + (spot.first + 0.5f) * scale).toInt()
    val y = (box.top + (spot.second + 0.5f) * scale).toInt()
    val side = ui.px(40)
    robot.layout(x - side / 2, y - side / 2, x + side / 2, y + side / 2)
  }

  override fun onDraw(canvas: Canvas) {
    val map = map ?: return
    val image = bitmap ?: return
    val scale = fit(map)
    val t = ui.tokens
    canvas.drawBitmap(image, null, box, cellsPaint)
    seam.color = t["border"]
    // In cells, as the map is drawn: 0.6 of one, never under a pixel.
    seam.strokeWidth = maxOf(0.6f, 1f / scale)
    canvas.save()
    canvas.translate(box.left, box.top)
    canvas.scale(scale, scale)
    canvas.drawLines(seams, seam)
    canvas.restore()
    drawZone(canvas, scale)
    label.textSize = ui.textPx(14f)
    val on = pickedLetters(map)
    for (room in map.rooms) {
      label.color = t[
        when {
          room.letter in on -> "accent"
          room.area == null -> "dim"
          else -> "muted"
        },
      ]
      val (x, y) = spotOf(room, scale)
      val shown = lines(room.name, (widths[room.letter] ?: map.width) * scale)
      val step = label.fontSpacing
      val first = y - (label.descent() + label.ascent()) / 2 - step * (shown.size - 1) / 2
      shown.forEachIndexed { i, line -> canvas.drawText(line, x, first + step * i, label) }
    }
  }

  private fun drawZone(canvas: Canvas, scale: Float) {
    val (x1, y1, x2, y2) = zone ?: return
    val t = ui.tokens
    zoneFill.color = (t["accent"] and 0x00ffffff) or (56 shl 24)
    zoneEdge.color = t["accent"]
    zoneEdge.strokeWidth = ui.pxf(2f)
    val rect = RectF(
      box.left + minOf(x1, x2) * scale,
      box.top + minOf(y1, y2) * scale,
      box.left + maxOf(x1, x2) * scale,
      box.top + maxOf(y1, y2) * scale,
    )
    canvas.drawRect(rect, zoneFill)
    canvas.drawRect(rect, zoneEdge)
  }

  private fun cellAt(map: VacuumMap, x: Float, y: Float, scale: Float): Pair<Float, Float> {
    fun round(value: Float, most: Int) = Math.round(value.coerceIn(0f, most.toFloat()) * 10) / 10f
    return round((x - box.left) / scale, map.width) to round((y - box.top) / scale, map.height)
  }

  private fun drag(event: MotionEvent, map: VacuumMap, scale: Float): Boolean {
    val here = cellAt(map, event.x, event.y, scale)
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        parent?.requestDisallowInterceptTouchEvent(true)
        start = here
        zone = null
        onZone(null)
      }
      MotionEvent.ACTION_MOVE -> start?.let { zone = listOf(it.first, it.second, here.first, here.second) }
      MotionEvent.ACTION_UP -> {
        val from = start ?: return true
        start = null
        performClick()
        val big = kotlin.math.abs(here.first - from.first) >= SMALLEST_ZONE && kotlin.math.abs(here.second - from.second) >= SMALLEST_ZONE
        zone = if (big) listOf(from.first, from.second, here.first, here.second) else null
        onZone(zone)
      }
      MotionEvent.ACTION_CANCEL -> start = null
    }
    return true
  }

  private fun spotOf(room: MapRoom, scale: Float) = (box.left + (room.x + 0.5f) * scale) to (box.top + (room.y + 0.5f) * scale)

  /** Where a room's name is drawn, on screen, for a test to tap. */
  fun nameAt(name: String): Pair<Float, Float>? {
    val map = map ?: return null
    val room = map.rooms.firstOrNull { it.name == name } ?: return null
    val at = IntArray(2)
    getLocationOnScreen(at)
    val (x, y) = spotOf(room, fit(map))
    return at[0] + x to at[1] + y
  }

  /** Where a point of the map, in cells, is on screen, for a test to drag across. */
  fun screenAt(cellX: Float, cellY: Float): Pair<Float, Float>? {
    val map = map ?: return null
    val at = IntArray(2)
    getLocationOnScreen(at)
    val scale = fit(map)
    return at[0] + box.left + cellX * scale to at[1] + box.top + cellY * scale
  }

  override fun performClick() = super.performClick()

  override fun onTouchEvent(event: MotionEvent): Boolean {
    map?.let { if (drawing) return drag(event, it, fit(it)) }
    super.onTouchEvent(event)
    if (event.actionMasked != MotionEvent.ACTION_UP) return true
    performClick()
    val map = map ?: return true
    val scale = fit(map)
    val cell = map.at(((event.x - box.left) / scale).toInt(), ((event.y - box.top) / scale).toInt())
    val room = map.rooms.firstOrNull { it.letter == cell }
      ?: map.rooms.minByOrNull { val (x, y) = spotOf(it, scale); hypot(x - event.x, y - event.y) }
        ?.takeIf { val (x, y) = spotOf(it, scale); hypot(x - event.x, y - event.y) <= ui.px(48) }
    room?.area?.let(onPick)
    return true
  }

  private companion object {
    const val SMALLEST_ZONE = 4f
  }
}
