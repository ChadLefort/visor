package com.visor.frame

import android.app.Activity
import android.graphics.Rect
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.TextView
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import com.visor.frame.ui.PhotosView
import java.io.FileInputStream
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.fail

/** Control port for `tools/fake-visor.fixture.ts` via `adb reverse` on 127.0.0.1 (where plain HTTP is allowed). */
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

  fun entityCard(entity: String, x: Int, y: Int, w: Int = 5): JSONObject =
    JSONObject().put("id", entity).put("kind", "entity").put("entity", entity).put("x", x).put("y", y).put("w", w).put("h", 2)

  fun homeTab(cards: List<JSONObject>) {
    val home = JSONObject().put("id", "home").put("title", "Home").put("areaChips", false)
      .put("pages", JSONArray().put(JSONObject().put("cards", JSONArray(cards))))
    layout(section("layout").put("tabs", JSONArray().put(home)))
  }

  fun homeCards(entities: List<String>) = homeTab(entities.mapIndexed { index, entity -> entityCard(entity, index % 3 * 5, 1 + index / 3 * 2) })

  fun homeLayout(scale: String = "standard", h: Int = 2) = call("/home-layout", JSONObject().put("scale", scale).put("h", h))
  fun pairs() = JSONObject(call("/pairs")).getInt("pairs")
  fun app(): String? = JSONObject(call("/app")).optString("app").takeIf { it.isNotEmpty() && it != "null" }
  fun build(): Pair<String?, String?> = JSONObject(call("/app")).let { it.optString("build").takeIf { b -> b.isNotEmpty() && b != "null" } to it.optString("signer").takeIf { s -> s.isNotEmpty() && s != "null" } }

  fun update(file: String, versionCode: Int, reinstall: Boolean = false, sha256: String? = null) = call(
    "/update",
    JSONObject().put("file", file).put("versionCode", versionCode).put("versionName", "9.$versionCode").put("reinstall", reinstall)
      .apply { sha256?.let { put("sha256", it) } },
  )

  fun showings(): List<String> = posted("/showing").map { it.getString("screen") }
  fun theme(id: String) = call("/theme", JSONObject().put("theme", id))
  fun failNext(route: String) = call("/fail", JSONObject().put("route", route))
  fun delay(ms: Int) = call("/delay", JSONObject().put("ms", ms))
  fun drop() = call("/drop", JSONObject())
  fun refuse(on: Boolean) = call("/refuse", JSONObject().put("on", on))
  fun calls(): List<JSONObject> = JSONArray(call("/calls")).let { list -> (0 until list.length()).map(list::getJSONObject) }
  fun callsTo(entity: String): List<JSONObject> = calls().mapNotNull { it.optJSONObject("body") }.filter { it.optString("entity") == entity }
  fun streams() = JSONObject(call("/streams")).getInt("open")
  fun ring(camera: String) = call("/ring", JSONObject().put("camera", camera))
  fun cameraSessions() = JSONArray(call("/camera-sessions"))
  fun section(name: String) = JSONObject(call("/section/$name"))
  fun photoChoices(data: JSONObject) = call("/photo-choices", JSONObject().put("data", data))

  fun homeCalls(entity: String): List<String> = callsTo(entity)
    .map { body -> body.getString("service") + (body.optJSONObject("data")?.toString() ?: "") + (if (body.has("confirm")) " confirmed" else "") }

  fun posted(route: String): List<JSONObject> = calls().filter { it.optString("path") == route }.map { it.getJSONObject("body") }

  fun setup(code: String = CODE): String {
    val json = JSONObject().put("v", 2).put("url", ORIGIN).put("fingerprint", "0".repeat(64)).put("code", code).toString()
    return android.util.Base64.encodeToString(json.toByteArray(), android.util.Base64.URL_SAFE or android.util.Base64.NO_PADDING or android.util.Base64.NO_WRAP)
  }
}

fun View.screen(): Rect {
  val at = IntArray(2).also(::getLocationOnScreen)
  return Rect(at[0], at[1], at[0] + width, at[1] + height)
}

object Device {
  private val instrumentation get() = InstrumentationRegistry.getInstrumentation()

  /** Runs a shell command as adb does, which holds the DUMP permission `.Setup` needs. */
  fun shell(command: String): String {
    val pipe = instrumentation.uiAutomation.executeShellCommand(command)
    return FileInputStream(pipe.fileDescriptor).use { it.readBytes().toString(Charsets.UTF_8) }.also { pipe.close() }
  }

  fun setup(code: String) = shell("am start -n com.visor.frame/.Setup --es setup $code")

  fun pair() {
    Fake.reset()
    setup(Fake.setup())
    waitFor("the photos and the clock") {
      described("Time")?.isShown == true && views(rootView()).filterIsInstance<PhotosView>().any { it.alive >= 1 }
    }
  }

  fun capture(folder: String, name: String) {
    settle()
    shell("mkdir -p /sdcard/Download/$folder")
    shell("screencap -p /sdcard/Download/$folder/$name.png")
  }

  fun smallTargets() = onMain {
    views(rootView()).filter { it.isShown && it.isClickable && it.width > 0 }
      .filter { it.width < 48 || it.height < 48 }
      .map { "${it.javaClass.simpleName} ${it.contentDescription} ${it.width}x${it.height}" }
      .toList()
  }

  fun <T> onMain(block: () -> T): T {
    if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) return block()
    var result: Result<T>? = null
    instrumentation.runOnMainSync { result = runCatching(block) }
    return (result ?: error("main thread didn't run")).getOrThrow()
  }

  fun pressElsewhere(label: String) = instrumentation.uiAutomation.rootInActiveWindow
    ?.findAccessibilityNodeInfosByText(label)
    ?.firstOrNull { it.isClickable }
    ?.performAction(AccessibilityNodeInfo.ACTION_CLICK) == true

  val activity: MainActivity?
    get() = onMain {
      ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED).filterIsInstance<MainActivity>().firstOrNull()
    }

  fun waitFor(what: String, timeoutMs: Long = 10_000, condition: () -> Boolean) {
    val end = SystemClock.uptimeMillis() + timeoutMs
    while (SystemClock.uptimeMillis() < end) {
      if (onMain { runCatching(condition).getOrDefault(false) }) return
      SystemClock.sleep(100)
    }
    fail("Timed out waiting for $what; on screen: ${onMain { screen() }}")
  }

  fun waitOff(what: String, timeoutMs: Long = 10_000, condition: () -> Boolean) {
    val end = SystemClock.uptimeMillis() + timeoutMs
    while (SystemClock.uptimeMillis() < end) {
      if (runCatching(condition).getOrDefault(false)) return
      SystemClock.sleep(100)
    }
    fail("Timed out waiting for $what")
  }

  fun settle(what: String = "the screen to settle") {
    var before: List<List<Any>>? = null
    waitFor(what) {
      val root = root() ?: return@waitFor false
      val shown = views(root).filter { it.isShown }
      val now = shown.map { view ->
        val at = IntArray(2).also(view::getLocationOnScreen)
        // oxlint-disable-next-line visor/comments -- the listening ring pulses in place, so alpha counts only for a group at full scale
        listOf(System.identityHashCode(view), at[0], at[1], view.width, view.height, if (view is ViewGroup && view.scaleX == 1f) view.alpha else 1f)
      }.toList()
      val still = now == before && activity?.hasWindowFocus() == true && !root.isLayoutRequested && shown.none { it is PhotosView && it.fading }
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

  private fun screen(): String = views(root()).filter { it.isShown }.mapNotNull { view ->
    (view as? TextView)?.text?.toString()?.takeIf { it.isNotBlank() } ?: view.contentDescription?.toString()?.let { "[$it]" }
  }.distinct().joinToString(" | ")

  fun described(label: String): View? = views(root()).firstOrNull { it.isShown && it.contentDescription?.toString() == label }

  fun topDescribed(label: String): View? = views(root()).lastOrNull { it.isShown && it.contentDescription?.toString() == label }

  fun text(match: (String) -> Boolean): TextView? =
    views(root()).filterIsInstance<TextView>().firstOrNull { it.isShown && match(it.text.toString()) }

  fun text(value: String) = text { it == value }

  inline fun <reified V : View> find(): V? = onMain { views(rootView()).filterIsInstance<V>().firstOrNull { it.isShown } }

  fun rootView() = root()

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

  fun swipe(fromX: Float, toX: Float, y: Float = 400f) = drag(fromX, y, toX, y)

  /** With [rest], holds at the end before lifting so Android touch resampling doesn't overshoot. */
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

  fun tapAt(x: Float, y: Float) {
    val down = SystemClock.uptimeMillis()
    instrumentation.sendPointerSync(MotionEvent.obtain(down, down, MotionEvent.ACTION_DOWN, x, y, 0))
    instrumentation.sendPointerSync(MotionEvent.obtain(down, down + 50, MotionEvent.ACTION_UP, x, y, 0))
  }

  fun tapText(value: String) = tap { text(value) }

  fun tapDescribed(label: String) = tap { described(label) }
}
