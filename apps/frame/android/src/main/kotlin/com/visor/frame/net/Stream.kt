package com.visor.frame.net

import com.visor.frame.data.Connection
import com.visor.frame.data.Section
import com.visor.frame.update.UPDATE_EVENT
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToLong
import okhttp3.Response
import okhttp3.sse.EventSource
import okhttp3.sse.EventSourceListener

/** The main thread's timers, or a test's. */
interface Scheduler {
  fun post(run: Runnable)
  fun postDelayed(run: Runnable, ms: Long)
  fun cancel(run: Runnable)
}

private const val FIRST_RETRY_MS = 1000.0
private const val LAST_RETRY_MS = 60_000.0

/** How long to wait before the `attempt`th retry: doubling from a second to a minute, jittered. */
fun retryDelay(attempt: Int, random: () -> Double = Math::random): Long {
  val base = min(LAST_RETRY_MS, FIRST_RETRY_MS * 2.0.pow(min(attempt, 10)))
  return (base * (0.75 + random() * 0.5)).roundToLong()
}

/** Visor's doorbell event, `FRAME_RING_EVENT`. */
private const val RING = "ring"

/** Visor pings by name every 30 s; once it has, this long without a word means the link is dead. */
const val SILENCE_MS = 70_000L

/**
 * How long a connection may take to answer with its headers. The stream reads with no timeout, so
 * without this a connect that stalls before its first byte would wait forever.
 */
const val OPEN_MS = 20_000L

/**
 * The frame's one connection to Visor, `GET /api/frame/stream`. Each event carries a whole section:
 * one whose data is the same as last time, as after a reconnect, is skipped before it's parsed.
 * The rest are read with [parse] on the stream's own thread, in the order they came, and handed
 * over read. When the stream fails it waits, doubling up to a minute, and opens it again. A 401
 * means the frame isn't paired (it keeps trying, so a re-pair from Visor's side brings it back); a
 * refused pin stops until [restart], since retrying won't change Visor's certificate. Every
 * callback lands on [scheduler]'s thread.
 */
class FrameStream<T>(
  private val open: (EventSourceListener) -> EventSource,
  private val scheduler: Scheduler,
  private val now: () -> Long,
  private val parse: (Section, String) -> T,
  private val onSection: (Section, T) -> Unit,
  private val onConnection: (Connection) -> Unit,
  private val random: () -> Double = Math::random,
  /** A doorbell press, `ring`: an event rather than a section, so it's never skipped as a repeat. */
  private val onRing: (String) -> Unit = {},
  /** An update Visor sends this frame, `update`: an event too, heard only while it's connected. */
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

  /** Closes the stream and stops retrying; [start] opens it again. */
  fun stop() {
    stopped = true
    scheduler.cancel(retry)
    close()
  }

  /** Drops the connection and opens a new one now, with the retry delay starting over. */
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
    scheduler.postDelayed(silence, SILENCE_MS)
  }

  private fun opened(current: EventSource) {
    if (current !== source) return
    attempt = 0
    unpaired = false
    // Open: from here only a Visor that has pinged is held to the silence watchdog.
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
    if (type == RING) {
      heard()
      onRing(data)
      return
    }
    if (type == UPDATE_EVENT) {
      heard()
      onUpdate(data)
      return
    }
    val section = type?.let(Section::of) ?: return
    since = now()
    heard()
    if (last[section] == data) return
    last[section] = data
    // Read here only when the stream's thread took it for a repeat that no longer is.
    onSection(section, if (read != null) read.value else parse(section, data))
  }

  /** A section read on the stream's thread: its value may be null, for data that didn't parse. */
  private class Read<V>(val value: V)

  /** Forgets a section's last data, so the next copy is read again even if it's the same. */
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
        unpaired = true
        onConnection(Connection.Unpaired)
      }
      // A revoked frame stays on the pair screen through its retries rather than flashing the photos.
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
