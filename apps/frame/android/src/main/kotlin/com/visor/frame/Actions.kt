package com.visor.frame

import android.os.Handler
import android.os.Looper
import com.visor.frame.data.Entity
import com.visor.frame.data.HomeCall
import com.visor.frame.data.Key
import com.visor.frame.data.PendingConfirm
import com.visor.frame.data.Store
import com.visor.frame.generated.FrameCopy
import com.visor.frame.generated.FrameWire
import com.visor.frame.logic.Entities
import com.visor.frame.logic.Pending
import com.visor.frame.net.CallResult
import com.visor.frame.net.VisorApi
import java.util.concurrent.ExecutorService

class Actions(
  private val api: VisorApi,
  private val store: Store,
  private val io: ExecutorService,
  private val now: () -> Long = System::currentTimeMillis,
) {
  private val main = Handler(Looper.getMainLooper())
  val pending = Pending()
  var onPending: () -> Unit = {}

  private var visits = 0
  var calling = 0
    private set

  private fun <T> run(work: () -> T, done: (Result<T>) -> Unit) {
    io.execute {
      val result = runCatching(work)
      main.post { done(result) }
    }
  }

  fun vacuumMap(id: String, done: (com.visor.frame.data.VacuumMap?) -> Unit) =
    run({ com.visor.frame.data.VacuumMaps.parse(api.vacuumMap(id)) }) { done(it.getOrNull()) }

  fun sensorRange(id: String, days: String, done: (com.visor.frame.data.Series?) -> Unit) =
    run({ com.visor.frame.data.History.range(api.sensorRange(id, days)) }) { done(it.getOrNull()) }

  fun mediaQueue(id: String, done: (List<com.visor.frame.data.QueueItem>) -> Unit) =
    run({ com.visor.frame.data.MediaQueues.parse(api.mediaQueue(id)) }) { done(it.getOrNull() ?: emptyList()) }

  fun mediaArt(id: String, version: String, size: Int, done: (android.graphics.Bitmap?) -> Unit) =
    run({ decodeArt(api.mediaArt(id, version), size) }) { done(it.getOrNull()) }

  private fun decodeArt(bytes: ByteArray, size: Int): android.graphics.Bitmap? {
    val bounds = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
    android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    var sample = 1
    while (minOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= size) sample *= 2
    val options = android.graphics.BitmapFactory.Options().apply { inSampleSize = sample }
    return android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
  }

  fun vacuumUpkeep(id: String, done: (com.visor.frame.data.VacuumUpkeep?) -> Unit) =
    run({ com.visor.frame.data.Upkeeps.parse(api.vacuumUpkeep(id)) }) { done(it.getOrNull()) }

  fun cameraToday(entity: String, done: (List<com.visor.frame.data.CameraEvent>?) -> Unit) =
    run({ com.visor.frame.data.Upkeeps.today(api.cameraToday(entity)) }) { done(it.getOrNull()) }

  fun changeCamera(entity: String, name: String, ring: Boolean? = null, quiet: Boolean? = null, failed: () -> Unit) =
    run({ api.changeCamera(entity, ring, quiet) }) {
      if (it.isFailure) {
        failed()
        store.showNotice(FrameCopy.changeFailed(name), now())
      }
    }

  fun chat(key: String, done: (com.visor.frame.data.Chat?, Int?) -> Unit) =
    run({ com.visor.frame.data.Sections.chat(api.chat(key)) ?: throw com.visor.frame.net.VisorError(200) }) {
      done(it.getOrNull(), (it.exceptionOrNull() as? com.visor.frame.net.VisorError)?.status)
    }

  fun calendar(view: String, day: String, done: (com.visor.frame.calendar.CalendarPayload?) -> Unit) =
    run({ com.visor.frame.calendar.CalendarData.parse(api.calendar(view, day)) }) {
      done(it.getOrNull())
    }

  fun listen(key: String, done: (String?) -> Unit) = run({ api.listen(key) }) {
    if (it.isFailure) store.showNotice(FrameCopy.VOICE_FAILED, now())
    done(it.getOrNull())
  }

  fun stopListening(key: String) = run({ api.stopListening(key) }) {}

  fun brightness(next: com.visor.frame.data.Brightness) {
    store.set(Key.BRIGHTNESS, next)
    run({ api.brightness(next) }) {
      if (it.isSuccess) return@run
      store.set(Key.BRIGHTNESS, store.streamedBrightness)
      store.showNotice(FrameCopy.BRIGHTNESS_FAILED, now())
    }
  }

  fun photoChoices(done: (com.visor.frame.data.PhotoChoices?) -> Unit) =
    run({ com.visor.frame.data.PhotoChoices.parse(api.photoChoices()) }) { done(it.getOrNull()) }

  fun choosePhotos(source: com.visor.frame.data.PhotoSource?, order: String?, done: (Boolean) -> Unit) =
    run({ api.choosePhotos(source, order) }) {
      if (it.isFailure) store.showNotice(FrameCopy.PHOTOS_FAILED, now())
      done(it.isSuccess)
    }

  fun leaveDashboard() {
    visits++
    store.set(Key.CONFIRM, null)
  }

  fun setTodo(id: String, title: String, done: Boolean, failed: () -> Unit) = run({ api.setTodoDone(id, done) }) {
    if (it.isFailure) {
      failed()
      store.showNotice(FrameCopy.saveFailed(title), now())
    }
  }

  fun doNeed(id: String, title: String, action: String, done: () -> Unit) = run({ api.doNeed(id, action) }) {
    done()
    if (it.isFailure) store.showNotice(FrameCopy.sendFailed(title), now())
  }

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
      if (answer == null && visit == visits) store.showNotice(FrameCopy.changeFailed(name), now())
      answered(answer != null)
    }
  }

  fun toggle(entity: Entity) {
    val on = Entities.isOn(pending.state(entity.id, entity.state, now()))
    home(HomeCall(entity.id, if (on) "turn_off" else "turn_on"), entity.name, if (on) "off" else "on", entity.state)
  }

  fun fanSpeed(entity: Entity, percent: Int) {
    val key = "${entity.id}#percentage"
    val mark = pending.holdNumber(key, percent.toDouble(), entity.percentage, now())
    home(HomeCall(entity.id, "set_percentage", percentage = percent), entity.name, "on", entity.state) { ok ->
      if (!ok) pending.drop(key, mark)
    }
  }

  private fun settle(id: String, mark: Long) {
    pending.settle(id, mark, now())
    main.postDelayed({ onPending() }, FrameWire.HOME_SETTLE_MS + 50)
  }

  fun confirm(accept: Boolean) {
    val question = store.confirm ?: return
    store.set(Key.CONFIRM, null)
    if (accept) home(question.call.copy(confirm = question.token), question.name)
  }
}
