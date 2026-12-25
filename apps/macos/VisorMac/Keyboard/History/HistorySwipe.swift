import AppKit
import Observation
import SwiftUI
import VisorKit

@MainActor
final class HistorySwipe {
  static let shared = HistorySwipe()

  private struct WeakStage {
    weak var view: HistorySwipeStageView?
  }

  private struct Step {
    let pane: PaneID
    let currentKey: HistorySnapshotKey?
    let destinationKey: HistorySnapshotKey?
    let commit: () -> Void
  }

  private struct Travel {
    var x: CGFloat = 0
    var velocity = HistorySwipeVelocity()

    mutating func add(_ event: NSEvent, _ delta: CGFloat) {
      x += delta
      velocity.record(delta: delta, at: event.timestamp)
    }
  }

  // oxlint-disable-next-line visor/comments -- Chromium asks its page about a scroll before anything else gets it
  /// A swipe over a web page. The page has it until Chromium or the page itself says it left the swipe alone, and
  /// from then on it is the app's until the fingers lift. Without a picture, the page shows the step itself, under
  /// an arrow.
  private struct Offer {
    let id = UUID()
    let step: Step?
    let stage: HistorySwipeStageView
    let direction: HistoryDirection
    let picture: Task<HistorySnapshot?, Never>?
    var travel: Travel
    var taken = false
    var ended: NSEvent?
  }

  private struct Waiting {
    let id = UUID()
    let step: Step
  }

  private struct ActiveGesture {
    let stage: HistorySwipeStageView
    let direction: HistoryDirection
    let step: Step?
    let overPage: Bool
    var travel: Travel
    var arm = HistorySwipeArm()
  }

  private var app: AppModel?
  private var monitor: Any?
  private var stages: [PaneID: WeakStage] = [:]
  private var watchedPanes: Set<PaneID> = []
  private var resting: [PaneID: Task<Void, Never>] = [:]
  private var stepping = false

  private var deciding = false
  private var pendingX: CGFloat = 0
  private var pendingY: CGFloat = 0
  private var swallowingMomentum = false
  private var held: [NSEvent] = []
  private var gesture: ActiveGesture?
  private var offer: Offer?
  private var waiting: Waiting?
  private var sidePress: Int?

  private init() {}

  func start(_ app: AppModel) {
    self.app = app

    guard monitor == nil else { return }

    CEFRuntime.shared.onSwipeSpent = { [weak self] in self?.pageLeft($0) }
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
      resting.removeValue(forKey: pane)?.cancel()

      if PaneStore.shared.models[pane] == nil { HistorySnapshotCache.shared.removeAll(for: pane) }
    }
  }

  func navigate(_ direction: HistoryDirection) {
    play(direction, in: PaneStore.shared.active)
  }

  private func play(_ direction: HistoryDirection, in model: PaneModel) {
    finishWaiting()
    stages[model.id]?.view?.finishPendingCommitIfNeeded()

    guard let step = resolveStep(for: model, direction: direction) else { return }

    let stage = stages[step.pane]?.view

    stage?.finishPendingCommitIfNeeded()

    guard step.destinationKey != nil, let stage, stage.stageWidth >= 8 else { return runCommit(step) }

    guard let web = webPage(in: step.pane, on: stage) else {
      return play(step, direction, on: stage, from: stage.captureSnapshot())
    }

    let next = Waiting(step: step)

    waiting = next
    Task {
      let picture = await stage.captureSnapshot(with: web)

      guard waiting?.id == next.id else { return }

      waiting = nil
      play(step, direction, on: stage, from: picture)
    }
  }

  private func play(
    _ step: Step, _ direction: HistoryDirection, on stage: HistorySwipeStageView, from current: HistorySnapshot?
  ) {
    guard let current else { return runCommit(step) }

    stage.playTriggered(
      direction: direction, current: current, destination: pictures(for: step, leaving: current, on: stage),
      reduceMotion: reduceMotion
    ) { [weak self] in
      self?.runCommit(step)
    }
  }

  private func finishWaiting() {
    guard let step = waiting?.step else { return }

    waiting = nil
    runCommit(step)
  }

  private func pictures(
    for step: Step, leaving current: HistorySnapshot, on stage: HistorySwipeStageView
  ) -> HistorySnapshot? {
    if let key = step.currentKey { HistorySnapshotCache.shared.store(current, for: key) }

    return step.destinationKey.flatMap {
      HistorySnapshotCache.shared.snapshot(for: $0, isDark: stage.isDarkAppearance)
    }
  }

  private func webPage(in pane: PaneID, on stage: HistorySwipeStageView) -> NSView? {
    guard let web = PaneStore.shared.models[pane]?.values.pageHistory?.web, web.window === stage.window,
      !web.isHiddenOrHasHiddenAncestor
    else { return nil }

    return web
  }

  private func passes(_ event: NSEvent) -> Bool {
    switch event.type {
    case .scrollWheel:
      if Self.endsScroll(event), let window = event.window, PaneWindows.shared.holdsPanes(window),
        let model = pane(under: event.locationInWindow, in: window)
      {
        pictureAtRest(of: model.id)
      }

      return scrolled(event)
    case .swipe:
      if let target = activeTarget(for: event, requireInsideStage: false) {
        play(event.deltaX > 0 ? .back : .forward, in: target.model)
      }

      return true
    // oxlint-disable-next-line visor/comments -- WKWebView steps its own history on the side buttons
    // Both halves of the press are kept from the view under the pointer, so a web view (the editor, a site) doesn't
    // also step its own history.
    // oxlint-disable-next-line visor/comments -- AppKit numbers a mouse's side buttons 3 and 4
    case .otherMouseDown where [3, 4].contains(event.buttonNumber):
      guard let target = activeTarget(for: event, requireInsideStage: false) else { return true }

      sidePress = event.buttonNumber
      play(event.buttonNumber == 3 ? .back : .forward, in: target.model)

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

      withdraw()

      deciding = true
      pendingX = 0
      pendingY = 0
      held = []
    }

    if gesture != nil { return handleActiveScroll(event) }

    if offer != nil { return handleOfferedScroll(event) }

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

    guard let target = activeTarget(for: event, requireInsideStage: true) else { return handBack() }

    var travel = Travel()

    travel.add(event, pendingX)

    if let web = webPage(in: target.model.id, on: target.stage), target.hit?.isDescendant(of: web) == true {
      makeOffer(target, web: web, direction: direction, travel: travel)

      return handBack()
    }

    guard !target.scrollsAcross(back: direction == .back) else { return handBack() }

    finishWaiting()

    let step = resolveStep(for: target.model, direction: direction)
    let stage = step.flatMap { stages[$0.pane]?.view } ?? target.stage

    stage.finishPendingCommitIfNeeded()

    let withinWeb = target.model.values.pageHistory?.stepsWeb(direction) == true
    let current = withinWeb ? nil : stage.captureSnapshot()

    guard stage.stageWidth >= 8, withinWeb || current != nil else { return handBack() }

    held = []
    beginGesture(step, on: stage, direction: direction, travel: travel, from: current, overPage: false)

    return false
  }

  // oxlint-disable-next-line visor/comments -- Chromium answers a few events into the gesture
  /// The picture of the page is taken while the page is still being asked, so the stage has it when the swipe comes.
  private func makeOffer(_ target: HistorySwipeTarget, web: NSView, direction: HistoryDirection, travel: Travel) {
    guard let page = target.model.values.pageHistory else { return }

    let withinWeb = page.stepsWeb(direction)

    // oxlint-disable-next-line visor/comments -- Chromium steps its own history on a swipe
    guard !withinWeb || page.scrolls != nil else { return }

    finishWaiting()

    let step = resolveStep(for: target.model, direction: direction)
    let stage = step.flatMap { stages[$0.pane]?.view } ?? target.stage

    stage.finishPendingCommitIfNeeded()

    guard stage.stageWidth >= 8 else { return }

    let own = stage === target.stage ? web : webPage(in: stage.pane, on: stage)

    let next = Offer(
      step: step, stage: stage, direction: direction,
      picture: withinWeb ? nil : Task { await stage.captureSnapshot(with: own) }, travel: travel)

    offer = next

    guard let scrolls = page.scrolls else { return }

    let point = web.convert(target.location, from: nil)

    Task {
      if await !scrolls(direction, point), offer?.id == next.id { pageLeft(direction) }
    }
  }

  private func pageLeft(_ direction: HistoryDirection) {
    guard let current = offer, !current.taken, current.direction == direction else { return }

    offer?.taken = true
    Task {
      let picture = await current.picture?.value

      guard let taken = offer, taken.id == current.id else { return }

      offer = nil

      guard current.picture == nil || picture != nil else { return }

      beginGesture(
        taken.step, on: taken.stage, direction: taken.direction, travel: taken.travel, from: picture, overPage: true)

      if let ended = taken.ended { finishGesture(at: ended.timestamp, cancelled: ended.phase == .cancelled) }
    }
  }

  private func handleOfferedScroll(_ event: NSEvent) -> Bool {
    guard let taken = offer?.taken else { return true }

    switch event.phase {
    case .changed:
      offer?.travel.add(event, event.scrollingDeltaX)

      return !taken
    case .ended, .cancelled:
      if taken {
        offer?.ended = event
        swallowingMomentum = true
      } else {
        withdraw()
      }

      return true
    default:
      return true
    }
  }

  private func withdraw() {
    offer?.picture?.cancel()
    offer = nil
  }

  private func handBack() -> Bool {
    let events = held

    held = []

    for event in events { event.window?.sendEvent(event) }

    return true
  }

  private func beginGesture(
    _ step: Step?, on stage: HistorySwipeStageView, direction: HistoryDirection, travel: Travel,
    from current: HistorySnapshot?, overPage: Bool
  ) {
    var active = ActiveGesture(stage: stage, direction: direction, step: step, overPage: overPage, travel: travel)
    let fired = active.arm.update(
      travel: travel.x * direction.sign, width: stage.stageWidth, canNavigate: step != nil)

    if fired { Haptics.levelChange() }

    gesture = active

    if let current {
      stage.beginInteractive(
        direction: direction, current: current,
        destination: step.flatMap { pictures(for: $0, leaving: current, on: stage) },
        hasDestination: step != nil, reduceMotion: reduceMotion)
    } else {
      stage.beginArrow(direction: direction, reduceMotion: reduceMotion)
    }

    stage.updateInteractive(rawTranslation: travel.x, armed: active.arm.armed, hapticFired: fired)
  }

  private func handleActiveScroll(_ event: NSEvent) -> Bool {
    guard var active = gesture else { return true }

    switch event.phase {
    case .changed:
      active.travel.add(event, event.scrollingDeltaX)

      // oxlint-disable-next-line visor/comments -- a Force Touch trackpad only clicks while a finger rests on it
      let fired = active.arm.update(
        travel: active.travel.x * active.direction.sign, width: active.stage.stageWidth,
        canNavigate: active.step != nil)

      if fired { Haptics.levelChange() }

      active.stage.updateInteractive(
        rawTranslation: active.travel.x, armed: active.arm.armed, hapticFired: fired)

      gesture = active

      return false
    case .ended, .cancelled:
      finishGesture(at: event.timestamp, cancelled: event.phase == .cancelled)

      // oxlint-disable-next-line visor/comments -- Chromium keeps a scroll open until it sees its end
      // A page that saw the gesture begin has to see it end too.
      return active.overPage
    default:
      return false
    }
  }

  private func finishGesture(at timestamp: TimeInterval, cancelled: Bool) {
    guard let active = gesture else { return }

    gesture = nil
    swallowingMomentum = true

    let velocity = cancelled ? 0 : active.travel.velocity.velocity(at: timestamp)
    let commit =
      !cancelled
      && HistorySwipePhysics.shouldCommit(
        rawTranslation: active.travel.x, velocity: velocity, direction: active.direction,
        width: active.stage.stageWidth, canNavigate: active.step != nil)

    active.stage.finishInteractive(commit: commit, velocity: velocity) { [weak self] in
      if let step = active.step { self?.runCommit(step) }
    }
  }

  private func resolveStep(for model: PaneModel, direction: HistoryDirection) -> Step? {
    guard let (pane, move) = PaneStore.shared.step(direction, from: model) else { return nil }

    return Step(
      pane: pane.id, currentKey: move.pictures.map { HistorySnapshotKey(pane: pane.id, kind: $0.from) },
      destinationKey: move.pictures.map { HistorySnapshotKey(pane: pane.id, kind: $0.to) }, commit: move.take)
  }

  private func runCommit(_ step: Step) {
    stepping = true

    var transaction = Transaction()

    transaction.disablesAnimations = true
    transaction.animation = nil
    withTransaction(transaction) { step.commit() }
    stepping = false
  }

  private func watchNavigation(for pane: PaneID) {
    guard stages[pane]?.view != nil, let model = PaneStore.shared.models[pane] else {
      watchedPanes.remove(pane)

      return
    }

    watchedPanes.insert(pane)

    model.navigation.leaving = { [weak self] in self?.willLeaveSpot(in: pane) }
    pictureAtRest(of: pane)
  }

  private func willLeaveSpot(in pane: PaneID) {
    resting.removeValue(forKey: pane)?.cancel()

    if !stepping, let stage = stages[pane]?.view, let model = PaneStore.shared.models[pane] {
      if stage.isAnimatingOrActive {
        stage.cancelImmediately()
      } else if model.isPage, webPage(in: pane, on: stage) != nil {
        // oxlint-disable-next-line visor/comments -- the window server takes a picture only asynchronously
        // A web page's picture would come after the page has left, so its older one goes too.
        HistorySnapshotCache.shared.remove(spotKey(of: model))
      }
    }

    Task { @MainActor [weak self] in
      self?.watchNavigation(for: pane)
    }
  }

  private func activeTarget(for event: NSEvent, requireInsideStage: Bool) -> HistorySwipeTarget? {
    guard let window = event.window else { return nil }

    let location = event.locationInWindow

    guard PaneWindows.shared.holdsPanes(window), window.attachedSheet == nil,
      let app, !app.paletteOpen, !CodeFinderState.shared.isOpen, !Keyboard.shared.guideOpen,
      !PaneMap.shared.open, !PictureLightbox.shared.isOpen, app.compose == nil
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

    return HistorySwipeTarget(model: model, stage: stage, window: window, location: location)
  }

  private func pane(under location: NSPoint, in window: NSWindow) -> PaneModel? {
    let hovered = stages.first { _, stage in
      guard let view = stage.view, view.window === window, view.superview?.isHiddenOrHasHiddenAncestor == false else {
        return false
      }

      return view.containsWindowPoint(location)
    }

    return hovered.flatMap { PaneStore.shared.models[$0.key] }
  }

  private var reduceMotion: Bool { DeskMotion.still }
}

extension HistorySwipe {
  fileprivate static func endsScroll(_ event: NSEvent) -> Bool {
    event.phase == .ended || event.momentumPhase == .ended || (event.phase.isEmpty && event.momentumPhase.isEmpty)
  }

  // oxlint-disable-next-line visor/comments -- AppKit's cacheDisplay draws on the main thread
  /// Draws a page for the swipe back to it once it rests. Drawn as the page leaves, the picture would hold every click.
  fileprivate func pictureAtRest(of pane: PaneID) {
    resting[pane]?.cancel()
    resting[pane] = Task { [weak self] in
      await MainThreadQuiet.wait()

      if !Task.isCancelled { self?.takePicture(of: pane) }
    }
  }

  fileprivate func takePicture(of pane: PaneID) {
    guard let stage = stages[pane]?.view, !stage.isAnimatingOrActive, let model = PaneStore.shared.models[pane],
      model.isPage, webPage(in: pane, on: stage) == nil
    else { return }

    // oxlint-disable-next-line visor/comments -- Core Animation sends nested transactions to the screen only with the outermost one
    // The picture hides layers while it's drawn, which must never reach the screen on a page being looked at.
    CATransaction.begin()

    defer { CATransaction.commit() }

    if let picture = stage.captureSnapshot() { HistorySnapshotCache.shared.store(picture, for: spotKey(of: model)) }
  }

  fileprivate func spotKey(of model: PaneModel) -> HistorySnapshotKey {
    let spot = model.history.current ?? model.navigation.spot(among: PaneStore.shared.app.tabs)

    return HistorySnapshotKey(pane: model.id, kind: .spot(spot))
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
