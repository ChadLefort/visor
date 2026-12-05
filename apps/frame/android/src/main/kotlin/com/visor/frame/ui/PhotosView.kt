package com.visor.frame.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapRegionDecoder
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.View
import android.view.animation.AccelerateDecelerateInterpolator
import android.widget.FrameLayout
import com.visor.frame.MainActivity
import com.visor.frame.data.Focus
import com.visor.frame.generated.FrameWire
import com.visor.frame.logic.IdleFade
import com.visor.frame.logic.KeptSlide
import com.visor.frame.logic.PhotoFit
import com.visor.frame.logic.PhotoBlur
import com.visor.frame.logic.PhotoOrder
import com.visor.frame.logic.Placement
import com.visor.frame.net.VisorApi
import java.io.IOException
import java.util.concurrent.ExecutorService
import kotlin.math.max

data class PanelPlace(val rect: RectF, val radius: Float)

private class PhotoLayer(context: Context) : View(context) {
  var bitmap: Bitmap? = null

  var blur: Bitmap? = null
  var panels: List<PanelPlace> = emptyList()
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
  private var shaded: Bitmap? = null

  init {
    visibility = INVISIBLE
  }

  // Alpha applies to the one bitmap directly when nothing inside it overlaps.
  override fun hasOverlappingRendering() = blur != null && panels.isNotEmpty()

  override fun onDraw(canvas: Canvas) {
    val photo = bitmap ?: return
    if (photo.isRecycled) return
    canvas.drawBitmap(photo, 0f, 0f, null)
    val small = blur?.takeIf { !it.isRecycled && panels.isNotEmpty() } ?: return
    if (shaded !== small) {
      shaded = small
      paint.shader = BitmapShader(small, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
        setLocalMatrix(Matrix().apply { setScale(photo.width / small.width.toFloat(), photo.height / small.height.toFloat()) })
      }
    }
    for (panel in panels) canvas.drawRoundRect(panel.rect, panel.radius, panel.radius, paint)
  }
}

class PhotosView(context: Context) : FrameLayout(context) {
  private val layers = arrayOf(PhotoLayer(context), PhotoLayer(context))
  private var front = -1
  private var buffers = arrayOfNulls<Bitmap>(2)
  private var blurs = arrayOfNulls<Bitmap>(2)
  private var fade: View? = null

  var panels: List<PanelPlace> = emptyList()
    set(value) {
      if (field == value) return
      field = value
      for (layer in layers) {
        layer.panels = value
        if (layer.blur != null) layer.invalidate()
      }
    }

  var busy = false
    private set
  private var freeLater = false
  private var freeBackLater = false

  var emptyColor = 0
    set(value) {
      field = value
      if (front < 0) setBackgroundColor(value)
    }

  init {
    for (layer in layers) addView(layer, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
  }

  val alive get() = buffers.count { it != null }

  val fading get() = fade != null

  val hasPhoto get() = front >= 0

  val blurring get() = front >= 0 && layers[front].blur != null && panels.isNotEmpty()

  private fun size(): Pair<Int, Int> = Pair(
    width.takeIf { it > 0 } ?: resources.displayMetrics.widthPixels,
    height.takeIf { it > 0 } ?: resources.displayMetrics.heightPixels,
  )

  fun backBuffer(): Bitmap? {
    if (fade != null || busy) return null
    val back = if (front == 0) 1 else 0
    val (w, h) = size()
    val buffer = buffers[back]?.takeIf { it.width == w && it.height == h && !it.isRecycled }
      ?: Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).also {
        buffers[back]?.recycle()
        buffers[back] = it
      }
    busy = true
    return buffer
  }

  fun backBlur(): Bitmap {
    val back = if (front == 0) 1 else 0
    val (w, h) = size()
    val sw = maxOf(1, w / PhotoBlur.DOWNSCALE)
    val sh = maxOf(1, h / PhotoBlur.DOWNSCALE)
    return blurs[back]?.takeIf { it.width == sw && it.height == sh && !it.isRecycled }
      ?: Bitmap.createBitmap(sw, sh, Bitmap.Config.ARGB_8888).also {
        blurs[back]?.recycle()
        blurs[back] = it
      }
  }

  fun decoded() {
    busy = false
    if (freeLater) free() else if (freeBackLater) freeBack()
  }

  fun showBack(blurred: Boolean, done: () -> Unit) {
    val back = if (front == 0) 1 else 0
    val incoming = layers[back]
    incoming.bitmap = buffers[back]
    incoming.blur = if (blurred) blurs[back] else null
    incoming.invalidate()
    if (front < 0) {
      front = back
      background = null
      incoming.alpha = 1f
      incoming.visibility = VISIBLE
      announce()
      done()
      return
    }
    val old = layers[front]
    incoming.bringToFront()
    incoming.alpha = 0f
    incoming.visibility = VISIBLE
    fade = incoming
    incoming.animate().alpha(1f).setDuration(FADE_MS).setInterpolator(AccelerateDecelerateInterpolator()).withLayer()
      .withEndAction {
        if (fade !== incoming) return@withEndAction
        fade = null
        old.visibility = INVISIBLE
        front = back
        // tools/budgets.sh times one crossfade by this line.
        Log.d(MainActivity.TAG, "Crossfade done")
        done()
      }
      .start()
  }

  private var announced = false

  /** tools/budgets.sh times the cold start by this line, posted so it lands once the photo is drawn. */
  private fun announce() {
    if (announced) return
    announced = true
    post { Log.i(MainActivity.TAG, "First photo on screen") }
  }

  fun rest() {
    val incoming = fade
    if (incoming != null) {
      incoming.animate().cancel()
      incoming.alpha = 1f
      fade = null
      layers[front].visibility = INVISIBLE
      front = layers.indexOf(incoming)
    }
    if (front < 0) {
      clear()
      return
    }
    val back = layers[if (front == 0) 1 else 0]
    back.visibility = INVISIBLE
    back.bitmap = null
    back.blur = null
    if (busy) freeBackLater = true else freeBack()
  }

  private fun freeBack() {
    freeBackLater = false
    val back = if (front == 0) 1 else 0
    buffers[back]?.recycle()
    buffers[back] = null
    blurs[back]?.recycle()
    blurs[back] = null
  }

  fun clear() {
    fade?.animate()?.cancel()
    fade = null
    for (layer in layers) {
      layer.visibility = INVISIBLE
      layer.bitmap = null
      layer.blur = null
    }
    front = -1
    setBackgroundColor(emptyColor)
    if (busy) freeLater = true else free()
  }

  private fun free() {
    freeLater = false
    freeBackLater = false
    for (i in buffers.indices) {
      buffers[i]?.recycle()
      buffers[i] = null
      blurs[i]?.recycle()
      blurs[i] = null
    }
  }

  companion object {
    const val FADE_MS = 1200L

    fun bounds(bytes: ByteArray): Pair<Int, Int>? {
      val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
      return if (options.outWidth > 0 && options.outHeight > 0) options.outWidth to options.outHeight else null
    }

    fun compose(photos: List<ByteArray>, target: Bitmap, fill: Boolean, ground: Int, focus: List<Focus?> = emptyList()): Boolean {
      val sizes = photos.map { bounds(it) ?: return false }
      val boxes = PhotoFit.boxes(photos.size, target.width, target.height)
      val single = photos.size == 1
      if (single && exact(photos[0], sizes[0].first, sizes[0].second, target)) return touched(target)
      val canvas = Canvas(target)
      canvas.drawColor(ground)
      for ((index, bytes) in photos.withIndex()) {
        val (w, h) = sizes[index]
        val (x, y, bw, bh) = boxes[index].toList()
        val place = PhotoFit.place(w, h, x, y, bw, bh, fill, focus.getOrNull(index))
        if (!drawInto(canvas, bytes, w, h, place, Rect(x, y, x + bw, y + bh))) return false
      }
      return touched(target)
    }

    fun blurInto(slide: Bitmap, small: Bitmap, px: Int) {
      Canvas(small).drawBitmap(slide, null, Rect(0, 0, small.width, small.height), Paint(Paint.FILTER_BITMAP_FLAG))
      val pixels = IntArray(small.width * small.height)
      small.getPixels(pixels, 0, small.width, 0, 0, small.width, small.height)
      PhotoBlur.blur(pixels, small.width, small.height, PhotoBlur.radius(px, slide.width))
      small.setPixels(pixels, 0, small.width, 0, 0, small.width, small.height)
    }

    /**
     * The bitmap is reused, so the renderer's texture of it must be told its pixels changed;
     * setPixel does, where a decode into it may not.
     */
    private fun touched(target: Bitmap): Boolean {
      target.setPixel(0, 0, target.getPixel(0, 0))
      return true
    }

    private fun exact(bytes: ByteArray, w: Int, h: Int, target: Bitmap): Boolean {
      var sample = 1
      while (target.width * sample < w) sample *= 2
      if (target.width * sample != w || target.height * sample != h) return false
      val decoder = try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          BitmapRegionDecoder.newInstance(bytes, 0, bytes.size)
        } else {
          @Suppress("DEPRECATION")
          BitmapRegionDecoder.newInstance(bytes, 0, bytes.size, false)
        }
      } catch (e: IOException) {
        return false
      }
      return try {
        val options = BitmapFactory.Options().apply {
          inSampleSize = sample
          inBitmap = target
          inPreferredConfig = Bitmap.Config.ARGB_8888
        }
        decoder.decodeRegion(Rect(0, 0, w, h), options) === target
      } catch (e: IllegalArgumentException) {
        false
      } finally {
        decoder.recycle()
      }
    }

    private fun drawInto(canvas: Canvas, bytes: ByteArray, w: Int, h: Int, place: Placement, box: Rect): Boolean {
      var sample = 1
      while (w / (sample * 2) >= place.width && h / (sample * 2) >= place.height) sample *= 2
      val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
        ?: return false
      canvas.save()
      canvas.clipRect(box)
      val destination = android.graphics.RectF(place.left, place.top, place.right, place.bottom)
      canvas.drawBitmap(decoded, null, destination, Paint(Paint.FILTER_BITMAP_FLAG))
      canvas.restore()
      decoded.recycle()
      return true
    }
  }
}

class Slideshow(
  private val view: PhotosView,
  private val api: () -> VisorApi?,
  private val io: ExecutorService,
  private val fill: () -> Boolean,
  private val ground: () -> Int,
  private val blur: () -> Int = { 0 },
) {
  private val main = Handler(Looper.getMainLooper())
  private var ids: List<String> = emptyList()
  private var ms = 30_000L
  private var position = 0
  private val history = ArrayDeque<Int>()
  private var focus = emptyMap<String, Focus>()
  private val order = PhotoOrder()
  private var last = 0
  var running = false
    private set
  private var generation = 0
  private val onScreen = KeptSlide()
  private var onReady: (() -> Unit)? = null

  val ready get() = IdleFade.ready(running, view.hasPhoto, ids.size, api() != null)

  fun whenReady(then: (() -> Unit)?) {
    onReady = null
    if (then == null) return
    if (ready) then() else onReady = then
  }

  private fun settled() {
    val then = onReady ?: return
    onReady = null
    then()
  }

  private val next = Runnable {
    nextDue = false
    step(1)
  }

  var nextDue = false
    private set

  private fun later(wait: Long) {
    main.removeCallbacks(next)
    nextDue = true
    main.postDelayed(next, wait)
  }

  private fun cancelNext() {
    main.removeCallbacks(next)
    nextDue = false
  }

  var paused = false
    set(value) {
      if (field == value) return
      field = value
      cancelNext()
      if (!value && running && ids.size > 1 && !view.busy && !view.fading) later(ms)
    }

  val showing: Pair<Int, Int> get() = position to if (last != position) 2 else 1

  fun album(ids: List<String>, seconds: Double, order: String = PhotoOrder.ALBUM, focus: Map<String, Focus> = emptyMap()) {
    this.focus = focus
    val current = this.ids.getOrNull(position)
    val changed = ids != this.ids || order != this.order.mode
    this.ids = ids
    ms = max(SHORTEST_MS, (seconds * 1000).toLong())
    if (changed) {
      this.order.reset(ids.size, order)
      history.clear()
      val kept = current?.let { ids.indexOf(it) }?.takeIf { it >= 0 }
      position = if (this.order.mode == PhotoOrder.ALBUM && kept != null) kept else this.order.first()
      last = position
      onScreen.forget()
    }
    if (running && changed) restart()
  }

  fun start() {
    if (running) return
    running = true
    if (!onScreen.reusable(position, view.hasPhoto)) {
      restart()
      return
    }
    generation++
    cancelNext()
    if (ids.size > 1 && !paused) later(ms)
  }

  fun stop() {
    if (!running && !view.hasPhoto) return
    running = false
    generation++
    cancelNext()
    onScreen.forget()
    view.clear()
    settled()
  }

  fun rest() {
    if (!running) return
    running = false
    generation++
    cancelNext()
    view.rest()
  }

  fun redraw() {
    if (running) restart() else onScreen.forget()
  }

  fun swipe(direction: Int): Boolean {
    if (!running || ids.size < 2 || view.busy || view.fading) return false
    cancelNext()
    step(direction)
    return true
  }

  private fun restart() {
    generation++
    cancelNext()
    onScreen.forget()
    if (ids.isNotEmpty()) load()
  }

  private fun step(direction: Int) {
    if (!running || ids.isEmpty()) return
    if (direction > 0) {
      history.addLast(position)
      if (history.size > HISTORY) history.removeFirst()
      position = order.next(last)
    } else {
      position = history.removeLastOrNull() ?: Math.floorMod(position - 1, ids.size)
    }
    load()
  }

  private var waiting = false

  private fun load() {
    if (view.busy || view.fading) {
      waiting = true
      return
    }
    waiting = false
    val first = ids.getOrNull(position % ids.size) ?: return
    val partner = order.peek(position)
    val second = ids.getOrNull(partner)?.takeIf { ids.size > 1 && partner != position }
    val client = api() ?: return
    val target = view.backBuffer() ?: return
    val ticket = generation
    val fill = fill()
    val ground = ground()
    val focus = this.focus
    val blur = blur()
    val small = if (blur > 0) view.backBlur() else null
    io.execute {
      val shown = try {
        slide(client, first, second, target, fill, ground, focus).also { if (it > 0 && small != null) PhotosView.blurInto(target, small, blur) }
      } catch (e: IOException) {
        0
      } catch (e: OutOfMemoryError) {
        0
      }
      main.post { loaded(ticket, shown, small != null) }
    }
  }

  private fun slide(client: VisorApi, first: String, second: String?, target: Bitmap, fill: Boolean, ground: Int, focus: Map<String, Focus>): Int {
    val one = client.photo(first)
    val size = PhotosView.bounds(one) ?: return 0
    val pair = if (second != null && PhotoFit.portrait(size.first, size.second)) {
      val two = try {
        client.photo(second)
      } catch (e: IOException) {
        null
      }
      two?.takeIf { bytes -> PhotosView.bounds(bytes)?.let { PhotoFit.portrait(it.first, it.second) } == true }
    } else null
    val photos = listOfNotNull(one, pair)
    val focuses = listOf(focus[first], second?.let { focus[it] }).take(photos.size)
    return if (PhotosView.compose(photos, target, fill, ground, focuses)) photos.size else 0
  }

  private fun loaded(ticket: Int, shown: Int, blurred: Boolean) {
    view.decoded()
    if (!running) return
    if (ticket != generation || waiting) {
      load()
      return
    }
    if (shown == 0) {
      later(minOf(ms, RETRY_MS))
      settled()
      return
    }
    last = if (shown == 2) order.next(position) else position
    onScreen.shown(position)
    view.showBack(blurred) {
      if (!running) return@showBack
      if (waiting) load() else if (ids.size > 1 && !paused) later(ms)
    }
    settled()
  }

  companion object {
    private const val SHORTEST_MS = FrameWire.PHOTO_MIN_SECONDS * 1000L
    private const val RETRY_MS = 10_000L
    private const val HISTORY = 50
  }
}
