package com.visor.frame.ui

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan

/** Where SVG path commands go: android.graphics.Path on the frame, a recorder in the tests. */
interface PathSink {
  fun moveTo(x: Float, y: Float)
  fun lineTo(x: Float, y: Float)
  fun cubicTo(x1: Float, y1: Float, x2: Float, y2: Float, x: Float, y: Float)
  fun close()
}

/**
 * SVG path data, as Lucide writes its icons, to absolute moves, lines and cubics. Quadratics and
 * arcs become cubics, which every Canvas draws. Malformed data stops at the bad command.
 */
object SvgPath {
  private const val COMMANDS = "MmLlHhVvCcSsQqTtAaZz"

  fun draw(d: String, sink: PathSink) = Parser(d, sink).run()

  private class Parser(private val d: String, private val sink: PathSink) {
    private var i = 0
    private var x = 0f
    private var y = 0f
    private var startX = 0f
    private var startY = 0f
    private var lastControlX = 0f
    private var lastControlY = 0f
    private var lastCommand = ' '

    fun run() {
      var command = ' '
      while (true) {
        skip()
        if (i >= d.length) return
        val c = d[i]
        if (c in COMMANDS) {
          command = c
          i++
        } else if (command == ' ' || command in "Zz") {
          return
        }
        if (!step(command)) return
        // After a move, further pairs are lines.
        if (command == 'M') command = 'L' else if (command == 'm') command = 'l'
      }
    }

    private fun step(command: Char): Boolean {
      val relative = command.isLowerCase()
      val ox = if (relative) x else 0f
      val oy = if (relative) y else 0f
      when (command.uppercaseChar()) {
        'M' -> {
          x = ox + (number() ?: return false)
          y = oy + (number() ?: return false)
          startX = x
          startY = y
          sink.moveTo(x, y)
        }
        'L' -> line(ox + (number() ?: return false), oy + (number() ?: return false))
        'H' -> line(ox + (number() ?: return false), y)
        'V' -> line(x, oy + (number() ?: return false))
        'C' -> {
          val v = numbers(6) ?: return false
          cubic(ox + v[0], oy + v[1], ox + v[2], oy + v[3], ox + v[4], oy + v[5])
        }
        'S' -> {
          val v = numbers(4) ?: return false
          val (cx, cy) = reflected("CcSs")
          cubic(cx, cy, ox + v[0], oy + v[1], ox + v[2], oy + v[3])
        }
        'Q' -> {
          val v = numbers(4) ?: return false
          quad(ox + v[0], oy + v[1], ox + v[2], oy + v[3])
        }
        'T' -> {
          val v = numbers(2) ?: return false
          val (cx, cy) = reflected("QqTt")
          quad(cx, cy, ox + v[0], oy + v[1])
        }
        'A' -> {
          val v = numbers(3) ?: return false
          val large = flag() ?: return false
          val sweep = flag() ?: return false
          val end = numbers(2) ?: return false
          arc(v[0], v[1], v[2], large, sweep, ox + end[0], oy + end[1])
        }
        'Z' -> {
          sink.close()
          x = startX
          y = startY
        }
        else -> return false
      }
      lastCommand = command
      return true
    }

    private fun reflected(previous: String): Pair<Float, Float> =
      if (lastCommand in previous) (2 * x - lastControlX) to (2 * y - lastControlY) else x to y

    private fun line(nx: Float, ny: Float) {
      x = nx
      y = ny
      sink.lineTo(x, y)
    }

    private fun cubic(x1: Float, y1: Float, x2: Float, y2: Float, nx: Float, ny: Float) {
      sink.cubicTo(x1, y1, x2, y2, nx, ny)
      lastControlX = x2
      lastControlY = y2
      x = nx
      y = ny
    }

    private fun quad(qx: Float, qy: Float, nx: Float, ny: Float) {
      sink.cubicTo(x + 2f / 3 * (qx - x), y + 2f / 3 * (qy - y), nx + 2f / 3 * (qx - nx), ny + 2f / 3 * (qy - ny), nx, ny)
      lastControlX = qx
      lastControlY = qy
      x = nx
      y = ny
    }

    /** An elliptical arc as cubics, by SVG's endpoint to centre conversion (SVG 1.1, F.6.5). */
    private fun arc(rxIn: Float, ryIn: Float, rotation: Float, large: Boolean, sweep: Boolean, nx: Float, ny: Float) {
      var rx = abs(rxIn.toDouble())
      var ry = abs(ryIn.toDouble())
      if (rx == 0.0 || ry == 0.0 || (nx == x && ny == y)) {
        line(nx, ny)
        return
      }
      val phi = rotation * PI / 180
      val cosPhi = cos(phi)
      val sinPhi = sin(phi)
      val dx = (x - nx) / 2.0
      val dy = (y - ny) / 2.0
      val x1 = cosPhi * dx + sinPhi * dy
      val y1 = -sinPhi * dx + cosPhi * dy
      val scale = x1 * x1 / (rx * rx) + y1 * y1 / (ry * ry)
      if (scale > 1) {
        rx *= sqrt(scale)
        ry *= sqrt(scale)
      }
      val sign = if (large == sweep) -1 else 1
      val numerator = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1
      val root = sign * sqrt((numerator / (rx * rx * y1 * y1 + ry * ry * x1 * x1)).coerceAtLeast(0.0))
      val cx1 = root * rx * y1 / ry
      val cy1 = -root * ry * x1 / rx
      val cx = cosPhi * cx1 - sinPhi * cy1 + (x + nx) / 2.0
      val cy = sinPhi * cx1 + cosPhi * cy1 + (y + ny) / 2.0
      val start = atan2((y1 - cy1) / ry, (x1 - cx1) / rx)
      var delta = atan2((-y1 - cy1) / ry, (-x1 - cx1) / rx) - start
      if (sweep && delta < 0) delta += 2 * PI else if (!sweep && delta > 0) delta -= 2 * PI
      val segments = ceil(abs(delta) / (PI / 2)).toInt().coerceAtLeast(1)
      val step = delta / segments
      val k = 4.0 / 3 * tan(step / 4)
      var angle = start
      repeat(segments) {
        val a1 = angle
        val a2 = angle + step
        fun px(a: Double, r: Double, s: Double) = cx + rx * cos(a) * cosPhi - ry * sin(a) * sinPhi + r * cosPhi - s * sinPhi
        fun py(a: Double, r: Double, s: Double) = cy + rx * cos(a) * sinPhi + ry * sin(a) * cosPhi + r * sinPhi + s * cosPhi
        // The tangent at each end, scaled by k.
        val t1x = -rx * sin(a1) * k
        val t1y = ry * cos(a1) * k
        val t2x = rx * sin(a2) * k
        val t2y = -ry * cos(a2) * k
        sink.cubicTo(
          px(a1, t1x, t1y).toFloat(), py(a1, t1x, t1y).toFloat(),
          px(a2, t2x, t2y).toFloat(), py(a2, t2x, t2y).toFloat(),
          px(a2, 0.0, 0.0).toFloat(), py(a2, 0.0, 0.0).toFloat(),
        )
        angle = a2
      }
      x = nx
      y = ny
      lastControlX = x
      lastControlY = y
    }

    private fun skip() {
      while (i < d.length && (d[i].isWhitespace() || d[i] == ',')) i++
    }

    private fun numbers(count: Int): FloatArray? {
      val out = FloatArray(count)
      for (n in 0 until count) out[n] = number() ?: return null
      return out
    }

    /** An arc flag, which SVG lets touch the next number: `0 1 1` or `011`. */
    private fun flag(): Boolean? {
      skip()
      if (i >= d.length) return null
      return when (d[i++]) {
        '0' -> false
        '1' -> true
        else -> null
      }
    }

    private fun number(): Float? {
      skip()
      val start = i
      if (i < d.length && (d[i] == '-' || d[i] == '+')) i++
      var dot = false
      var digits = false
      while (i < d.length) {
        val c = d[i]
        if (c.isDigit()) digits = true else if (c == '.' && !dot) dot = true else break
        i++
      }
      if (digits && i < d.length && (d[i] == 'e' || d[i] == 'E')) {
        i++
        if (i < d.length && (d[i] == '-' || d[i] == '+')) i++
        while (i < d.length && d[i].isDigit()) i++
      }
      return if (digits) d.substring(start, i).toFloatOrNull() else null
    }
  }
}
