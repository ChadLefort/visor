package com.visor.frame.net

import android.os.Handler
import com.visor.frame.data.Connection
import com.visor.frame.data.Section
import com.visor.frame.generated.FrameWire
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToLong
import okhttp3.Response
import okhttp3.sse.EventSource
import okhttp3.sse.EventSourceListener

interface Scheduler {
  fun post(run: Runnable)
  fun postDelayed(run: Runnable, ms: Long)
  fun cancel(run: Runnable)
}

class HandlerScheduler(private val handler: Handler) : Scheduler {
  override fun post(run: Runnable) {
    handler.post(run)
  }

  override fun postDelayed(run: Runnable, ms: Long) {
    handler.postDelayed(run, ms)
  }

  override fun cancel(run: Runnable) = handler.removeCallbacks(run)
}

fun retryDelay(attempt: Int, random: () -> Double = Math::random): Long {
  val base = min(FrameWire.STREAM_LAST_RETRY_MS.toDouble(), FrameWire.STREAM_FIRST_RETRY_MS * 2.0.pow(min(attempt, 10)))
  return (base * (0.75 + random() * 0.5)).roundToLong()
}

/**
 * How long a connection may take to answer with its headers. The stream reads with no timeout, so
 * without this a connect that stalls before its first byte would wait forever.
 */
const val OPEN_MS = 20_000L

class FrameStream<T>(
  private val open: (EventSourceListener) -> EventSource,
  private val scheduler: Scheduler,
  private val now: () -> Long,
  private val parse: (Section, String) -> T,
  private val onSection: (Section, T) -> Unit,
  private val onConnection: (Connection) -> Unit,
  private val random: () -> Double = Math::random,
  private val onRing: (String) -> Unit = {},
  private val onUpdate: (String) -> Unit = {},
) {
  // Written on the scheduler's thread; the stream's thread reads it to skip parsing a repeat.
  private val last = ConcurrentHashMap<Section, String>()
  private var source: EventSource? = null
  private var attempt = 0
  private var since: Long? = null
  private var pinged = false
  private var stopped = true
  private var unpaired = false

  private val retry = Runnable { connect() }
  private val silence = Runnable { source?.let { failed(it, null, null) } }

  fun start() {
    if (!stopped) return
    stopped = false
    connect()
  }

  fun stop() {
    stopped = true
    scheduler.cancel(retry)
    close()
  }

  fun restart() {
    stop()
    attempt = 0
    start()
  }

  private fun close() {
    scheduler.cancel(silence)
    source?.cancel()
    source = null
  }

  private fun connect() {
    if (stopped) return
    val listener = Listener()
    listener.source = open(listener)
    source = listener.source
    scheduler.cancel(silence)
    scheduler.postDelayed(silence, OPEN_MS)
  }

  private fun heard() {
    if (!pinged) return
    scheduler.cancel(silence)
    scheduler.postDelayed(silence, FrameWire.STREAM_SILENCE_MS)
  }

  private fun opened(current: EventSource) {
    if (current !== source) return
    attempt = 0
    unpaired = false
    scheduler.cancel(silence)
    heard()
    onConnection(Connection.Live(since))
  }

  private fun received(current: EventSource, type: String?, data: String, read: Read<T>?) {
    if (current !== source) return
    if (type == "ping") {
      pinged = true
      heard()
      return
    }
    if (type == FrameWire.RING_EVENT) {
      heard()
      onRing(data)
      return
    }
    if (type == FrameWire.UPDATE_EVENT) {
      heard()
      onUpdate(data)
      return
    }
    val section = type?.let(Section::of) ?: return
    since = now()
    heard()
    if (last[section] == data) return
    last[section] = data
    onSection(section, if (read != null) read.value else parse(section, data))
  }

  private class Read<V>(val value: V)

  fun forget(section: Section) {
    last.remove(section)
  }

  private fun failed(current: EventSource, error: Throwable?, status: Int?) {
    if (current !== source || stopped) return
    close()
    when {
      error?.isPinMismatch() == true -> {
        stopped = true
        onConnection(Connection.CertificateChanged)
        return
      }
      status == 401 -> {
        // Keep retrying so a re-pair from Visor's side brings the frame back.
        unpaired = true
        onConnection(Connection.Unpaired)
      }
      !unpaired -> onConnection(Connection.Offline(since))
    }
    scheduler.postDelayed(retry, retryDelay(attempt++, random))
  }

  private inner class Listener : EventSourceListener() {
    var source: EventSource? = null

    private fun on(run: (EventSource) -> Unit) {
      scheduler.post { source?.let(run) }
    }

    override fun onOpen(eventSource: EventSource, response: Response) = on { opened(it) }

    override fun onEvent(eventSource: EventSource, id: String?, type: String?, data: String) {
      // On the stream's thread, one event after another, so they keep their order.
      val section = type?.let(Section::of)
      val read = if (section != null && last[section] != data) Read(parse(section, data)) else null
      on { received(it, type, data, read) }
    }

    override fun onClosed(eventSource: EventSource) = on { failed(it, null, null) }

    override fun onFailure(eventSource: EventSource, t: Throwable?, response: Response?) {
      val status = response?.code
      response?.close()
      on { failed(it, t, status) }
    }
  }
}
