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

/** Where a card's panel sits over the photos, in the photos' pixels, and its corner's radius. */
data class PanelPlace(val rect: RectF, val radius: Float)

/**
 * One photo, already the screen's size, drawn as it is: no scaling, no filtering, no background.
 * When the owner blurs the photo behind the idle cards, its blurred small copy is drawn back at the
 * screen's size, filtered, under each card's panel, so it fades in and out with its photo.
 */
private class PhotoLayer(context: Context) : View(context) {
  var bitmap: Bitmap? = null

  /** The photo's blurred copy, or none without a blur. */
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

/**
 * The album: two photo layers over each other, each a bitmap exactly the screen's size that's
 * decoded into again and again, so at most two photos are ever held and nothing scales at draw
 * time. A new photo is decoded into the hidden layer, which then fades in over the other as a
 * hardware layer (one texture whose opacity changes); the old one stops drawing once it's covered.
 * No background sits behind a photo, and the widgets are siblings outside the fading layer.
 * Between swaps nothing here draws or runs. Under the dashboard only the photo on screen is kept.
 */
class PhotosView(context: Context) : FrameLayout(context) {
  private val layers = arrayOf(PhotoLayer(context), PhotoLayer(context))
  private var front = -1
  private var buffers = arrayOfNulls<Bitmap>(2)
  /** Each layer's blurred small copy, made only while the owner blurs behind the idle cards. */
  private var blurs = arrayOfNulls<Bitmap>(2)
  private var fade: View? = null

  /** Where the idle cards' panels are, for the blur under them. */
  var panels: List<PanelPlace> = emptyList()
    set(value) {
      if (field == value) return
      field = value
      for (layer in layers) {
        layer.panels = value
        if (layer.blur != null) layer.invalidate()
      }
    }

  /** Set while a decode writes into the back buffer, which mustn't be freed under it. */
  var busy = false
    private set
  private var freeLater = false
  private var freeBackLater = false

  /** What shows before the first photo: the theme's ground. */
  var emptyColor = 0
    set(value) {
      field = value
      if (front < 0) setBackgroundColor(value)
    }

  init {
    for (layer in layers) addView(layer, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
  }

  /** Photo bitmaps held right now: none, the one on screen kept under the dashboard, or the two screen-sized buffers. */
  val alive get() = buffers.count { it != null }

  val fading get() = fade != null

  /** Whether a photo is up, rather than the theme's ground. */
  val hasPhoto get() = front >= 0

  /** Whether the photo on screen is blurred under some card's panel, for the tests. */
  val blurring get() = front >= 0 && layers[front].blur != null && panels.isNotEmpty()

  private fun size(): Pair<Int, Int> = Pair(
    width.takeIf { it > 0 } ?: resources.displayMetrics.widthPixels,
    height.takeIf { it > 0 } ?: resources.displayMetrics.heightPixels,
  )

  /**
   * The hidden layer's bitmap, made the screen's size the first time, for the next photo to be
   * decoded into off the main thread. The caller says when it's done with [decoded].
   */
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

  /**
   * The hidden layer's blurred copy, [PhotoBlur.DOWNSCALE] times smaller than the screen, for the
   * next photo's blur to be drawn into off the main thread with its photo. Only after [backBuffer].
   */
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

  /** The decode into the back buffer finished; one that ran over a [clear] or a [rest] frees what they let go now. */
  fun decoded() {
    busy = false
    if (freeLater) free() else if (freeBackLater) freeBack()
  }

  /**
   * Puts the freshly decoded back buffer up, with its blurred copy when `blurred`: at once if no
   * photo shows, else crossfading over 1.2 s.
   */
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

  /**
   * Keeps the photo on screen, and its blurred copy, for going back to the album without a decode,
   * and frees the other buffer, as while the dashboard covers the album: one screen-sized bitmap.
   * A crossfade still running ends on its new photo.
   */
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

  /** Hides both photos and frees their memory, as when the night or the doorbell covers the album. */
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

    /** A photo's size from its header, or null when it isn't an image Android reads. */
    fun bounds(bytes: ByteArray): Pair<Int, Int>? {
      val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
      return if (options.outWidth > 0 && options.outHeight > 0) options.outWidth to options.outHeight else null
    }

    /**
     * Draws a slide into `target`, the screen's size: one photo, or two portrait ones side by side,
     * each placed by [PhotoFit] on the theme's `ground`. A photo exactly the screen's size (or that
     * times a power of two) that fills it is decoded straight into the target, so nothing else is
     * allocated or scaled; any other is subsampled, then drawn in once, here, rather than on every
     * frame. Answers whether it worked.
     */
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

    /**
     * The composed slide blurred `px` on the frame into `small`, its copy a few times smaller: drawn
     * down filtered, then [PhotoBlur.blur]red. Off the main thread, beside [compose].
     */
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

    /** The whole photo decoded straight into the target, when it fills the screen at a power of two. */
    private fun exact(bytes: ByteArray, w: Int, h: Int, target: Bitmap): Boolean {
      var sample = 1
      while (target.width * sample < w) sample *= 2
      if (target.width * sample != w || target.height * sample != h) return false
      val decoder = try {
        BitmapRegionDecoder.newInstance(bytes, 0, bytes.size, false)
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

    /** A photo subsampled while it stays larger than its place, then drawn there, clipped to its box. */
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

/**
 * Shows an album on [view] one slide after another: fetches the next photo (from the disk cache
 * once seen), and the one after when both are portrait, composes them off the main thread into the
 * hidden layer, crossfades it in, and waits the album's seconds. A swipe goes to the next or the
 * previous slide at once and starts the wait over. A photo that fails is skipped after a short
 * wait. Where it was survives [stop], so coming back from the dashboard goes on from there; under
 * the dashboard it [rest]s, keeping the slide on screen to show again at once. Paused, it stays on
 * its slide.
 */
class Slideshow(
  private val view: PhotosView,
  private val api: () -> VisorApi?,
  private val io: ExecutorService,
  private val fill: () -> Boolean,
  private val ground: () -> Int,
  /** How far the photo blurs behind the idle cards, in px on the frame; 0 for none. */
  private val blur: () -> Int = { 0 },
) {
  private val main = Handler(Looper.getMainLooper())
  private var ids: List<String> = emptyList()
  private var ms = 30_000L
  private var position = 0
  /** Where the slides shown before this one started, for a swipe back. */
  private val history = ArrayDeque<Int>()
  private var focus = emptyMap<String, Focus>()
  private val order = PhotoOrder()
  /** The slide on screen's last photo: its only one, or a portrait pair's second. */
  private var last = 0
  var running = false
    private set
  private var generation = 0
  private val onScreen = KeptSlide()
  private var onReady: (() -> Unit)? = null

  /** Whether the photos can fade in now: a slide is up, or none is on its way. */
  val ready get() = IdleFade.ready(running, view.hasPhoto, ids.size, api() != null)

  /** Runs `then` once [ready], at once if it is already; a later call replaces it, and null drops it. */
  fun whenReady(then: (() -> Unit)?) {
    onReady = null
    if (then == null) return
    if (ready) then() else onReady = then
  }

  /** A slide came up, failed, or none will come: whoever waits on [whenReady] goes on. */
  private fun settled() {
    val then = onReady ?: return
    onReady = null
    then()
  }

  private val next = Runnable {
    nextDue = false
    step(1)
  }

  /** Whether the next slide is waiting on its timer, for the instrumented tests. */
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

  /** Stays on the slide on screen, as this frame's quick controls ask; a swipe still changes it. */
  var paused = false
    set(value) {
      if (field == value) return
      field = value
      cancelNext()
      if (!value && running && ids.size > 1 && !view.busy && !view.fading) later(ms)
    }

  /** The album index of the slide on screen's first photo, and how many it holds, for the tests. */
  val showing: Pair<Int, Int> get() = position to if (last != position) 2 else 1

  /**
   * Takes a new album section. In album order the slideshow goes on from the same photo if it's
   * still there; a new list or a new order otherwise starts over (shuffle with a new deck).
   */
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

  /** Goes on from the slide kept on screen when it's still the one to show, else loads it. */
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

  /** Stops and frees both photos; nothing runs until [start]. */
  fun stop() {
    if (!running && !view.hasPhoto) return
    running = false
    generation++
    cancelNext()
    onScreen.forget()
    view.clear()
    settled()
  }

  /** Stops under the dashboard: no timer and no loads, and only the slide on screen kept, for [start]. */
  fun rest() {
    if (!running) return
    running = false
    generation++
    cancelNext()
    view.rest()
  }

  /** Draws the slide on screen again, as when the owner switches between fit and fill or changes the blur. */
  fun redraw() {
    if (running) restart() else onScreen.forget()
  }

  /**
   * A swipe: the next slide (1) or the previous one (-1), now, with the wait starting over.
   * Answers false while a slide is still on its way in, when the swipe does nothing.
   */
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

  /** A slide asked for while another was decoding or fading in, loaded as soon as that's done. */
  private var waiting = false

  private fun load() {
    // One slide at a time: one already decoding or fading in loads this one when it's done.
    if (view.busy || view.fading) {
      waiting = true
      return
    }
    waiting = false
    val first = ids.getOrNull(position % ids.size) ?: return
    // A portrait photo pairs with the one the order brings next.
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

  /** Composes a slide; answers how many photos it holds, or 0 when it failed. Off the main thread. */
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
      // The album changed while this one decoded: load what's current instead.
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
