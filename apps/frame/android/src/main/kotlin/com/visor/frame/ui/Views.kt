package com.visor.frame.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import com.visor.frame.generated.FrameCalendarIcons
import com.visor.frame.generated.FrameGlyphs
import com.visor.frame.generated.FrameIcons
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.view.View
import com.visor.frame.theme.Tokens

// oxlint-disable-next-line visor/comments -- a TypeScript script writes the data
/** Reads the path data tools/generate.ts writes: absolute M, L, C, Q and Z, a space between all parts. */
fun svgPath(d: String) = Path().apply {
  val parts = d.split(' ').iterator()
  fun n() = parts.next().toFloat()
  while (parts.hasNext()) when (parts.next()) {
    "M" -> moveTo(n(), n())
    "L" -> lineTo(n(), n())
    "C" -> cubicTo(n(), n(), n(), n(), n(), n())
    "Q" -> quadTo(n(), n(), n(), n())
    "Z" -> close()
  }
}

class IconView(context: Context, name: String, size: Float, private val stroke: Float = 2f) : View(context) {
  var size: Float = Math.round(size).toFloat()
    set(value) {
      val next = Math.round(value).toFloat()
      if (field == next) return
      field = next
      requestLayout()
      invalidate()
    }

  private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    strokeCap = Paint.Cap.ROUND
    strokeJoin = Paint.Join.ROUND
  }

  var name: String = name
    set(value) {
      if (field == value) return
      field = value
      invalidate()
    }

  var color: Int = 0
    set(value) {
      if (field == value) return
      field = value
      invalidate()
    }

  var secondColor: Int? = null
    set(value) {
      if (field == value) return
      field = value
      invalidate()
    }

  private var shapes: List<Path> = emptyList()
  private var shapesName: String? = null
  private var shapesSize = 0f

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) =
    setMeasuredDimension(resolveSize(size.toInt(), widthMeasureSpec), resolveSize(size.toInt(), heightMeasureSpec))

  override fun onDraw(canvas: Canvas) {
    val filled = name in FrameGlyphs.FILLED
    paint.color = color
    paint.style = if (filled) Paint.Style.FILL else Paint.Style.STROKE
    paint.strokeWidth = stroke * size / 24f
    canvas.save()
    canvas.translate((width - size) / 2f, (height - size) / 2f)
    val split = FrameGlyphs.PARTS[name]?.at
    if (shapesName != name || shapesSize != size) {
      shapes = paths(name, size)
      shapesName = name
      shapesSize = size
    }
    for (index in shapes.indices) {
      paint.color = if (split != null && index >= split) secondColor ?: color else color
      canvas.drawPath(shapes[index], paint)
    }
    canvas.restore()
  }

  companion object {
    private val cache = HashMap<String, List<Path>>()

    fun drawable(name: String, size: Float, color: Int): android.graphics.drawable.Drawable = object : android.graphics.drawable.Drawable() {
      private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        strokeWidth = 2f * size / 24f
        this.color = color
      }
      private val shapes = paths(name, size)

      override fun draw(canvas: Canvas) {
        canvas.save()
        canvas.translate(bounds.left.toFloat(), bounds.top.toFloat())
        for (path in shapes) canvas.drawPath(path, paint)
        canvas.restore()
      }

      override fun getIntrinsicWidth() = size.toInt()
      override fun getIntrinsicHeight() = size.toInt()
      override fun setAlpha(alpha: Int) {
        paint.alpha = alpha
      }
      override fun setColorFilter(filter: android.graphics.ColorFilter?) {
        paint.colorFilter = filter
      }
      @Deprecated("Deprecated in Java")
      override fun getOpacity() = android.graphics.PixelFormat.TRANSLUCENT
    }

    /**
     * An icon's paths at a size. They're scaled here rather than by the canvas: the hardware
     * renderer rasterizes a path before the canvas's scale, so a scaled 24 px icon would blur.
     */
    fun paths(name: String, size: Float): List<Path> = cache.getOrPut("$name@$size") {
      val scale = android.graphics.Matrix().apply { setScale(size / 24f, size / 24f) }
      (FrameGlyphs.SHAPES[name] ?: FrameIcons.SHAPES[name] ?: FrameCalendarIcons.SHAPES[name] ?: emptyList()).map { d -> svgPath(d).apply { transform(scale) } }
    }
  }
}

class MascotView(context: Context, private val size: Int) : View(context) {
  private val pixels = Paint().apply { isFilterBitmap = false }
  private var mark: Bitmap? = null
  private var accent = Tokens.DEFAULT["accent"]
  private val target = Rect(0, 0, size, size)

  fun theme(tokens: Tokens) {
    if (tokens["accent"] == accent) return
    accent = tokens["accent"]
    clear()
    invalidate()
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) = setMeasuredDimension(size, size)

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    clear()
  }

  override fun onDraw(canvas: Canvas) {
    val image = mark
      ?: Bitmap.createBitmap(MascotArt.colors(accent), MascotArt.SIZE, MascotArt.SIZE, Bitmap.Config.ARGB_8888).also { mark = it }
    canvas.drawBitmap(image, null, target, pixels)
  }

  private fun clear() {
    mark?.recycle()
    mark = null
  }
}

class BarView(context: Context, private val thickness: Float) : View(context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val rect = RectF()
  var track = 0
  var fill = 0
  var dot: Int? = null
  var dotRing = 0
  var start = 0f
  var end = 0f
  var dotAt: Float? = null

  fun set(start: Float, end: Float, dotAt: Float? = null) {
    if (start == this.start && end == this.end && dotAt == this.dotAt) return
    this.start = start
    this.end = end
    this.dotAt = dotAt
    invalidate()
  }

  override fun onDraw(canvas: Canvas) {
    val cy = height / 2f
    val r = thickness / 2
    paint.color = track
    rect.set(0f, cy - r, width.toFloat(), cy + r)
    canvas.drawRoundRect(rect, r, r, paint)
    if (end > start) {
      paint.color = fill
      rect.set(width * start, cy - r, width * end.coerceAtLeast(start), cy + r)
      canvas.drawRoundRect(rect, r, r, paint)
    }
    val at = dotAt ?: return
    val x = width * at
    paint.color = dotRing
    canvas.drawCircle(x, cy, thickness * 0.875f + thickness * 0.375f, paint)
    paint.color = dot ?: return
    canvas.drawCircle(x, cy, thickness * 0.875f, paint)
  }
}
