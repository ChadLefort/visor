package com.visor.frame.net

import com.visor.frame.Pin
import com.visor.frame.Trusted
import com.visor.frame.data.Connection
import com.visor.frame.data.HomeCall
import com.visor.frame.data.Section
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okhttp3.tls.HandshakeCertificates
import okhttp3.tls.HeldCertificate
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** The stream's callbacks, run on the test's thread; delays are virtual and run when the test says. */
class TestScheduler : Scheduler {
  val queue = LinkedBlockingQueue<Runnable>()
  val delayed = mutableListOf<Pair<Runnable, Long>>()

  override fun post(run: Runnable) {
    queue.put(run)
  }

  override fun postDelayed(run: Runnable, ms: Long) {
    synchronized(delayed) { delayed += run to ms }
  }

  override fun cancel(run: Runnable) {
    synchronized(delayed) { delayed.removeAll { it.first === run } }
  }

  /** Runs posted callbacks until `done`, or fails after five seconds. */
  fun until(done: () -> Boolean) {
    val end = System.currentTimeMillis() + 5000
    while (!done()) {
      val next = queue.poll(end - System.currentTimeMillis(), TimeUnit.MILLISECONDS) ?: fail("timed out")
      (next as Runnable).run()
    }
  }

  /** Runs every delayed callback now, as if their time came. */
  fun fire() {
    val due = synchronized(delayed) { delayed.toList().also { delayed.clear() } }
    due.forEach { it.first.run() }
  }
}

class MemoryText : TextStore {
  var value: String? = null
  override fun read() = value
  override fun write(value: String?) {
    this.value = value
  }
}

class NetTest {
  private val server = MockWebServer()

  private fun assertJson(expected: String, actual: String) =
    assertTrue("expected $expected, got $actual", org.json.JSONObject(expected).similar(org.json.JSONObject(actual)))

  @After
  fun stop() = server.shutdown()

  private fun origin() = server.url("/").toString().trimEnd('/')

  private fun client(cookies: FrameCookies = FrameCookies(MemoryText())) = VisorHttp.client(origin(), "0".repeat(64), cookies, null)

  @Test
  fun pairsWithTheDeviceModel() {
    repeat(3) { server.enqueue(MockResponse().setBody("""{"id":"frame-1","name":"PF1007L"}""")) }
    val api = VisorApi(origin(), client())
    // The model, trimmed, names the frame; no `name`, which Visor would take over it.
    api.pair("fixture-setup-code-0001", "  PF1007L ")
    assertJson("""{"code":"fixture-setup-code-0001","device":"PF1007L"}""", server.takeRequest().body.readUtf8())
    // At most 60 characters; a blank model is left out.
    api.pair("fixture-setup-code-0001", "M".repeat(80))
    assertJson("""{"code":"fixture-setup-code-0001","device":"${"M".repeat(60)}"}""", server.takeRequest().body.readUtf8())
    api.pair("fixture-setup-code-0001", "   ")
    assertJson("""{"code":"fixture-setup-code-0001"}""", server.takeRequest().body.readUtf8())
  }

  @Test
  fun pairsAndKeepsTheCookieAcrossRestarts() {
    server.enqueue(MockResponse().setBody("""{"id":"frame-1","name":"Frame"}""").addHeader("Set-Cookie", "visor_frame=secret-token; Path=/api/frame; HttpOnly; SameSite=Strict"))
    server.enqueue(MockResponse().setBody("""{"ok":true}"""))
    val text = MemoryText()
    VisorApi(origin(), client(FrameCookies(text))).pair("fixture-setup-code-0001")
    val pair = server.takeRequest()
    assertEquals("/api/frame/pair", pair.path)
    assertJson("""{"code":"fixture-setup-code-0001"}""", pair.body.readUtf8())
    // A new jar over the same storage, as after a restart, still sends the cookie, and only under /api/frame.
    val restarted = FrameCookies(text)
    VisorApi(origin(), client(restarted)).setTodoDone("a b", true)
    val todo = server.takeRequest()
    assertEquals("/api/frame/todos/a%20b", todo.path)
    assertEquals("visor_frame=secret-token", todo.getHeader("Cookie"))
    assertTrue(restarted.loadForRequest("${origin()}/frame/".toHttpUrl()).isEmpty())
    restarted.clear()
    assertNull(text.value)
  }

  @Test
  fun keepsTheCookieWhateverTheFramesClockSaysUntilVisorDeletesIt() {
    val url = "http://127.0.0.1:5180/api/frame/pair".toHttpUrl()
    val text = MemoryText()
    val jar = FrameCookies(text)
    // A frame that booted at 1970 dates a 400-day cookie from then; once NTP sets the clock, that
    // expiry is long past. The jar keeps it anyway, and Visor's 401 says when it's no good.
    val dated = okhttp3.Cookie.parse(url, "visor_frame=secret; Path=/api/frame; HttpOnly; Expires=Mon, 05 Feb 1971 00:00:00 GMT")
      ?: error("unparsed")
    jar.saveFromResponse(url, listOf(dated))
    val stream = "http://127.0.0.1:5180/api/frame/stream".toHttpUrl()
    assertEquals(listOf("secret"), jar.loadForRequest(stream).map { it.value })
    assertEquals(listOf("secret"), FrameCookies(text).loadForRequest(stream).map { it.value })
    assertTrue(jar.loadForRequest(stream).single().httpOnly)
    // Visor deleting it does end it.
    jar.saveFromResponse(url, listOfNotNull(okhttp3.Cookie.parse(url, "visor_frame=gone; Path=/api/frame; Max-Age=0")))
    assertTrue(jar.loadForRequest(stream).isEmpty())
    assertNull(text.value)
  }

  @Test
  fun givesUpOnAStreamThatNeverAnswers() {
    // The server takes the connection and sends nothing, not even headers.
    server.enqueue(MockResponse().setSocketPolicy(okhttp3.mockwebserver.SocketPolicy.NO_RESPONSE))
    val scheduler = TestScheduler()
    val states = mutableListOf<Connection>()
    val stream = FrameStream(VisorApi(origin(), client())::stream, scheduler, { 1000L }, { _, data -> data }, { _, _ -> }, { states += it }, random = { 0.5 })
    stream.start()
    assertEquals(OPEN_MS, scheduler.delayed.single().second)
    scheduler.fire()
    assertEquals(Connection.Offline(null), states.single())
    assertEquals(1000L, scheduler.delayed.single().second)
    stream.stop()
  }

  @Test
  fun sendsVisorsOriginWithEveryRequest() {
    // Visor's LAN sharing refuses a write without an Origin: pairing got a 403 on the real frame.
    server.enqueue(MockResponse().setBody("""{"id":"frame-1","name":"Frame"}"""))
    server.enqueue(MockResponse().setBody("""{"status":"done"}"""))
    val api = VisorApi(origin(), client())
    api.pair("fixture-setup-code-0001")
    api.callHome(HomeCall("light.a", "turn_on"))
    for (request in listOf(server.takeRequest(), server.takeRequest())) {
      assertEquals(origin(), request.getHeader("Origin"))
      assertEquals("same-origin", request.getHeader("Sec-Fetch-Site"))
    }
  }

  @Test
  fun sendsTheAppsVersionWithEveryRequestAndSaysWhatShows() {
    server.enqueue(MockResponse().setBody("""{"ok":true}"""))
    server.enqueue(MockResponse().setBody("""{"ok":true}"""))
    val signer = "c".repeat(64)
    val api = VisorApi(origin(), VisorHttp.client(origin(), "0".repeat(64), FrameCookies(MemoryText()), null, AppBuild("2.0.7", 20007, signer)))
    api.showing("tab-1")
    val showing = server.takeRequest()
    assertEquals("/api/frame/showing", showing.path)
    assertEquals("2.0.7", showing.getHeader("x-visor-frame-app"))
    assertEquals("20007", showing.getHeader("x-visor-frame-build"))
    assertEquals(signer, showing.getHeader("x-visor-frame-signer"))
    assertJson("""{"screen":"tab-1"}""", showing.body.readUtf8())
    // A version, code or signer Visor wouldn't take isn't sent at all.
    val odd = AppBuild("2.0 beta", 0, "C".repeat(64))
    VisorApi(origin(), VisorHttp.client(origin(), "0".repeat(64), FrameCookies(MemoryText()), null, odd)).setTodoDone("a", true)
    val refused = server.takeRequest()
    assertEquals(null, refused.getHeader("x-visor-frame-app"))
    assertEquals(null, refused.getHeader("x-visor-frame-build"))
    assertEquals(null, refused.getHeader("x-visor-frame-signer"))
  }

  @Test
  fun saysWhatShowsOnceItSettles() {
    val scheduler = TestScheduler()
    val sent = mutableListOf<String>()
    var answer = true
    val showing = Showing(scheduler) { screen, done ->
      sent += screen
      done(answer)
    }
    // A run of swipes says only where it stopped.
    showing.show("today")
    showing.show("home")
    showing.show("weather")
    scheduler.fire()
    assertEquals(listOf("weather"), sent)
    // The same screen again says nothing; a new one does.
    showing.show("weather")
    scheduler.fire()
    showing.show("idle")
    scheduler.fire()
    assertEquals(listOf("weather", "idle"), sent)
    // A failed send is tried again at the next change, even to the same screen.
    answer = false
    showing.show("night")
    scheduler.fire()
    answer = true
    showing.show("night")
    scheduler.fire()
    assertEquals(listOf("weather", "idle", "night", "night"), sent)
    // After the stream reconnects, Visor hears it again.
    showing.resend()
    scheduler.fire()
    assertEquals("night", sent.last())
    assertEquals(5, sent.size)
  }

  @Test
  fun answersWithVisorsStatusOrNone() {
    server.enqueue(MockResponse().setResponseCode(400).setBody("""{"error":"Unknown code"}"""))
    val api = VisorApi(origin(), client())
    try {
      api.pair("bad-code-000000000")
      fail("paired with a refused code")
    } catch (e: VisorError) {
      assertEquals(400, e.status)
    }
    server.shutdown()
    try {
      api.doNeed("n", "approve")
      fail("reached a stopped server")
    } catch (e: VisorError) {
      assertNull(e.status)
    }
  }

  @Test
  fun sendsHomeCallsAndReadsTheirAnswers() {
    server.enqueue(MockResponse().setBody("""{"status":"confirm","confirm":"tok","title":"Unlock Front door?","body":"Anyone can open it.","label":"Unlock","extra":1}"""))
    server.enqueue(MockResponse().setBody("""{"status":"done"}"""))
    val api = VisorApi(origin(), client())
    val first = api.callHome(HomeCall("lock.front_door", "unlock"))
    assertEquals(CallResult.Confirm("tok", "Unlock Front door?", "Anyone can open it.", "Unlock"), first)
    assertJson("""{"entity":"lock.front_door","service":"unlock"}""", server.takeRequest().body.readUtf8())
    assertEquals(CallResult.Done, api.callHome(HomeCall("light.a", "turn_on", brightness = 40, confirm = "t")))
    assertJson("""{"entity":"light.a","service":"turn_on","data":{"brightness":40},"confirm":"t"}""", server.takeRequest().body.readUtf8())
  }

  @Test
  fun postsTheBrightnessAndThePhotoChoicesWhole() {
    repeat(3) { server.enqueue(MockResponse().setBody("""{"ok":true}""")) }
    val api = VisorApi(origin(), client())
    api.brightness(com.visor.frame.data.Brightness(40, 5))
    server.takeRequest().let {
      assertEquals("/api/frame/brightness", it.path)
      assertJson("""{"day":40,"night":5}""", it.body.readUtf8())
    }
    api.brightness(com.visor.frame.data.Brightness(null, 8))
    assertJson("""{"night":8}""", server.takeRequest().body.readUtf8())
    api.choosePhotos(com.visor.frame.data.PhotoSource.RECENT, null)
    server.takeRequest().let {
      assertEquals("/api/frame/photo-source", it.path)
      assertJson("""{"source":{"kind":"recent"}}""", it.body.readUtf8())
    }
  }

  @Test
  fun refusesRequestsOffVisorsOrigin() {
    val other = MockWebServer()
    other.start()
    try {
      client().newCall(Request.Builder().url(other.url("/x")).build()).execute()
      fail("left Visor's origin")
    } catch (e: java.io.IOException) {
      assertTrue(e.message.orEmpty().contains("away from Visor"))
    } finally {
      other.shutdown()
    }
    assertEquals(0, other.requestCount)
  }

  @Test
  fun trustsOnlyThePinnedCertificate() {
    val visor = HeldCertificate.Builder().addSubjectAlternativeName("127.0.0.1").build()
    server.useHttps(HandshakeCertificates.Builder().heldCertificate(visor).build().sslSocketFactory(), false)
    server.enqueue(MockResponse().setBody("ok"))
    server.enqueue(MockResponse().setBody("ok"))
    val url = server.url("/api/frame/photos/a")
    val origin = "https://${url.host}:${url.port}"
    val pinned = VisorHttp.client(origin, Pin.fingerprint(visor.certificate.encoded), FrameCookies(MemoryText()), null)
    assertEquals("ok", pinned.newCall(Request.Builder().url(url).build()).execute().body?.string())
    val other = VisorHttp.client(origin, "1".repeat(64), FrameCookies(MemoryText()), null)
    try {
      other.newCall(Request.Builder().url(url).build()).execute()
      fail("trusted a certificate other than the pinned one")
    } catch (e: java.io.IOException) {
      assertTrue(e.isPinMismatch())
    }
  }

  @Test
  fun trustsWhatVisorsAuthoritySignedForItsKeyUnderAnyName() {
    val authority = HeldCertificate.Builder().certificateAuthority(0).build()
    // Like Visor's, it names a .local name and not the address the frame reaches it by.
    val visor = HeldCertificate.Builder().signedBy(authority).addSubjectAlternativeName("visor-cake.local").build()
    server.useHttps(HandshakeCertificates.Builder().heldCertificate(visor).build().sslSocketFactory(), false)
    server.enqueue(MockResponse().setBody("ok"))
    val url = server.url("/api/frame/photos/a")
    val origin = "https://${url.host}:${url.port}"
    val key = Pin.fingerprint(visor.certificate.publicKey.encoded)
    val trusted = VisorHttp.client(origin, "1".repeat(64), FrameCookies(MemoryText()), null) {
      Trusted(listOf(authority.certificate), listOf(key))
    }
    assertEquals("ok", trusted.newCall(Request.Builder().url(url).build()).execute().body?.string())
    // Each request says which authorities the frame trusts, for Visor's Settings, Frame.
    assertEquals(Pin.fingerprint(authority.certificate.encoded), server.takeRequest().getHeader("x-visor-frame-ca"))
    // The same authority's signature on a key Visor doesn't serve with, like a removed member's.
    val otherKey = VisorHttp.client(origin, "1".repeat(64), FrameCookies(MemoryText()), null) {
      Trusted(listOf(authority.certificate), listOf("2".repeat(64)))
    }
    val untrusted = VisorHttp.client(origin, "1".repeat(64), FrameCookies(MemoryText()), null)
    for (client in listOf(otherKey, untrusted)) {
      try {
        client.newCall(Request.Builder().url(url).build()).execute()
        fail("trusted a certificate with neither the pin nor a listed key")
      } catch (e: java.io.IOException) {
        assertTrue(e.isPinMismatch())
      }
    }
  }

  @Test
  fun readsVisorsAuthoritiesAndKeys() {
    server.enqueue(MockResponse().setBody("""{"authorities":["one","two"],"keys":["k"]}"""))
    server.enqueue(MockResponse().setBody("""{"authorities":["one"]}"""))
    server.enqueue(MockResponse().setBody("""{"authorities":"one"}"""))
    val api = VisorApi(origin(), client())
    val handed = api.authorities()
    assertEquals(listOf("one", "two"), handed.authorities)
    assertEquals(listOf("k"), handed.keys)
    assertEquals("/api/frame/authorities", server.takeRequest().path)
    // A Visor from before it named its keys.
    assertNull(api.authorities().keys)
    try {
      api.authorities()
      fail("read an answer that isn't a list")
    } catch (e: VisorError) {
      assertEquals(200, e.status)
    }
  }

  private fun sse(vararg events: Pair<String, String>) = MockResponse()
    .setHeader("Content-Type", "text/event-stream")
    .setBody(events.joinToString("") { (name, data) -> "event: $name\ndata: $data\n\n" })

  @Test
  fun streamsSectionsSkipsRepeatsAndReconnects() {
    val responses = LinkedBlockingQueue(listOf(
      sse("today" to "{\"a\":1}", "ping" to "{}", "home" to "{\"b\":1}", "today" to "{\"a\":1}", "theme" to "{\"c\":1}", "mystery" to "{}"),
      sse("today" to "{\"a\":1}", "today" to "{\"a\":2}"),
    ))
    server.dispatcher = object : Dispatcher() {
      override fun dispatch(request: RecordedRequest) = responses.poll() ?: MockResponse().setResponseCode(401)
    }
    val scheduler = TestScheduler()
    val sections = mutableListOf<Pair<Section, String>>()
    val states = mutableListOf<Connection>()
    val api = VisorApi(origin(), client())
    // Each section is read on the stream's own thread, and a repeat isn't read at all.
    val reads = java.util.Collections.synchronizedList(mutableListOf<Pair<String, Boolean>>())
    val test = Thread.currentThread()
    val read = { _: Section, data: String -> data.also { reads += it to (Thread.currentThread() === test) } }
    val stream = FrameStream(api::stream, scheduler, { 1000L }, read, { s, d -> sections += s to d }, { states += it }, random = { 0.5 })
    stream.start()
    scheduler.until { states.any { it is Connection.Offline } }
    assertEquals(listOf(Section.TODAY to "{\"a\":1}", Section.HOME to "{\"b\":1}", Section.THEME to "{\"c\":1}"), sections)
    assertTrue(reads.none { it.second })
    val firstReads = reads.size
    assertEquals(Connection.Live(null), states.first())
    // The server ended the stream: offline, with what came last, then a retry after a second.
    assertEquals(Connection.Offline(1000L), states.last())
    assertEquals(1000L, scheduler.delayed.single().second)
    scheduler.fire()
    scheduler.until { states.count { it is Connection.Offline } == 2 }
    assertEquals(Section.TODAY to "{\"a\":2}", sections.last())
    assertEquals(4, sections.size)
    // The reconnect's first copy of today was the same as before, so only the new one was read.
    assertEquals(listOf("{\"a\":2}"), reads.drop(firstReads).map { it.first })
    assertTrue(reads.none { it.second })
    // A revoked frame: 401 is unpaired, and it keeps trying, doubling from the last good connection.
    scheduler.fire()
    scheduler.until { states.last() == Connection.Unpaired }
    assertEquals(2000L, scheduler.delayed.single().second)
    stream.stop()
    assertTrue(scheduler.delayed.isEmpty())
  }

  @Test
  fun handsEveryDoorbellRingOverEvenTheSameOneTwice() {
    server.enqueue(sse("ring" to "{\"camera\":\"camera.door\"}", "today" to "{\"a\":1}", "ring" to "{\"camera\":\"camera.door\"}"))
    val scheduler = TestScheduler()
    val rings = mutableListOf<String>()
    val sections = mutableListOf<Section>()
    val states = mutableListOf<Connection>()
    val stream = FrameStream(
      VisorApi(origin(), client())::stream, scheduler, { 1000L }, { _, data -> data }, { section, _ -> sections += section }, { states += it },
      random = { 0.5 }, onRing = { rings += it },
    )
    stream.start()
    scheduler.until { states.any { it is Connection.Offline } }
    // A ring is an event, not a section: a repeat is a new press.
    assertEquals(listOf("{\"camera\":\"camera.door\"}", "{\"camera\":\"camera.door\"}"), rings)
    assertEquals(listOf(Section.TODAY), sections)
    stream.stop()
  }

  @Test
  fun handsAnUpdateOverAsAnEventAndFetchesTheApkWithTheFramesOwnCookie() {
    val update = """{"versionCode":7,"versionName":"0.0.7","size":3,"sha256":"${"a".repeat(64)}","reinstall":false}"""
    server.enqueue(sse("update" to update, "today" to "{\"a\":1}"))
    val scheduler = TestScheduler()
    val updates = mutableListOf<String>()
    val states = mutableListOf<Connection>()
    val cookies = FrameCookies(MemoryText())
    val stream = FrameStream(
      VisorApi(origin(), client(cookies))::stream, scheduler, { 1000L }, { _, data -> data }, { _, _ -> }, { states += it },
      random = { 0.5 }, onUpdate = { updates += it },
    )
    stream.start()
    scheduler.until { states.any { it is Connection.Offline } }
    assertEquals(listOf(update), updates)
    stream.stop()
    server.takeRequest()

    // The download and the reports go to Visor's update routes, on the same client as everything else.
    server.enqueue(MockResponse().setHeader("Content-Type", "application/vnd.android.package-archive").setBody("apk"))
    server.enqueue(MockResponse().setBody("""{"ok":true}"""))
    server.enqueue(MockResponse().setResponseCode(404).setBody("""{"error":"none"}"""))
    val api = VisorApi(origin(), client(cookies))
    assertEquals("apk", api.updateApk().use { it.string() })
    assertEquals("/api/frame/update/apk", server.takeRequest().path)
    api.reportUpdate(7, "failed", "x".repeat(300))
    val report = server.takeRequest()
    assertEquals("/api/frame/update", report.path)
    assertJson("""{"versionCode":7,"state":"failed","reason":"${"x".repeat(200)}"}""", report.body.readUtf8())
    try {
      api.updateApk()
      fail("A missing APK is Visor's refusal")
    } catch (e: VisorError) {
      assertEquals(404, e.status)
    }
  }

  @Test
  fun retriesDoubleToAMinuteWithJitter() {
    assertEquals(1000L, retryDelay(0) { 0.5 })
    assertEquals(750L, retryDelay(0) { 0.0 })
    assertEquals(8000L, retryDelay(3) { 0.5 })
    assertEquals(60_000L, retryDelay(20) { 0.5 })
  }
}
