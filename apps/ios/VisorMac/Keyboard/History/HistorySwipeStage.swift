import AppKit
import QuartzCore
import SwiftUI
import VisorKit

struct HistorySwipeStageViewRepresentable: NSViewRepresentable {
  let pane: PaneID

  func makeNSView(context: Context) -> HistorySwipeStageView {
    HistorySwipeStageView(pane: pane)
  }

  func updateNSView(_ view: HistorySwipeStageView, context: Context) {
    view.update(pane: pane)
  }
}

final class HistorySwipeStageView: NSView {
  enum Mode {
    case idle
    case interactive(InteractiveState)
    case spring(SpringState)
    case fade(FadeState)
    case settling(SettleState)
  }

  struct InteractiveState {
    let direction: HistoryDirection
    let hasDestination: Bool
    let reduceMotion: Bool
    let currentTopX: CGFloat
    let progress: CGFloat
    let armed: Bool
  }

  struct SpringState {
    let direction: HistoryDirection
    let hasDestination: Bool
    let spring: HistorySwipeSpring
    var started: CFTimeInterval?
    let committing: Bool
    let onCommit: (() -> Void)?
  }

  // oxlint-disable-next-line visor/comments -- a page SwiftUI just swapped in can take several frames to fill
  /// After a commit the stage stays over the new page until the main thread has drawn several frames on time, so a
  /// page still filling in (a transcript laying out its rows) never shows half drawn. It then leaves at once: a fade
  /// would show the snapshot and the live page, never quite in the same place, both at once.
  struct SettleState {
    static let least: CFTimeInterval = 0.1
    static let most: CFTimeInterval = 0.7
    static let calmFrames = 8

    var started: CFTimeInterval?
    var last: CFTimeInterval?
    var calm = 0
  }

  struct FadeState {
    let fromOpacity: Float
    let toOpacity: Float
    let duration: Double
    var started: CFTimeInterval?
    let committing: Bool
    let onCommit: (() -> Void)?
  }

  private(set) var pane: PaneID
  let behindBlur = NSVisualEffectView()
  let stageContentView = NSView()
  let stageLayer = CALayer()
  let backdropLayer = CALayer()
  let underClipLayer = CALayer()
  let underImageLayer = CALayer()
  let underDimLayer = CALayer()
  let chevronLayer = CALayer()
  let shadowLayer = CAGradientLayer()
  let topSheetLayer = CALayer()
  let topImageLayer = CALayer()
  let topEdgeLineLayer = CALayer()

  var mode: Mode = .idle
  var link: CADisplayLink?
  var hasDestinationSnapshot = false
  var topSnapshot: HistorySnapshot?
  var underSnapshot: HistorySnapshot?
  var lastChevronKey: String?
  #if DEBUG
    var frameLog = HistorySwipeFrameLog()
  #endif

  init(pane: PaneID) {
    self.pane = pane
    super.init(frame: .zero)
    wantsLayer = true
    clipsToBounds = true
    isHidden = true
    setupLayers()
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  isolated deinit {
    link?.invalidate()
    HistorySwipe.shared.unregister(self, for: pane)
  }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    if window != nil {
      HistorySwipe.shared.register(self, for: pane)
    } else {
      cancelImmediately()
      HistorySwipe.shared.unregister(self, for: pane)
    }
  }

  override func layout() {
    super.layout()
    behindBlur.frame = bounds
    stageContentView.frame = bounds
    layoutStageLayers()
  }

  func update(pane nextPane: PaneID) {
    guard pane != nextPane else { return }

    cancelImmediately()
    HistorySwipe.shared.unregister(self, for: pane)
    pane = nextPane

    if window != nil { HistorySwipe.shared.register(self, for: pane) }
  }

  var isAnimatingOrActive: Bool {
    if case .idle = mode { return false }

    return true
  }

  var isDarkAppearance: Bool {
    effectiveAppearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
  }

  var stageWidth: CGFloat { bounds.width }

  func containsWindowPoint(_ point: NSPoint) -> Bool {
    guard window != nil, !bounds.isEmpty else { return false }

    return bounds.contains(convert(point, from: nil))
  }

  func beginInteractive(
    direction: HistoryDirection, current: HistorySnapshot, destination: HistorySnapshot?,
    hasDestination: Bool, reduceMotion: Bool
  ) {
    finishPendingCommitIfNeeded()
    configureSheets(
      direction: direction, current: current, destination: destination, hasDestination: hasDestination,
      reduceMotion: reduceMotion)

    let startTopX: CGFloat = !hasDestination ? 0 : (direction == .back ? 0 : bounds.width)

    mode = .interactive(
      InteractiveState(
        direction: direction, hasDestination: hasDestination, reduceMotion: reduceMotion,
        currentTopX: startTopX, progress: 0, armed: false))
    showStage()

    if reduceMotion {
      applyCrossfade(topOpacity: 1)
    } else {
      applySheets(topX: startTopX, direction: direction, hasDestination: hasDestination, armed: false)
    }

    #if DEBUG
      frameLog.begin(
        kind: hasDestination ? "interactive" : "rubberband", direction: direction,
        hasSnapshot: destination != nil, size: bounds.size, scale: window?.backingScaleFactor ?? 1)
      startLink()
    #endif
  }

  func updateInteractive(rawTranslation: CGFloat, armed: Bool, hapticFired: Bool = false) {
    guard case .interactive(let state) = mode else { return }

    let width = max(bounds.width, 1)

    if state.reduceMotion {
      let travel = max(0, rawTranslation * state.direction.sign)
      let progress = state.hasDestination ? min(travel / HistorySwipePhysics.commitDistance(for: width), 1) : 0

      mode = .interactive(
        InteractiveState(
          direction: state.direction, hasDestination: state.hasDestination, reduceMotion: true,
          currentTopX: 0, progress: progress, armed: armed))
      applyCrossfade(topOpacity: Float(1 - progress * 0.85))
    } else {
      let topX = HistorySwipePhysics.topPosition(
        rawTranslation: rawTranslation, direction: state.direction, width: width, hasDestination: state.hasDestination)

      mode = .interactive(
        InteractiveState(
          direction: state.direction, hasDestination: state.hasDestination, reduceMotion: false,
          currentTopX: topX, progress: 0, armed: armed))
      applySheets(topX: topX, direction: state.direction, hasDestination: state.hasDestination, armed: armed)
    }

    #if DEBUG
      if hapticFired { frameLog.hapticFired = true }
    #endif
  }

  func finishInteractive(commit: Bool, velocity: CGFloat, onCommit: (() -> Void)?) {
    guard case .interactive(let state) = mode else { return }

    let width = max(bounds.width, 1)
    let committing = commit && state.hasDestination

    #if DEBUG
      if state.hasDestination { frameLog.kind = committing ? "interactive-commit" : "interactive-cancel" }
    #endif

    if state.reduceMotion {
      let currentAlpha = Float(1 - state.progress * 0.85)

      if committing && !hasDestinationSnapshot { onCommit?() }

      mode = .fade(
        FadeState(
          fromOpacity: currentAlpha, toOpacity: committing ? 0 : 1, duration: DeskMotion.fast, started: nil,
          committing: committing, onCommit: hasDestinationSnapshot ? onCommit : nil))
      startLink()

      return
    }

    let target: CGFloat =
      if !state.hasDestination {
        0
      } else if state.direction == .back {
        committing ? width : 0
      } else {
        committing ? 0 : width
      }

    let clamp: ClosedRange<CGFloat>? = state.hasDestination && committing ? 0...width : nil
    let spring = HistorySwipeSpring(
      from: state.currentTopX, to: target, velocity: velocity,
      response: HistorySwipePhysics.interactiveResponse, clampBounds: clamp)

    mode = .spring(
      SpringState(
        direction: state.direction, hasDestination: state.hasDestination, spring: spring, started: nil,
        committing: committing, onCommit: onCommit))
    startLink()
  }

  func playTriggered(
    direction: HistoryDirection, current: HistorySnapshot, destination: HistorySnapshot?,
    reduceMotion: Bool, onCommit: @escaping () -> Void
  ) {
    finishPendingCommitIfNeeded()
    configureSheets(
      direction: direction, current: current, destination: destination, hasDestination: true,
      reduceMotion: reduceMotion)
    showStage()

    #if DEBUG
      frameLog.begin(
        kind: reduceMotion ? "reduce-motion" : "triggered", direction: direction,
        hasSnapshot: destination != nil, size: bounds.size, scale: window?.backingScaleFactor ?? 1)
    #endif

    if reduceMotion {
      applyCrossfade(topOpacity: 1)

      if !hasDestinationSnapshot { onCommit() }

      mode = .fade(
        FadeState(
          fromOpacity: 1, toOpacity: 0, duration: DeskMotion.fast, started: nil, committing: true,
          onCommit: hasDestinationSnapshot ? onCommit : nil))
      startLink()

      return
    }

    let width = max(bounds.width, 1)
    let startX: CGFloat = direction == .back ? 0 : width
    let targetX: CGFloat = direction == .back ? width : 0

    applySheets(topX: startX, direction: direction, hasDestination: true, armed: true)

    let spring = HistorySwipeSpring(
      from: startX, to: targetX, velocity: 0, response: HistorySwipePhysics.triggeredResponse,
      clampBounds: 0...width)

    mode = .spring(
      SpringState(
        direction: direction, hasDestination: true, spring: spring, started: nil, committing: true,
        onCommit: onCommit))
    startLink()
  }

  func finishPendingCommitIfNeeded() {
    switch mode {
    case .spring(let state) where state.committing:
      let commit = state.onCommit

      tearDown()
      commit?()
    case .fade(let state) where state.committing:
      let commit = state.onCommit

      tearDown()
      commit?()
    case .idle:
      break
    default:
      tearDown()
    }
  }

  func cancelImmediately() { tearDown() }
}
