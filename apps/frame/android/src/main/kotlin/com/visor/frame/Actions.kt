package com.visor.frame

import android.os.Handler
import android.os.Looper
import com.visor.frame.data.HomeCall
import com.visor.frame.data.Key
import com.visor.frame.data.PendingConfirm
import com.visor.frame.data.Store
import com.visor.frame.logic.Pending
import com.visor.frame.net.CallResult
import com.visor.frame.net.VisorApi
import java.util.concurrent.ExecutorService

/**
 * What the frame does to Visor: to-dos, needs and Home Assistant calls, each sent off the main
 * thread and answered on it. Home calls show their result at once through [pending] and put it
 * back, with a notice, if Home Assistant refuses. A sensitive call answers with a question first,
 * which goes up as the confirm dialog.
 */
class Actions(
  private val api: VisorApi,
  private val store: Store,
  private val io: ExecutorService,
  private val now: () -> Long = System::currentTimeMillis,
) {
  private val main = Handler(Looper.getMainLooper())
  val pending = Pending()

  /** Called when a held value changes or lapses, so Home redraws. */
  var onPending: () -> Unit = {}

  // Counts the times the dashboard went back to the photos, so an answer to a call made before can tell.
  private var visits = 0

  /** Home Assistant calls sent and not yet answered. */
  var calling = 0
    private set

  private fun <T> run(work: () -> T, done: (Result<T>) -> Unit) {
    io.execute {
      val result = runCatching(work)
      main.post { done(result) }
    }
  }

  /** A pinned vacuum's map, or null when Visor can't draw it; [done] hears it on the main thread. */
  fun vacuumMap(id: String, done: (com.visor.frame.data.VacuumMap?) -> Unit) =
    run({ com.visor.frame.data.VacuumMaps.parse(api.vacuumMap(id)) }) { done(it.getOrNull()) }

  /** A pinned sensor's 7 or 30 days, or null when Visor couldn't read them; [done] hears it on the main thread. */
  fun sensorRange(id: String, days: String, done: (com.visor.frame.data.Series?) -> Unit) =
    run({ com.visor.frame.data.History.range(api.sensorRange(id, days)) }) { done(it.getOrNull()) }

  /** What a pinned speaker plays next; empty when it doesn't say or Visor couldn't ask. */
  fun mediaQueue(id: String, done: (List<com.visor.frame.data.QueueItem>) -> Unit) =
    run({ com.visor.frame.data.MediaQueues.parse(api.mediaQueue(id)) }) { done(it.getOrNull() ?: emptyList()) }

  /** A pinned speaker's artwork, decoded down to about [size] px, or null; [done] hears it on the main thread. */
  fun mediaArt(id: String, version: String, size: Int, done: (android.graphics.Bitmap?) -> Unit) =
    run({ decodeArt(api.mediaArt(id, version), size) }) { done(it.getOrNull()) }

  private fun decodeArt(bytes: ByteArray, size: Int): android.graphics.Bitmap? {
    val bounds = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
    android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    var sample = 1
    // Halved until it's no more than twice the square it fills, so a large cover never sits in memory.
    while (minOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= size) sample *= 2
    val options = android.graphics.BitmapFactory.Options().apply { inSampleSize = sample }
    return android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
  }
  /** A pinned vacuum's upkeep, or null when Visor can't read it; [done] hears it on the main thread. */
  fun vacuumUpkeep(id: String, done: (com.visor.frame.data.VacuumUpkeep?) -> Unit) =
    run({ com.visor.frame.data.Upkeeps.parse(api.vacuumUpkeep(id)) }) { done(it.getOrNull()) }

  /** A camera's rings and motion today, newest first, or null when Visor can't say. */
  fun cameraToday(entity: String, done: (List<com.visor.frame.data.CameraEvent>?) -> Unit) =
    run({ com.visor.frame.data.Upkeeps.today(api.cameraToday(entity)) }) { done(it.getOrNull()) }

  /**
   * Changes a camera's doorbell setting, [name] saying which; [failed] hears a refusal, after a
   * notice says it stays as it was.
   */
  fun changeCamera(entity: String, name: String, ring: Boolean? = null, quiet: Boolean? = null, failed: () -> Unit) =
    run({ api.changeCamera(entity, ring, quiet) }) {
      if (it.isFailure) {
        failed()
        store.showNotice("Couldn't change $name. It stays as it was.", now())
      }
    }

  /**
   * A chat Today lists, or why not: [done] hears it, or null with Visor's status (404 once Today no
   * longer lists it, none when Visor didn't answer), on the main thread.
   */
  fun chat(key: String, done: (com.visor.frame.data.Chat?, Int?) -> Unit) =
    run({ com.visor.frame.data.Sections.chat(api.chat(key)) ?: throw com.visor.frame.net.VisorError(200) }) {
      done(it.getOrNull(), (it.exceptionOrNull() as? com.visor.frame.net.VisorError)?.status)
    }

  /** Starts a voice satellite listening for a chat; [done] hears its name, or null and a notice. */
  fun listen(key: String, done: (String?) -> Unit) = run({ api.listen(key) }) {
    if (it.isFailure) store.showNotice("Couldn't start a voice satellite. Try again in a moment.", now())
    done(it.getOrNull())
  }

  /** Takes a listen back, as Stop listening does; a failure leaves nothing to say. */
  fun stopListening(key: String) = run({ api.stopListening(key) }) {}

  /**
   * Sets every frame's brightness: here at once, and back to what Visor last streamed with a notice
   * if Visor doesn't take it. The stream's `brightness` follows on every frame.
   */
  fun brightness(next: com.visor.frame.data.Brightness) {
    store.set(Key.BRIGHTNESS, next)
    run({ api.brightness(next) }) {
      if (it.isSuccess) return@run
      store.set(Key.BRIGHTNESS, store.streamedBrightness)
      store.showNotice("Couldn't change the brightness. It stays as it was.", now())
    }
  }

  /** What the quick controls offer for photos, or null when Visor couldn't say; on the main thread. */
  fun photoChoices(done: (com.visor.frame.data.PhotoChoices?) -> Unit) =
    run({ com.visor.frame.data.PhotoChoices.parse(api.photoChoices()) }) { done(it.getOrNull()) }

  /** Shows photos from another source or in another order; [done] hears whether Visor took it, after a notice if not. */
  fun choosePhotos(source: com.visor.frame.data.PhotoSource?, order: String?, done: (Boolean) -> Unit) =
    run({ api.choosePhotos(source, order) }) {
      if (it.isFailure) store.showNotice("Couldn't change the photos. They stay as they were.", now())
      done(it.isSuccess)
    }

  /** The dashboard went back to the photos: a question it left open goes, and a late answer opens nothing. */
  fun leaveDashboard() {
    visits++
    store.set(Key.CONFIRM, null)
  }

  fun setTodo(id: String, title: String, done: Boolean, failed: () -> Unit) = run({ api.setTodoDone(id, done) }) {
    if (it.isFailure) {
      failed()
      store.showNotice("Couldn't save $title. It's as it was.", now())
    }
  }

  fun doNeed(id: String, title: String, action: String, done: () -> Unit) = run({ api.doNeed(id, action) }) {
    done()
    if (it.isFailure) store.showNotice("Couldn't send that for $title. It's still waiting on you.", now())
  }

  /**
   * Sends a Home Assistant call. `optimistic` is the state to show meanwhile for a non-sensitive
   * entity whose state is `from`; `answered` hears whether Home Assistant took it.
   */
  fun home(call: HomeCall, name: String, optimistic: String? = null, from: String? = null, answered: (Boolean) -> Unit = {}) {
    val visit = visits
    val mark = if (optimistic != null && from != null) pending.holdState(call.entity, optimistic, from) else null
    if (mark != null) onPending()
    calling++
    run({ api.callHome(call) }) { result ->
      calling--
      val answer = result.getOrNull()
      if (answer == null) {
        val status = (result.exceptionOrNull() as? com.visor.frame.net.VisorError)?.status
        android.util.Log.w(MainActivity.TAG, "A Home Assistant call failed (${status ?: "no answer"})")
      }
      if (mark != null) {
        if (answer != null) settle(call.entity, mark) else pending.drop(call.entity, mark)
        onPending()
      }
      if (answer is CallResult.Confirm && visit == visits) {
        store.set(Key.CONFIRM, PendingConfirm(answer.token, answer.title, answer.body, answer.label, call, name))
      }
      if (answer == null && visit == visits) store.showNotice("Couldn't change $name. It stays as it was.", now())
      answered(answer != null)
    }
  }

  private fun settle(id: String, mark: Long) {
    pending.settle(id, mark, now())
    main.postDelayed({ onPending() }, Pending.SETTLE_MS + 50)
  }

  /** Answers the question a sensitive call raised: sends it with its token on yes, drops it on no. */
  fun confirm(accept: Boolean) {
    val question = store.confirm ?: return
    store.set(Key.CONFIRM, null)
    if (accept) home(question.call.copy(confirm = question.token), question.name)
  }
}
