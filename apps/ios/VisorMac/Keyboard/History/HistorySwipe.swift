import AppKit
import Observation
import SwiftUI
import VisorKit
import WebKit

@MainActor
final class HistorySwipe {
  static let shared = HistorySwipe()

  private struct WeakStage {
    weak var view: HistorySwipeStageView?
  }

  private struct Step {
    let pane: PaneID
    let currentKey: HistorySnapshotKey
    let destinationKey: HistorySnapshotKey
    let nextSubDepth: Int
    let commit: () -> Void
  }

  private struct ActiveGesture {
    let stage: HistorySwipeStageView
    let direction: HistoryDirection
    let step: Step?
    var rawTranslation: CGFloat = 0
    var velocity = HistorySwipeVelocity()
    var arm = HistorySwipeArm()
  }

  var commands: KeyCommands?
  private var monitor: Any?
  private var stages: [PaneID: WeakStage] = [:]
  private var watchedPanes: Set<PaneID> = []
  private var pageSubDepth: [PaneID: Int] = [:]
  private var suppressLeaveCapture = false

  private var deciding = false
  private var pendingX: CGFloat = 0
  private var pendingY: CGFloat = 0
  private var swallowingMomentum = false
  private var held: [NSEvent] = []
  private var gesture: ActiveGesture?
  private var sidePress: Int?

  private init() {}

  func start() {
    guard monitor == nil else { return }

    monitor = NSEvent.addLocalMonitorForEvents(matching: [.scrollWheel, .swipe, .otherMouseDown, .otherMouseUp]) {
      [weak self] event in
      MainActor.assumeIsolated { self?.passes(event) ?? true } ? event : nil
    }
  }

  /// Whether a stage shows over a pane, which only a gesture or its animation in flight should leave.
  var covering: Bool { stages.values.contains { $0.view.map { !$0.isHidden } == true } }

  func register(_ stage: HistorySwipeStageView, for pane: PaneID) {
    stages[pane] = WeakStage(view: stage)

    if !watchedPanes.contains(pane) { watchNavigation(for: pane) }
  }

  func unregister(_ stage: HistorySwipeStageView, for pane: PaneID) {
    if stages[pane]?.view === stage || stages[pane]?.view == nil {
      stages[pane] = nil
      watchedPanes.remove(pane)

      if PaneStore.shared.models[pane] == nil {
        HistorySnapshotCache.shared.removeAll(for: pane)
        pageSubDepth[pane] = nil
      }
    }
  }

  func navigate(_ direction: HistoryDirection, app: AppModel) {
    play(direction, in: PaneStore.shared.active, app: app)
  }

  private func play(_ direction: HistoryDirection, in model: PaneModel, app: AppModel) {
    if let stage = stages[model.id]?.view { stage.finishPendingCommitIfNeeded() }

    guard let step = resolveStep(for: model, direction: direction, app: app) else { return }

    guard let stage = stages[model.id]?.view, stage.stageWidth >= 8, let currentSnap = stage.captureSnapshot() else {
      runCommit(step)

      return
    }

    HistorySnapshotCache.shared.store(currentSnap, for: step.currentKey)

    let destination = HistorySnapshotCache.shared.snapshot(for: step.destinationKey, isDark: stage.isDarkAppearance)

    stage.playTriggered(
      direction: direction, current: currentSnap, destination: destination, reduceMotion: reduceMotion
    ) { [weak self] in
      self?.runCommit(step)
    }
  }

  private func passes(_ event: NSEvent) -> Bool {
    switch event.type {
    case .scrollWheel:
      return scrolled(event)
    case .swipe:
      if let target = activeTarget(for: event, requireInsideStage: false) {
        play(event.deltaX > 0 ? .back : .forward, in: target.model, app: PaneStore.shared.app)
      }

      return true
    // oxlint-disable-next-line visor/comments -- WKWebView steps its own history on the side buttons
    // Both halves of the press are kept from the view under the pointer, so a web view (the editor, a site) doesn't
    // also step its own history.
    // oxlint-disable-next-line visor/comments -- AppKit numbers a mouse's side buttons 3 and 4
    case .otherMouseDown where [3, 4].contains(event.buttonNumber):
      guard let target = activeTarget(for: event, requireInsideStage: false) else { return true }

      sidePress = event.buttonNumber
      play(event.buttonNumber == 3 ? .back : .forward, in: target.model, app: PaneStore.shared.app)

      return false
    case .otherMouseUp where event.buttonNumber == sidePress:
      sidePress = nil

      return false
    default:
      return true
    }
  }

  private func scrolled(_ event: NSEvent) -> Bool {
    if !event.momentumPhase.isEmpty {
      guard swallowingMomentum else { return true }

      if event.momentumPhase == .ended || event.momentumPhase == .cancelled { swallowingMomentum = false }

      return false
    }

    guard event.hasPreciseScrollingDeltas else { return true }

    if event.phase == .began {
      swallowingMomentum = false

      if gesture != nil { finishGesture(at: event.timestamp, cancelled: true) }

      deciding = true
      pendingX = 0
      pendingY = 0
      held = []
    }

    if gesture != nil { return handleActiveScroll(event) }

    guard deciding else { return true }

    if event.phase == .ended || event.phase == .cancelled {
      deciding = false
      pendingX = 0
      pendingY = 0

      return handBack()
    }

    guard event.phase == .began || event.phase == .changed else { return true }

    pendingX += event.scrollingDeltaX
    pendingY += event.scrollingDeltaY

    let lean = HistorySwipePhysics.lean(x: pendingX, y: pendingY)

    // oxlint-disable-next-line visor/comments -- NSScrollView takes the rest of a gesture to its own thread once it begins
    // Responsive scrolling keeps the rest of a gesture from the event monitor once a scroll view has its first
    // events, so the transcript gets none until the gesture has picked a direction, then all of them in order.
    guard lean != .undecided else {
      held.append(event)

      return false
    }

    deciding = false

    guard lean == .across, NSEvent.isSwipeTrackingFromScrollEventsEnabled else { return handBack() }

    let direction: HistoryDirection = pendingX > 0 ? .back : .forward

    guard let target = activeTarget(for: event, requireInsideStage: true),
      !scrollsAcross(at: target.location, in: target.window, back: direction == .back)
    else { return handBack() }

    let starts = !beginGesture(
      target: (target.model, target.stage), direction: direction, initialDeltaX: pendingX, timestamp: event.timestamp)

    if starts { held = [] }

    return starts ? false : handBack()
  }

  private func handBack() -> Bool {
    let events = held

    held = []

    for event in events { event.window?.sendEvent(event) }

    return true
  }

  private func beginGesture(
    target: (model: PaneModel, stage: HistorySwipeStageView), direction: HistoryDirection,
    initialDeltaX: CGFloat, timestamp: TimeInterval
  ) -> Bool {
    let app = PaneStore.shared.app

    target.stage.finishPendingCommitIfNeeded()

    guard target.stage.stageWidth >= 8, let currentSnap = target.stage.captureSnapshot() else { return true }

    let step = resolveStep(for: target.model, direction: direction, app: app)
    var destination: HistorySnapshot?

    if let step {
      HistorySnapshotCache.shared.store(currentSnap, for: step.currentKey)
      destination = HistorySnapshotCache.shared.snapshot(
        for: step.destinationKey, isDark: target.stage.isDarkAppearance)
    }

    var active = ActiveGesture(stage: target.stage, direction: direction, step: step)

    active.rawTranslation = initialDeltaX
    active.velocity.record(delta: initialDeltaX, at: timestamp)

    let fired = active.arm.update(
      travel: initialDeltaX * direction.sign, width: target.stage.stageWidth, canNavigate: step != nil)

    if fired { Haptics.levelChange() }

    target.stage.beginInteractive(
      direction: direction, current: currentSnap, destination: destination, hasDestination: step != nil,
      reduceMotion: reduceMotion)
    target.stage.updateInteractive(rawTranslation: initialDeltaX, armed: active.arm.armed, hapticFired: fired)
    gesture = active

    return false
  }

  private func handleActiveScroll(_ event: NSEvent) -> Bool {
    guard var active = gesture else { return true }

    switch event.phase {
    case .changed:
      active.rawTranslation += event.scrollingDeltaX
      active.velocity.record(delta: event.scrollingDeltaX, at: event.timestamp)

      // oxlint-disable-next-line visor/comments -- a Force Touch trackpad only clicks while a finger rests on it
      let fired = active.arm.update(
        travel: active.rawTranslation * active.direction.sign, width: active.stage.stageWidth,
        canNavigate: active.step != nil)

      if fired { Haptics.levelChange() }

      active.stage.updateInteractive(
        rawTranslation: active.rawTranslation, armed: active.arm.armed, hapticFired: fired)
      gesture = active

      return false
    case .ended, .cancelled:
      finishGesture(at: event.timestamp, cancelled: event.phase == .cancelled)

      return false
    default:
      return false
    }
  }

  private func finishGesture(at timestamp: TimeInterval, cancelled: Bool) {
    guard let active = gesture else { return }

    gesture = nil
    swallowingMomentum = true

    let velocity = cancelled ? 0 : active.velocity.velocity(at: timestamp)
    let commit =
      !cancelled
      && HistorySwipePhysics.shouldCommit(
        rawTranslation: active.rawTranslation, velocity: velocity, direction: active.direction,
        width: active.stage.stageWidth, canNavigate: active.step != nil)

    active.stage.finishInteractive(commit: commit, velocity: velocity) { [weak self] in
      if let step = active.step { self?.runCommit(step) }
    }
  }

  private func resolveStep(for model: PaneModel, direction: HistoryDirection, app: AppModel) -> Step? {
    let pane = model.id
    let currentSpot = model.history.current ?? currentSpotOf(model, app: app)
    let subDepth = pageSubDepth[pane] ?? 0

    if let page = model.values.pageHistory {
      if direction == .back, page.canGoBack {
        let fromDepth = max(subDepth, 1)
        let toDepth = fromDepth - 1
        let destKey = HistorySnapshotKey(
          pane: pane, kind: toDepth == 0 ? .spot(currentSpot) : .pageSub(currentSpot, toDepth))

        return Step(
          pane: pane, currentKey: HistorySnapshotKey(pane: pane, kind: .pageSub(currentSpot, fromDepth)),
          destinationKey: destKey, nextSubDepth: toDepth, commit: page.back)
      }

      if direction == .forward, page.canGoForward {
        let toDepth = subDepth + 1
        let fromKey = HistorySnapshotKey(
          pane: pane, kind: subDepth == 0 ? .spot(currentSpot) : .pageSub(currentSpot, subDepth))

        return Step(
          pane: pane, currentKey: fromKey,
          destinationKey: HistorySnapshotKey(pane: pane, kind: .pageSub(currentSpot, toDepth)),
          nextSubDepth: toDepth, commit: page.forward)
      }
    }

    let history = model.history

    if direction == .back, let target = history.back.last {
      return Step(
        pane: pane, currentKey: HistorySnapshotKey(pane: pane, kind: .spot(currentSpot)),
        destinationKey: HistorySnapshotKey(pane: pane, kind: .spot(target)), nextSubDepth: 0
      ) {
        history.goBack(app)
      }
    }

    if direction == .forward, let target = history.forward.last {
      return Step(
        pane: pane, currentKey: HistorySnapshotKey(pane: pane, kind: .spot(currentSpot)),
        destinationKey: HistorySnapshotKey(pane: pane, kind: .spot(target)), nextSubDepth: 0
      ) {
        history.goForward(app)
      }
    }

    return nil
  }

  private func runCommit(_ step: Step) {
    suppressLeaveCapture = true
    pageSubDepth[step.pane] = step.nextSubDepth

    var transaction = Transaction()

    transaction.disablesAnimations = true
    transaction.animation = nil
    withTransaction(transaction) { step.commit() }
    suppressLeaveCapture = false
  }

  private func watchNavigation(for pane: PaneID) {
    guard stages[pane]?.view != nil, let model = PaneStore.shared.models[pane] else {
      watchedPanes.remove(pane)

      return
    }

    watchedPanes.insert(pane)

    let navigation = model.navigation

    // oxlint-disable-next-line visor/comments -- Observation invokes onChange synchronously in willSet before SwiftUI renders the new page
    withObservationTracking {
      _ = navigation.tab
      _ = navigation.paths
    } onChange: { [weak self] in
      if Thread.isMainThread {
        MainActor.assumeIsolated { self?.willLeaveSpot(in: pane) }
      } else {
        Task { @MainActor in self?.willLeaveSpot(in: pane) }
      }
    }
  }

  private func willLeaveSpot(in pane: PaneID) {
    if !suppressLeaveCapture, let stage = stages[pane]?.view, let model = PaneStore.shared.models[pane] {
      if stage.isAnimatingOrActive {
        stage.cancelImmediately()
      } else if model.isPage, let snap = stage.captureSnapshot() {
        let spot = model.history.current ?? currentSpotOf(model, app: PaneStore.shared.app)

        HistorySnapshotCache.shared.store(snap, for: HistorySnapshotKey(pane: pane, kind: .spot(spot)))
      }

      pageSubDepth[pane] = 0
    }

    Task { @MainActor [weak self] in
      self?.watchNavigation(for: pane)
    }
  }

  private func currentSpotOf(_ model: PaneModel, app: AppModel) -> History.Spot {
    let place = model.navigation.shown(among: app.tabs)

    return History.Spot(place: place, path: model.navigation.paths[place] ?? [])
  }

  private func activeTarget(
    for event: NSEvent, requireInsideStage: Bool
  ) -> (model: PaneModel, stage: HistorySwipeStageView, window: NSWindow, location: NSPoint)? {
    guard let resolved = resolveWindow(for: event) else { return nil }

    let window = resolved.window
    let location = resolved.location

    guard PaneWindows.shared.holdsPanes(window), window.attachedSheet == nil,
      let commands, !commands.app.paletteOpen, !commands.keyboard.guideOpen, !PaneMap.shared.open,
      !PictureLightbox.shared.isOpen, commands.app.compose == nil
    else { return nil }

    let model: PaneModel

    if let paneWindow = window as? PaneWindow, let floating = PaneStore.shared.models[paneWindow.pane] {
      model = floating
    } else if let hovered = pane(under: location, in: window) {
      model = hovered
    } else {
      model = PaneStore.shared.active
    }

    guard let stage = stages[model.id]?.view, stage.window === window else { return nil }

    if requireInsideStage {
      guard stage.containsWindowPoint(location) else { return nil }
    } else if let height = window.contentView?.bounds.height {
      let flipped = CGPoint(x: location.x, y: height - location.y)
      let area = PaneStore.shared.area

      if !area.isEmpty, !(window is PaneWindow), !area.contains(flipped) { return nil }
    }

    return (model, stage, window, location)
  }

  private func pane(under location: NSPoint, in window: NSWindow) -> PaneModel? {
    let hovered = stages.first { _, stage in
      guard let view = stage.view, view.window === window, !view.isHiddenOrHasHiddenAncestor else { return false }

      return view.containsWindowPoint(location)
    }

    return hovered.flatMap { PaneStore.shared.models[$0.key] }
  }

  private var reduceMotion: Bool {
    #if DEBUG
      if UserDefaults.standard.bool(forKey: "historySwipeReduceMotion") { return true }
    #endif

    return DeskMotion.still
  }

  private func resolveWindow(for event: NSEvent) -> (window: NSWindow, location: NSPoint)? {
    if let window = event.window { return (window, event.locationInWindow) }

    #if DEBUG
      // oxlint-disable-next-line visor/comments -- postToPid scroll events arrive with window == nil when the real pointer is elsewhere
      guard CaptureFrame.size != nil, let cgPoint = event.cgEvent?.location, let primary = NSScreen.screens.first else {
        return nil
      }

      let screenPoint = NSPoint(x: cgPoint.x, y: primary.frame.height - cgPoint.y)

      guard
        let window = NSApp.windows.first(where: {
          $0.isVisible && PaneWindows.shared.holdsPanes($0) && $0.frame.contains(screenPoint)
        })
      else {
        return nil
      }

      return (window, window.convertPoint(fromScreen: screenPoint))
    #else
      return nil
    #endif
  }

  // oxlint-disable-next-line visor/comments -- Safari scrolls sideways content to its edge before it swipes
  /// Whether the content under the pointer would scroll sideways in the swipe's direction, which it then does
  /// first, the way Safari lets a wide table or code block scroll before the page swipes.
  private func scrollsAcross(at location: NSPoint, in window: NSWindow, back: Bool) -> Bool {
    guard let content = window.contentView else { return true }

    var view = content.hitTest(content.convert(location, from: nil))

    while let next = view {
      // oxlint-disable-next-line visor/comments -- WebKit, Chromium and terminal views scroll inside themselves
      // A web page's or a terminal's own scrolling is out of AppKit's sight, and a site keeps its own history swipe.
      // Chromium's page view and the terminal take text input themselves, unlike a text view.
      if next is WKWebView || (next is any NSTextInputClient && !(next is NSText)) { return true }

      if let scroller = next as? NSScrollView, Self.scrolls(scroller, back: back) { return true }

      view = next.superview
    }

    return false
  }

  private static func scrolls(_ scroller: NSScrollView, back: Bool) -> Bool {
    guard scroller.accessibilityIdentifier() != "transcript", let document = scroller.documentView else { return false }

    let clip = scroller.contentView
    let shown = clip.bounds
    let insets = clip.contentInsets
    let width = document.frame.width

    guard width > shown.width - insets.left - insets.right + 4 else { return false }

    return back ? shown.minX > -insets.left + 0.5 : shown.maxX < width + insets.right - 0.5
  }
}

extension View {
  func followsHistorySwipe(pane: PaneID) -> some View {
    overlay {
      HistorySwipeStageViewRepresentable(pane: pane)
        .ignoresSafeArea()
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
  }

  func followsDockedHistorySwipe() -> some View {
    overlay {
      if !PaneStore.shared.chrome {
        GeometryReader { proxy in
          let origin = proxy.frame(in: .global).origin
          let area = PaneStore.shared.area.offsetBy(dx: -origin.x, dy: -origin.y)
          let leading = area.width > 0 ? max(0, area.minX) : 0
          let width = max(0, proxy.size.width - leading)

          HistorySwipeStageViewRepresentable(pane: PaneStore.shared.docked.id)
            .frame(width: width, height: proxy.size.height)
            .offset(x: leading, y: 0)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
        .ignoresSafeArea()
        .allowsHitTesting(false)
        .accessibilityHidden(true)
      }
    }
  }
}
