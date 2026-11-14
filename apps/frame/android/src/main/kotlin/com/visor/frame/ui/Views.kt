package com.visor.frame.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import com.visor.frame.generated.FrameGlyphs
import com.visor.frame.generated.FrameIcons
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.view.View
import com.visor.frame.theme.Tokens

/** Draws SVG path commands into an android.graphics.Path. */
class AndroidPathSink(val path: Path = Path()) : PathSink {
  override fun moveTo(x: Float, y: Float) = path.moveTo(x, y)
  override fun lineTo(x: Float, y: Float) = path.lineTo(x, y)
  override fun cubicTo(x1: Float, y1: Float, x2: Float, y2: Float, x: Float, y: Float) = path.cubicTo(x1, y1, x2, y2, x, y)
  override fun close() = path.close()
}

/**
 * A Lucide icon, stroked (or filled, for play and pause) in one color. Paths are parsed once per
 * icon for the whole app and scaled at draw time, so a list of tiles shares them.
 */
class IconView(context: Context, name: String, size: Float, private val stroke: Float = 2f) : View(context) {
  /** Its size in pixels, whole so the paths' cache keeps one copy per size a card uses. */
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

  /** A two-tone icon's second color; see [FrameGlyphs.PARTS]. */
  var secondColor: Int? = null
    set(value) {
      if (field == value) return
      field = value
      invalidate()
    }

  // The paths it drew last and their name and size: the shared cache is asked only when one changes.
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

    /** An icon as a drawable, `size` px square, stroked in `color`: for beside a text, as a tab's icon. */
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
      (FrameGlyphs.SHAPES[name] ?: FrameIcons.SHAPES[name] ?: emptyList()).map { d -> AndroidPathSink().also { SvgPath.draw(d, it) }.path.apply { transform(scale) } }
    }
  }
}

/**
 * Sentinel from the brand's pixels, a whole number of screen pixels to each mark pixel, with the
 * pupil moved by whole mark pixels and its eye in the theme's accent. The halo, the frame's one
 * glow, is drawn once into an image and only its opacity changes. With a halo the view is larger
 * than the mark by [glow] on each side, which the layout takes back with negative margins.
 */
class SentinelView(context: Context, private val size: Int, private val halo: Boolean = false) : View(context) {
  /** How far the halo reaches past the mark on each side. */
  val glow: Int = if (halo) (size * 0.45f).toInt() else 0

  private val pixels = Paint().apply { isFilterBitmap = false }
  private val haloPaint = Paint(Paint.FILTER_BITMAP_FLAG)
  private val marks = HashMap<Long, Bitmap>()
  private var haloImage: Bitmap? = null
  private var accent = Tokens.DEFAULT["accent"]
  private var glowColor = Tokens.DEFAULT["accent-glow"]
  private var glowNear = Tokens.DEFAULT["accent-glow-near"]
  private val target = Rect()

  var pupilX = 0
    private set
  var pupilY = 0
    private set
  var haloAlpha = 0.5f
    private set

  /** Moves the pupil and sets the halo, redrawing only when either changed. */
  fun pose(x: Int, y: Int, alpha: Float) {
    if (x == pupilX && y == pupilY && alpha == haloAlpha) return
    pupilX = x
    pupilY = y
    haloAlpha = alpha
    invalidate()
  }

  fun theme(tokens: Tokens) {
    if (tokens["accent"] == accent && tokens["accent-glow"] == glowColor) return
    accent = tokens["accent"]
    glowColor = tokens["accent-glow"]
    glowNear = tokens["accent-glow-near"]
    marks.values.forEach(Bitmap::recycle)
    marks.clear()
    haloImage?.recycle()
    haloImage = null
    invalidate()
  }

  /** The view's side, the mark and its halo's reach. */
  fun measuredSize() = size + glow * 2

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) = setMeasuredDimension(measuredSize(), measuredSize())

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    marks.values.forEach(Bitmap::recycle)
    marks.clear()
    haloImage?.recycle()
    haloImage = null
  }

  override fun onDraw(canvas: Canvas) {
    if (halo) drawHalo(canvas)
    val key = (pupilX.toLong() shl 32) or (pupilY.toLong() and 0xffffffffL)
    val mark = marks.getOrPut(key) {
      Bitmap.createBitmap(SentinelArt.colors(pupilX, pupilY, accent), SentinelArt.SIZE, SentinelArt.SIZE, Bitmap.Config.ARGB_8888)
    }
    target.set(glow, glow, glow + size, glow + size)
    canvas.drawBitmap(mark, null, target, pixels)
  }

  private fun drawHalo(canvas: Canvas) {
    val image = haloImage ?: renderHalo().also { haloImage = it }
    haloPaint.alpha = (haloAlpha * 255).toInt().coerceIn(0, 255)
    // The halo's ring sits around the eye: 75% of the mark, centred a little above the middle.
    val cx = width * 0.5f
    val cy = glow + size * 0.485f
    canvas.drawBitmap(image, cx - image.width / 2f, cy - image.height / 2f, haloPaint)
  }

  /** The halo as the web page's box-shadows draw it: a wide soft glow and a near one, outside a circle. */
  private fun renderHalo(): Bitmap {
    val radius = size * 0.375f
    val wide = size / 320f * 64f
    val near = size / 320f * 16f
    val side = size + glow * 2
    val image = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(image)
    val center = side / 2f
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    paint.color = glowColor
    paint.maskFilter = BlurMaskFilter(wide * 0.85f, BlurMaskFilter.Blur.OUTER)
    canvas.drawCircle(center, center, radius + size / 320f * 14f, paint)
    paint.color = glowNear
    paint.maskFilter = BlurMaskFilter(near * 0.85f, BlurMaskFilter.Blur.OUTER)
    canvas.drawCircle(center, center, radius + size / 320f * 3f, paint)
    return image
  }
}

/** A rounded bar from `start` to `end` of its width, like the weather's range and a tile's level. */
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
