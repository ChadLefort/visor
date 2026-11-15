package com.visor.frame

import android.app.Activity
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import java.io.FileInputStream
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.fail

/**
 * The fake Visor's control port, `tools/fake-visor.fixture.ts`, reached through `adb reverse` on
 * 127.0.0.1, where the frame allows plain http. Nothing here reaches a real Visor.
 */
object Fake {
  const val ORIGIN = "http://127.0.0.1:5180"
  const val CODE = "fixture-setup-code-0001"
  private const val CONTROL = "http://127.0.0.1:5181"

  private fun call(path: String, body: JSONObject? = null): String {
    val connection = URL("$CONTROL$path").openConnection() as HttpURLConnection
    connection.connectTimeout = 5000
    connection.readTimeout = 5000
    if (body != null) {
      connection.requestMethod = "POST"
      connection.doOutput = true
      connection.setRequestProperty("Content-Type", "application/json")
      connection.outputStream.use { it.write(body.toString().toByteArray()) }
    }
    return connection.inputStream.use { it.readBytes().toString(Charsets.UTF_8) }.also { connection.disconnect() }
  }

  fun reset() = call("/reset", JSONObject())
  fun push(name: String, data: JSONObject) = call("/push", JSONObject().put("name", name).put("data", data))
  fun layout(layout: JSONObject) = push("layout", layout)

  /** The owner's Home tab as on their frame (`ownerLayout` in the fake), at a scale and with its small cards `h` high. */
  fun ownerLayout(scale: String = "standard", h: Int = 2) = call("/owner-layout", JSONObject().put("scale", scale).put("h", h))
  fun pairs() = JSONObject(call("/pairs")).getInt("pairs")

  /** The app version the frame last sent Visor, or null. */
  fun app(): String? = JSONObject(call("/app")).optString("app").takeIf { it.isNotEmpty() && it != "null" }

  /** The version code and signer the frame last sent Visor, as Visor's update needs them. */
  fun build(): Pair<String?, String?> = JSONObject(call("/app")).let { it.optString("build").takeIf { b -> b.isNotEmpty() && b != "null" } to it.optString("signer").takeIf { s -> s.isNotEmpty() && s != "null" } }

  /**
   * Offers the frame an update on its stream: Visor's test APK `file` (`frame`, `other`) or `self`,
   * this app's own debug build, announced as `versionCode` and with its real hash unless `sha256`.
   */
  fun update(file: String, versionCode: Int, reinstall: Boolean = false, sha256: String? = null) = call(
    "/update",
    JSONObject().put("file", file).put("versionCode", versionCode).put("versionName", "9.$versionCode").put("reinstall", reinstall)
      .apply { sha256?.let { put("sha256", it) } },
  )

  /** Each screen the frame said it shows, in order. */
  fun showings(): List<String> = calls().let { list ->
    (0 until list.length()).map { list.getJSONObject(it) }.filter { it.optString("path") == "/showing" }.map { it.getJSONObject("body").getString("screen") }
  }
  fun theme(id: String) = call("/theme", JSONObject().put("theme", id))
  fun failNext(route: String) = call("/fail", JSONObject().put("route", route))
  fun delay(ms: Int) = call("/delay", JSONObject().put("ms", ms))
  fun drop() = call("/drop", JSONObject())
  fun refuse(on: Boolean) = call("/refuse", JSONObject().put("on", on))
  fun calls() = JSONArray(call("/calls"))
  fun streams() = JSONObject(call("/streams")).getInt("open")
  /** A doorbell press for `camera`, sent once to the open streams. */
  fun ring(camera: String) = call("/ring", JSONObject().put("camera", camera))
  /** The camera sessions the page opened through the fake relay. */
  fun cameraSessions() = JSONArray(call("/camera-sessions"))
  fun section(name: String) = JSONObject(call("/section/$name"))

  /** Replaces what the quick controls' photo choices answer, as with Immich disconnected. */
  fun photoChoices(data: JSONObject) = call("/photo-choices", JSONObject().put("data", data))

  /** The bodies the frame posted to a route, in order. */
  fun posted(route: String): List<JSONObject> = calls().let { list ->
    (0 until list.length()).map { list.getJSONObject(it) }.filter { it.optString("path") == route }.map { it.getJSONObject("body") }
  }

  /** A setup code for the fake Visor, as Settings, Frame makes them. */
  fun setup(code: String = CODE): String {
    val json = JSONObject().put("v", 1).put("url", ORIGIN).put("fingerprint", "0".repeat(64)).put("code", code).toString()
    return android.util.Base64.encodeToString(json.toByteArray(), android.util.Base64.URL_SAFE or android.util.Base64.NO_PADDING or android.util.Base64.NO_WRAP)
  }
}

/** Drives the frame as the owner would: through the adb shell's `.Setup` entry and real touches. */
object Device {
  private val instrumentation get() = InstrumentationRegistry.getInstrumentation()

  /** Runs a shell command as adb does, which holds the DUMP permission `.Setup` needs. */
  fun shell(command: String): String {
    val pipe = instrumentation.uiAutomation.executeShellCommand(command)
    return FileInputStream(pipe.fileDescriptor).use { it.readBytes().toString(Charsets.UTF_8) }.also { pipe.close() }
  }

  fun setup(code: String) = shell("am start -n com.visor.frame/.Setup --es setup $code")

  /** Runs `block` on the main thread, inline when already there. */
  fun <T> onMain(block: () -> T): T {
    if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) return block()
    var result: Result<T>? = null
    instrumentation.runOnMainSync { result = runCatching(block) }
    return (result ?: error("main thread didn't run")).getOrThrow()
  }

  val activity: MainActivity?
    get() = onMain {
      ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED).filterIsInstance<MainActivity>().firstOrNull()
    }

  /** Waits for `condition`, checked on the main thread, or fails with `what`. */
  fun waitFor(what: String, timeoutMs: Long = 10_000, condition: () -> Boolean) {
    val end = SystemClock.uptimeMillis() + timeoutMs
    while (SystemClock.uptimeMillis() < end) {
      if (onMain { runCatching(condition).getOrDefault(false) }) return
      SystemClock.sleep(100)
    }
    fail("Timed out waiting for $what; on screen: ${onMain { screen() }}")
  }

  /** Waits for `condition` checked on the test's thread, for anything that asks the fake Visor. */
  fun waitOff(what: String, timeoutMs: Long = 10_000, condition: () -> Boolean) {
    val end = SystemClock.uptimeMillis() + timeoutMs
    while (SystemClock.uptimeMillis() < end) {
      if (runCatching(condition).getOrDefault(false)) return
      SystemClock.sleep(100)
    }
    fail("Timed out waiting for $what")
  }

  /**
   * Waits until the screen holds still: the frame's window in front with focus, as it isn't while it
   * comes back over the launcher, nothing waiting for layout, no photo fading in, and every
   * shown view where and as big as it was at the last check, and every group as opaque, as a screen
   * fading in isn't. For a screenshot or a measurement after something slid or faded in. A pulse,
   * which scales as it fades, as listening's ring does, doesn't count.
   */
  fun settle(what: String = "the screen to settle") {
    var before: List<List<Any>>? = null
    waitFor(what) {
      val root = root() ?: return@waitFor false
      val shown = views(root).filter { it.isShown }
      val now = shown.map { view ->
        val at = IntArray(2).also(view::getLocationOnScreen)
        listOf(System.identityHashCode(view), at[0], at[1], view.width, view.height, if (view is ViewGroup && view.scaleX == 1f) view.alpha else 1f)
      }.toList()
      val still = now == before && activity?.hasWindowFocus() == true && !root.isLayoutRequested && shown.none { it is com.visor.frame.ui.PhotosView && it.fading }
      before = now
      still
    }
  }

  fun views(root: View?): Sequence<View> = sequence {
    if (root == null) return@sequence
    yield(root)
    if (root is ViewGroup) for (i in 0 until root.childCount) yieldAll(views(root.getChildAt(i)))
  }

  private fun root(): View? = (activity as Activity?)?.window?.decorView

  /** What's on screen, for a failure to say: shown texts and labels. */
  private fun screen(): String = views(root()).filter { it.isShown }.mapNotNull { view ->
    (view as? TextView)?.text?.toString()?.takeIf { it.isNotBlank() } ?: view.contentDescription?.toString()?.let { "[$it]" }
  }.distinct().joinToString(" | ")

  /** A shown view by its content description. */
  fun described(label: String): View? = views(root()).firstOrNull { it.isShown && it.contentDescription?.toString() == label }

  /** The last shown view by its content description: a card's over a row of the tab under it. */
  fun topDescribed(label: String): View? = views(root()).lastOrNull { it.isShown && it.contentDescription?.toString() == label }

  /** A shown text view whose text matches. */
  fun text(match: (String) -> Boolean): TextView? =
    views(root()).filterIsInstance<TextView>().firstOrNull { it.isShown && match(it.text.toString()) }

  fun text(value: String) = text { it == value }

  /** The first shown view of a type, read on the main thread. */
  inline fun <reified V : View> find(): V? = onMain { views(rootView()).filterIsInstance<V>().firstOrNull { it.isShown } }

  fun rootView() = root()

  /** Taps a view's centre with a real touch, which goes through the activity like a finger's. */
  fun tap(find: () -> View?) {
    var x = 0f
    var y = 0f
    waitFor("something to tap") {
      val view = find() ?: return@waitFor false
      // A view just added has no place yet: its corner would be tapped, which hits something else.
      if (!view.isLaidOut || view.isLayoutRequested || view.width == 0 || view.height == 0) return@waitFor false
      val at = IntArray(2)
      view.getLocationOnScreen(at)
      x = at[0] + view.width / 2f
      y = at[1] + view.height / 2f
      true
    }
    val down = SystemClock.uptimeMillis()
    instrumentation.sendPointerSync(MotionEvent.obtain(down, down, MotionEvent.ACTION_DOWN, x, y, 0))
    instrumentation.sendPointerSync(MotionEvent.obtain(down, down + 50, MotionEvent.ACTION_UP, x, y, 0))
  }

  /** A one-finger drag across the screen, as a swipe, from `fromX` to `toX` at height `y`. */
  fun swipe(fromX: Float, toX: Float, y: Float = 400f) = drag(fromX, y, toX, y)

  /**
   * A one-finger drag from one point on screen to another, in eight steps. With `rest`, the finger
   * stops at the end before it lifts, as one drawing a shape does; without it, Android's touch
   * resampling carries the lift a few pixels on along the drag, as a flick's would be.
   */
  fun drag(fromX: Float, fromY: Float, toX: Float, toY: Float, rest: Boolean = false) {
    val down = SystemClock.uptimeMillis()
    instrumentation.sendPointerSync(MotionEvent.obtain(down, down, MotionEvent.ACTION_DOWN, fromX, fromY, 0))
    val steps = if (rest) 10 else 8
    for (step in 1..steps) {
      val x = fromX + (toX - fromX) * minOf(step, 8) / 8
      val y = fromY + (toY - fromY) * minOf(step, 8) / 8
      instrumentation.sendPointerSync(MotionEvent.obtain(down, down + step * 16L, MotionEvent.ACTION_MOVE, x, y, 0))
    }
    instrumentation.sendPointerSync(MotionEvent.obtain(down, down + (steps + 2) * 16L, MotionEvent.ACTION_UP, toX, toY, 0))
  }

  /** A tap at a point on screen, as a finger would: a map's room, say. */
  fun tapAt(x: Float, y: Float) {
    val down = SystemClock.uptimeMillis()
    instrumentation.sendPointerSync(MotionEvent.obtain(down, down, MotionEvent.ACTION_DOWN, x, y, 0))
    instrumentation.sendPointerSync(MotionEvent.obtain(down, down + 50, MotionEvent.ACTION_UP, x, y, 0))
  }

  fun tapText(value: String) = tap { text(value) }

  fun tapDescribed(label: String) = tap { described(label) }
}
