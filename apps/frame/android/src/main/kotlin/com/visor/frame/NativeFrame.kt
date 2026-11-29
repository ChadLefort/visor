package com.visor.frame

import android.app.Activity
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.view.View
import android.widget.FrameLayout
import com.visor.frame.camera.CameraWebHost
import com.visor.frame.camera.RingGate
import com.visor.frame.camera.RingScreen
import com.visor.frame.data.Connection
import com.visor.frame.data.Key
import com.visor.frame.data.Pairing
import com.visor.frame.data.Phase
import com.visor.frame.data.Section
import com.visor.frame.data.Sections
import com.visor.frame.data.Store
import com.visor.frame.logic.Formats
import com.visor.frame.logic.IdleAfter
import com.visor.frame.logic.IdleFade
import com.visor.frame.logic.Quick
import com.visor.frame.logic.Schedule
import com.visor.frame.logic.ShowTimer
import com.visor.frame.logic.ShowTimes
import com.visor.frame.logic.VoiceGate
import com.visor.frame.net.AppBuild
import com.visor.frame.net.FrameCookies
import com.visor.frame.net.FrameStream
import com.visor.frame.net.Scheduler
import com.visor.frame.net.Showing
import com.visor.frame.net.VisorApi
import com.visor.frame.net.VisorError
import com.visor.frame.net.VisorHttp
import com.visor.frame.net.retryDelay
import com.visor.frame.theme.Tokens
import com.visor.frame.ui.ActiveScreen
import com.visor.frame.ui.CameraCard
import com.visor.frame.ui.CameraHosts
import com.visor.frame.ui.IdleScreen
import com.visor.frame.ui.MessageView
import com.visor.frame.ui.QuickHost
import com.visor.frame.ui.Screen
import com.visor.frame.ui.Slideshow
import com.visor.frame.ui.CardDeps
import com.visor.frame.ui.Fades
import com.visor.frame.ui.logWhenDrawn
import com.visor.frame.ui.onLayer
import com.visor.frame.ui.Ui
import com.visor.frame.ui.UpdateCard
import com.visor.frame.ui.VoiceScreen
import com.visor.frame.ui.visorHostOf
import com.visor.frame.update.UpdateStep
import com.visor.frame.update.Updater
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import java.io.File
import java.io.IOException
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.Executors

/** [backlight] sets the screen's level in whole percent (1..100), or null for the system default. */
class NativeFrame(
  private val activity: Activity,
  private val origin: String?,
  private val pin: String?,
  private val cookies: FrameCookies,
  private val backlight: (Int?) -> Unit,
) {
  private val prefs = Prefs(activity)
  private val main = Handler(Looper.getMainLooper())
  private val io = Executors.newFixedThreadPool(2)
  private val photoIo = Executors.newSingleThreadExecutor()
  private val ui = Ui(activity)
  val store = Store()
  private val formats = Formats(is24 = android.text.format.DateFormat.is24HourFormat(activity))
  private val build = appBuild(activity)
  private val api: VisorApi? = if (origin != null && pin != null) {
    VisorApi(origin, VisorHttp.shared(origin, pin, cookies, File(activity.cacheDir, "visor"), build, prefs::trusted))
  } else null
  private val actions: Actions? = api?.let { Actions(it, store, io) }
  private val gate = VoiceGate()
  private val timer = ShowTimer(SystemClock::uptimeMillis)

  val root: FrameLayout = ui.layer()
  private val idle: IdleScreen = IdleScreen(ui, store, formats, { wake() }, { slideshow.swipe(it) })
  private val slideshow: Slideshow = Slideshow(idle.photos, { api }, photoIo, { store.layout.fill }, { ui.tokens["bg"] }, { store.layout.panel.blur })

  private var screensUi = ui
  private var fill = false
  private var blur = 0
  private var active: ActiveScreen? = null
  private val voice = VoiceScreen(ui, { gate.close(store.voice); renderVoice() }, ::reducedMotion) { store.layout.panel }
  private val message = MessageView(ui) { reload() }
  private val rings = RingGate()
  private val ringScreen = RingScreen(ui) {
    rings.dismiss()
    renderRing()
  }

  private val cameras: CameraWebHost? =
    if (origin != null && pin != null) CameraWebHost(activity, origin, pin, cookies, prefs::trusted) else null
  private var showingActive = false
  private var started = false
  private var pairCode: String? = null
  private var pairing: String? = null
  private var pairAttempt = 0
  private var nextReload = Schedule.nextReload(System.currentTimeMillis(), formats)
  private var nightHours = false

  private val scheduler = object : Scheduler {
    override fun post(run: Runnable) {
      main.post(run)
    }

    override fun postDelayed(run: Runnable, ms: Long) {
      main.postDelayed(run, ms)
    }

    override fun cancel(run: Runnable) = main.removeCallbacks(run)
  }

  private val stream: FrameStream<Any?>? = api?.let { client ->
    FrameStream(
      open = client::stream,
      scheduler = scheduler,
      now = System::currentTimeMillis,
      parse = Sections::parse,
      onSection = ::receive,
      onConnection = {
        store.set(Key.CONNECTION, it)
        // Visor keeps what a frame shows only while its stream is open: say it again on each.
        if (it is Connection.Live) showing?.resend()
      },
      onRing = ::ringHeard,
      onUpdate = ::updateHeard,
    )
  }

  private var updater: Updater? = null
  private var updateCard: UpdateCard? = null
  val updateText: String? get() = updateCard?.takeIf { it.showing }?.text

  private fun updateHeard(data: String) {
    val client = api ?: return
    val current = updater ?: Updater(activity, client, ::showUpdate).also { updater = it }
    current.offer(data)
  }

  private fun showUpdate(step: UpdateStep?) {
    val card = updateCard ?: UpdateCard(ui, ::openSecurity).also {
      root.addView(it.view, FrameLayout.LayoutParams(-1, -1))
      updateCard = it
    }
    card.show(step)
  }

  /** Android's Security settings, where Android 6 keeps Unknown sources, or Settings itself. */
  private fun openSecurity() {
    for (action in listOf(Settings.ACTION_SECURITY_SETTINGS, Settings.ACTION_SETTINGS)) {
      try {
        activity.startActivity(Intent(action))
        return
      } catch (e: RuntimeException) {
        // No such screen on this frame; try the next.
      }
    }
  }

  private val showing: Showing? = api?.let { client ->
    Showing(scheduler) { screen, done ->
      io.execute {
        val ok = try {
          client.showing(screen)
          true
        } catch (e: IOException) {
          false
        }
        main.post { done(ok) }
      }
    }
  }

  @Suppress("DEPRECATION")
  private fun appBuild(activity: Activity): AppBuild? = try {
    val info = activity.packageManager.getPackageInfo(activity.packageName, android.content.pm.PackageManager.GET_SIGNATURES)
    AppBuild(info.versionName, info.versionCode, info.signatures?.firstOrNull()?.let { Pin.fingerprint(it.toByteArray()) })
  } catch (e: android.content.pm.PackageManager.NameNotFoundException) {
    null
  }

  private fun reportShowing() {
    val screen = when {
      voice.view.visibility == View.VISIBLE -> "voice"
      showingActive -> active?.screen?.tab ?: store.screens.firstOrNull()?.id ?: "idle"
      idle.dark -> "night"
      else -> "idle"
    }
    showing?.show(screen)
  }

  private val minute = Runnable { tick() }
  private val goIdle = Runnable { sleep() }
  private val idleWaitEnd = Runnable { fadeToIdle() }
  private val lingerEnd = Runnable { renderVoice() }
  private val ringEnd = Runnable { renderRing() }
  private val noticeEnd = Runnable { active?.renderNotice(System.currentTimeMillis()) }
  private val buildActive = Runnable {
    activeScreen()
    main.post(buildAhead)
  }
  private val buildAhead = Runnable { buildNextTab() }
  private val pairRetry = Runnable { pairCode?.let(::pair) }
  private val awakeEnd = Runnable {
    if (!Quick.awake(store.awake, System.currentTimeMillis())) store.set(Key.AWAKE, null) else followAwake()
  }

  private var idleTimes: ShowTimes? = null
  private var idleSeen = false

  private val quickHost = object : QuickHost {
    override val visorHost = visorHostOf(origin)
    override val appVersion = build?.version

    override fun nightNow() {
      store.set(Key.NIGHT_NOW, true)
      sleep()
    }

    override fun reload() = activity.recreate()
  }

  private val clockChanged = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      if (intent.action == Intent.ACTION_TIMEZONE_CHANGED) TimeZone.setDefault(null)
      followClock()
      tick()
    }
  }

  init {
    root.addView(idle.view, FrameLayout.LayoutParams(-1, -1))
    root.addView(ringScreen.view, FrameLayout.LayoutParams(-1, -1))
    root.addView(voice.view, FrameLayout.LayoutParams(-1, -1))
    cameras?.ringSlot = ringScreen.slot
    CameraHosts.host = cameras
    root.addView(message.view, FrameLayout.LayoutParams(-1, -1))
    root.clipChildren = false
    actions?.onPending = { renderCards() }
    store.set(Key.PAUSED, prefs.paused)
    slideshow.paused = store.paused
    subscribe()
    placeIdle(System.currentTimeMillis())
    renderAll()
  }

  private fun subscribe() {
    store.subscribe(Key.TODAY) { renderToday() }
    store.subscribe(Key.HOME) {
      // Until Visor sends a layout, Home's cards are the pinned entities, so they follow the section.
      if (!store.layout.sent) active?.relayout(System.currentTimeMillis())
      renderCards()
    }
    store.subscribe(Key.VOICE) {
      gate.update(store.voice, System.currentTimeMillis())
      renderVoice()
      renderRing()
    }
    store.subscribe(Key.PHOTOS) { store.photos?.let { slideshow.album(it.ids, it.seconds, it.order, it.focus) } }
    store.subscribe(Key.NIGHT) { renderNight() }
    store.subscribe(Key.NIGHT_NOW) { renderNight() }
    store.subscribe(Key.BRIGHTNESS) {
      applyBacklight()
      renderQuick()
    }
    store.subscribe(Key.PREVIEW) { applyBacklight() }
    store.subscribe(Key.AWAKE) {
      followAwake()
      // Stay awake holds off the photos; once it ends the owner's wait starts again from now, at
      // night too, rather than the night clock at once.
      touched()
      renderNight()
      renderQuick()
    }
    store.subscribe(Key.PAUSED) {
      prefs.paused = store.paused
      slideshow.paused = store.paused
      renderQuick()
    }
    store.subscribe(Key.THEME) {
      ui.applyTheme(root, Tokens.of(store.theme))
      // Colors chosen while rendering (a lock's warning, a lit bulb, the voice at night) come back.
      renderAll()
      if (showingActive) renderActive()
      voice.repaint()
    }
    store.subscribe(Key.WEATHER) { renderCards() }
    store.subscribe(Key.HISTORY) { renderCards() }
    store.subscribe(Key.CAMERAS) { renderCards() }
    store.subscribe(Key.SERVERS) { renderCards() }
    store.subscribe(Key.LAYOUT) {
      relayout()
      // The docked voice panel follows the cards' opacity.
      voice.repaint()
    }
    store.subscribe(Key.CONNECTION) {
      renderConnection()
      renderQuick()
    }
    store.subscribe(Key.PAIRING) { renderConnection() }
    store.subscribe(Key.NOTICE) {
      active?.renderNotice(System.currentTimeMillis())
      main.removeCallbacks(noticeEnd)
      main.postDelayed(noticeEnd, Store.NOTICE_MS + 50)
    }
    store.subscribe(Key.CONFIRM) { active?.renderConfirm(showingActive) ?: actions?.confirm(false) }
  }

  private fun receive(section: Section, parsed: Any?) {
    if (parsed == null) {
      Log.w(MainActivity.TAG, "Dropped a ${section.wire} section that doesn't match the contract")
      // Clear cached payload so a rejected section is not suppressed on later events.
      stream?.forget(section)
      return
    }
    store.set(Store.keyOf(section), parsed)
    // The quick controls show their own choice at once, and go back to Visor's if it's refused.
    if (section == Section.BRIGHTNESS) store.streamedBrightness = store.brightness
  }

  fun start() {
    if (started) return
    started = true
    activity.registerReceiver(clockChanged, IntentFilter().apply {
      addAction(Intent.ACTION_TIMEZONE_CHANGED)
      addAction(Intent.ACTION_TIME_CHANGED)
    })
    followClock()
    stream?.start()
    pairCode?.let(::pair)
    tick()
    if (!showingActive && !idle.dark && !ringScreen.shown) slideshow.start()
    if (showingActive) {
      touched()
      active?.visible(true)
    }
    renderVoice()
    renderRing()
    followAwake()
    main.postDelayed(buildActive, ACTIVE_BUILD_MS)
  }

  private fun followClock() {
    val is24 = android.text.format.DateFormat.is24HourFormat(activity)
    if (formats.update(TimeZone.getDefault(), Locale.getDefault(), is24)) {
      nextReload = Schedule.nextReload(System.currentTimeMillis(), formats)
      renderAll()
      if (showingActive) renderActive()
    }
  }

  fun stop() {
    if (!started) return
    started = false
    activity.unregisterReceiver(clockChanged)
    stream?.stop()
    settleFades()
    slideshow.stop()
    voice.stop()
    active?.visible(false)
    cameras?.stop()
    main.removeCallbacks(ringEnd)
    main.removeCallbacks(minute)
    cancelIdle()
    main.removeCallbacks(buildActive)
    main.removeCallbacks(buildAhead)
    main.removeCallbacks(pairRetry)
    main.removeCallbacks(awakeEnd)
  }

  fun destroy() {
    stop()
    updater?.stop()
    if (CameraHosts.host === cameras) CameraHosts.host = null
    voice.stop()
    main.removeCallbacksAndMessages(null)
    io.shutdownNow()
    photoIo.shutdownNow()
  }

  fun reload() {
    store.set(Key.PAIRING, store.pairing.takeUnless { it == Pairing.FAILED })
    stream?.restart()
    renderConnection()
  }

  /** Retries because Wi-Fi may come up late after boot. */
  fun pair(code: String) {
    val client = api ?: return
    pairCode = code
    if (pairing == code) return
    pairing = code
    store.set(Key.PAIRING, Pairing.PENDING)
    main.removeCallbacks(pairRetry)
    io.execute {
      val outcome = try {
        client.pair(code, "${Build.MANUFACTURER} ${Build.MODEL}")
        PAIRED
      } catch (e: VisorError) {
        e.status ?: NO_ANSWER
      }
      main.post { paired(code, outcome) }
    }
  }

  private fun paired(code: String, status: Int) {
    pairing = null
    if (code != pairCode) return
    when {
      status == PAIRED -> {
        Log.i(MainActivity.TAG, "Paired with Visor")
        pairCode = null
        pairAttempt = 0
        store.set(Key.PAIRING, null)
        stream?.restart()
      }
      status in 400..499 && status != 429 -> {
        Log.w(MainActivity.TAG, "Visor refused the setup code ($status)")
        pairCode = null
        store.set(Key.PAIRING, Pairing.FAILED)
      }
      else -> if (started) main.postDelayed(pairRetry, retryDelay(pairAttempt++))
    }
  }

  /** Rebuild views on scale change because sizes are baked at view creation rather than bitmap-scaled. */
  private fun relayout() {
    val now = System.currentTimeMillis()
    val layout = store.layout
    // A new `idleAfter` counts at once, from now.
    touched()
    val scaled = ui.scaled(layout.scale)
    if (scaled.scale != screensUi.scale) {
      screensUi = scaled
      val old = active
      if (old != null) {
        val screen = old.screen
        settleFades()
        root.removeView(old.view)
        active = null
        val rebuilt = activeScreen()
        if (showingActive && rebuilt != null) {
          rebuilt.show(screen)
          rebuilt.view.visibility = View.VISIBLE
          renderActive()
        }
      }
    }
    active?.relayout(now)
    if (!showingActive) main.post(buildAhead)
    placeIdle(now)
    renderAll()
    if (layout.fill != fill || layout.panel.blur != blur) {
      fill = layout.fill
      blur = layout.panel.blur
      slideshow.redraw()
    }
  }

  val photo: Pair<Int, Int> get() = slideshow.showing
  val photosRunning: Boolean get() = slideshow.running
  val photoDue: Boolean get() = slideshow.nextDue
  val homeCalls: Int get() = actions?.calling ?: 0
  var idleAt: Long? = null
    private set

  fun touched() {
    if (!showingActive) return
    cancelIdle()
    val now = System.currentTimeMillis()
    if (Quick.awake(store.awake, now)) return
    val night = Schedule.isNight(formats.minuteOfDay(now), store.night)
    IdleAfter.delayMs(store.layout.idleAfter, night)?.let {
      idleAt = now + it
      main.postDelayed(goIdle, it)
    }
  }

  fun tapped(at: Long) = timer.tapped(at)

  private fun cancelIdle() {
    main.removeCallbacks(goIdle)
    idleAt = null
  }

  private fun followAwake() {
    main.removeCallbacks(awakeEnd)
    val until = store.awake ?: return
    if (started) main.postDelayed(awakeEnd, maxOf(0L, until - System.currentTimeMillis()) + 50)
  }

  private fun applyBacklight() {
    val dark = idle.dark && !showingActive && !ringScreen.shown
    backlight(Quick.level(store.brightness, dark, store.preview))
  }

  private fun renderQuick() {
    active?.quick?.render(System.currentTimeMillis())
  }

  private fun activeScreen(): ActiveScreen? {
    val current = active
    if (current != null || actions == null) return current
    return ActiveScreen(screensUi, store, formats, actions, quickHost, timer) { sleep() }.also {
      active = it
      it.onShown = ::reportShowing
      // Hidden but laid out, as the photos are under the dashboard, so a tap finds it ready.
      it.view.visibility = View.INVISIBLE
      // Under the photos as they come back, where it casts no shadow.
      it.view.outlineProvider = null
      root.addView(it.view, 1, FrameLayout.LayoutParams(-1, -1))
    }
  }

  /** Pre-build dashboard tabs one per main-loop turn while idle so the first tap is instant. */
  private fun buildNextTab() {
    if (!started || showingActive) return
    if (active?.buildAhead(System.currentTimeMillis()) == true) main.post(buildAhead)
  }

  private fun wake() {
    val times = timer.begin()
    val screen = activeScreen() ?: return
    showingActive = true
    store.set(Key.NIGHT_NOW, null)
    stopWaitingForIdle()
    screen.showTab(screen.tabs().first(), times = times)
    renderActive(cards = false)
    fadeIn(screen.view)
    screen.visible(true)
    applyBacklight()
    renderVoice()
    touched()
    times?.bound()
  }

  private fun sleep() {
    if (!showingActive) return
    val times = timer.beginAnyway()
    showingActive = false
    // Said once the photos are back, after the screen settles.
    main.post(::reportShowing)
    cancelIdle()
    actions?.leaveDashboard()
    active?.quick?.close()
    renderAll()
    main.post(buildAhead)
    if (started && !idle.dark && !ringScreen.shown) slideshow.start()
    renderVoice()
    comeToIdle(times)
  }

  private fun fadeIn(view: View) {
    val photos = idle.view
    val coming = if (photos.visibility == View.VISIBLE) photos.alpha else 1f
    photos.animate().cancel()
    photos.alpha = 1f
    view.animate().cancel()
    view.translationZ = 0f
    view.visibility = View.VISIBLE
    view.alpha = IdleFade.turned(coming)
    val ms = IdleFade.left(view.alpha, Fades.WAKE_MS)
    if (ms == 0L || !Fades.on(activity)) {
      view.alpha = 1f
      dashboardWhole()
      return
    }
    view.animate().alpha(1f).setDuration(ms).onLayer(view).withEndAction(::dashboardWhole).start()
  }

  private fun dashboardWhole() {
    idle.view.visibility = View.INVISIBLE
    slideshow.rest()
  }

  private fun comeToIdle(times: ShowTimes) {
    val dashboard = active?.view
    val photos = idle.view
    val coming = dashboard?.takeIf { it.visibility == View.VISIBLE }?.alpha ?: 0f
    dashboard?.let {
      it.animate().cancel()
      it.alpha = 1f
      // Under the photos, which sit under the dashboard otherwise.
      it.translationZ = -1f
    }
    photos.animate().cancel()
    photos.alpha = IdleFade.turned(coming)
    photos.visibility = View.VISIBLE
    idleTimes = times
    main.postDelayed(idleWaitEnd, Fades.IDLE_WAIT_MS)
    slideshow.whenReady(::fadeToIdle)
  }

  private fun fadeToIdle() {
    val times = idleTimes ?: return
    stopWaitingForIdle()
    times.name = "idle"
    times.first = !idleSeen
    idleSeen = true
    times.built()
    val photos = idle.view
    val ms = IdleFade.left(photos.alpha, Fades.IDLE_MS)
    if (ms == 0L || !Fades.on(activity)) {
      idleWhole()
    } else {
      photos.animate().alpha(1f).setDuration(ms).onLayer(photos).withEndAction(::idleWhole).start()
    }
    times.bound()
    logWhenDrawn(photos, times)
  }

  private fun stopWaitingForIdle() {
    idleTimes = null
    main.removeCallbacks(idleWaitEnd)
    slideshow.whenReady(null)
  }

  private fun idleWhole() {
    idle.view.alpha = 1f
    val dashboard = active ?: return
    dashboard.view.visibility = View.INVISIBLE
    dashboard.view.translationZ = 0f
    dashboard.visible(false)
  }

  private fun settleFades() {
    stopWaitingForIdle()
    val dashboard = active?.view ?: return
    dashboard.animate().cancel()
    idle.view.animate().cancel()
    dashboard.alpha = 1f
    when {
      showingActive -> if (idle.view.visibility == View.VISIBLE) dashboardWhole()
      dashboard.visibility == View.VISIBLE -> idleWhole()
    }
  }

  private fun tick() {
    val now = System.currentTimeMillis()
    renderNight()
    renderClocks(now)
    if (now >= nextReload) {
      nextReload = Schedule.nextReload(now, formats)
      // Once a day, a fresh connection: every section again, whatever a week of retries missed.
      if (store.connection is Connection.Live) stream?.restart()
    }
    main.removeCallbacks(minute)
    if (started) main.postDelayed(minute, MINUTE - now % MINUTE + 50)
  }

  private fun renderClocks(now: Long) {
    if (showingActive) {
      val screen = active
      screen?.renderHeader(now)
      screen?.current()?.render(now)
    } else {
      idle.render(now)
    }
  }

  private fun renderAll() {
    val now = System.currentTimeMillis()
    renderNight()
    renderConnection()
    idle.render(now)
  }

  private fun renderActive(cards: Boolean = true) {
    val screen = active ?: return
    val now = System.currentTimeMillis()
    screen.renderHeader(now)
    if (cards) screen.current()?.render(now)
    screen.renderNotice(now)
    screen.renderConfirm(true)
  }

  private fun renderToday() {
    val now = System.currentTimeMillis()
    if (showingActive) {
      active?.renderHeader(now)
      active?.current()?.render(now)
    } else {
      idle.render(now)
    }
  }

  private fun renderCards() {
    if (!showingActive) return
    active?.current()?.render(System.currentTimeMillis())
  }

  private fun placeIdle(now: Long) {
    val actions = actions ?: return
    idle.place(CardDeps(screensUi, store, formats, actions, store.layout.panel) {}, store.layout.idle, now)
  }

  private fun renderNight() {
    val now = System.currentTimeMillis()
    val hours = Schedule.isNight(formats.minuteOfDay(now), store.night)
    val began = hours && !nightHours
    nightHours = hours
    val dark = Quick.nightClock(hours, store.awake, now, store.nightNow)
    if (idle.setDark(dark)) {
      // Night hours win over the owner's choice, Never too: the night clock comes as they begin, but
      // not as Stay awake ends in them.
      if (IdleAfter.nightWins(showingActive, dark && began)) sleep()
      if (dark) slideshow.stop() else if (started && !showingActive && !ringScreen.shown) slideshow.start()
      idle.render(now)
      renderVoice()
      reportShowing()
    }
    applyBacklight()
  }

  private fun renderConnection() {
    val connection = store.connection
    when {
      origin == null || pin == null -> message.show(
        "Pair this frame with Visor",
        "In Visor, open Settings, Frame and make a setup code. Then run the command it shows from a computer connected to this frame:",
        MessageView.pairCommand(activity.packageName),
      )
      store.pairing == Pairing.FAILED -> message.show(
        "Pair this frame from Visor, Settings, Frame",
        "This setup code didn't work. Make a new one in Visor, Settings, Frame, and set up the frame with it.",
        MessageView.pairCommand(activity.packageName),
      )
      connection is Connection.CertificateChanged -> message.show(
        "Visor's certificate changed",
        "This frame doesn't trust the certificate Visor presented. Pair it again from Visor, Settings, Frame, or try again if Visor's certificate is back.",
        FrameSetup.pageUrl(origin),
        canRetry = true,
      )
      connection is Connection.Unpaired && store.pairing != Pairing.PENDING -> message.show(
        "Pair this frame from Visor, Settings, Frame",
        "Visor doesn't know this frame anymore. Make a setup code in Visor, Settings, Frame, and run the command it shows:",
        MessageView.pairCommand(activity.packageName),
      )
      else -> message.hide()
    }
    val now = System.currentTimeMillis()
    if (showingActive) active?.renderHeader(now) else idle.render(now)
  }

  private fun renderVoice() {
    val now = System.currentTimeMillis()
    val current = store.voice
    val shown = current != null && gate.shown(current, now)
    voice.show(if (shown) current else null, showingActive, idle.dark && !showingActive, gate.phaseStart)
    // Off screen, no loop: start() shows it again.
    if (!started) voice.stop()
    idle.widgetsAside(shown && !showingActive, voice.overPhotos)
    main.removeCallbacks(lingerEnd)
    gate.lingersUntil(current)?.let { until -> if (until > now) main.postDelayed(lingerEnd, until - now + 20) }
    reportShowing()
  }

  private fun ringHeard(data: String) {
    val camera = RingGate.parse(data) ?: return
    rings.heard(camera, System.currentTimeMillis())
    renderRing()
  }

  private fun renderRing() {
    val now = System.currentTimeMillis()
    val voiceActive = store.voice?.phase.let { it != null && it != Phase.IDLE }
    val camera = if (started) rings.showing(now, voiceActive) else null
    val was = ringScreen.shown
    main.removeCallbacks(ringEnd)
    rings.endsAt(now)?.let { main.postDelayed(ringEnd, it - now + 20) }
    if (camera != null) {
      val card = store.layout.tabs.flatMap { it.cards }.firstOrNull { it.kind == "camera" && it.entity == camera }
      ringScreen.show(card?.title ?: CameraCard.cameraName(camera), card?.icon ?: "video")
      cameras?.ring(camera)
      // Pause slideshow under the doorbell camera, which saturates the frame's CPU cores.
      slideshow.stop()
      applyBacklight()
      return
    }
    ringScreen.hide()
    cameras?.ring(null)
    if (!was) return
    if (started && !showingActive && !idle.dark) slideshow.start()
    applyBacklight()
  }

  private fun reducedMotion() =
    Settings.Global.getFloat(activity.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f

  companion object {
    private const val MINUTE = 60_000L
    private const val PAIRED = -1
    private const val NO_ANSWER = 0

    /** The dashboard is built this long after the first photo, off the cold start's path. */
    private const val ACTIVE_BUILD_MS = 2_000L
  }
}
