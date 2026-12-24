import AppKit
import QuartzCore
import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- AppKit asks every view in a window for a key equivalent
/// AppKit offers a ⌘ key to every view in the window, so a pane that isn't the focused one turns it down for the
/// page inside it.
final class PaneContainerView: NSView, WindowPart {
  let pane: PaneID
  weak var model: PaneModel?
  let page: PanePageView
  private let edge: PaneEdgeView
  weak var lastResponder: NSView?
  private let focused: () -> Bool
  private var motionBaseFrame: CGRect?
  private var motionTargetFrame: CGRect?
  private let clipMask = CAShapeLayer()

  init(model: PaneModel, page: PanePageView, focused: @escaping () -> Bool) {
    pane = model.id
    self.model = model
    self.page = page
    edge = PaneEdgeView(model.id)
    self.focused = focused
    super.init(frame: .zero)
    wantsLayer = true
    layer?.cornerRadius = PaneLook.radius
    layer?.cornerCurve = .continuous
    layer?.masksToBounds = true
    clipsToBounds = true
    addSubview(page)
    addSubview(edge)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  override var isFlipped: Bool { true }

  override var acceptsFirstResponder: Bool { true }

  var motionBaseSize: CGSize { motionBaseFrame?.size ?? bounds.size }

  var visualFrame: CGRect { motionTargetFrame ?? frame }

  func isLaidOut(at target: CGRect) -> Bool { motionBaseFrame == target && motionTargetFrame == target }

  // oxlint-disable-next-line visor/comments -- a web page is laid out by the browser's own process
  /// A web page follows a divider live. The other panes slide with it and take their new size once the pointer rests.
  var laysOutLive: Bool { if case .browser = model?.showing { true } else { false } }

  override func layout() {
    super.layout()

    let target = CGRect(origin: .zero, size: motionBaseFrame?.size ?? bounds.size)

    if page.frame != target { page.frame = target }

    if edge.frame != target { edge.frame = target }
  }

  func beginMotion(baseFrame: CGRect, zPosition: CGFloat = 0) {
    if frame != baseFrame { frame = baseFrame }

    motionBaseFrame = baseFrame
    motionTargetFrame = baseFrame
    edge.isHidden = true
    clipsToBounds = false

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    layer?.masksToBounds = false
    layer?.zPosition = zPosition
    layer?.mask = nil
    CATransaction.commit()
  }

  func setMotionFrame(_ target: CGRect, uncovered: CGPath? = nil) {
    guard let base = motionBaseFrame else { return }

    motionTargetFrame = target

    let dx = target.minX - base.minX
    let dy = target.minY - base.minY

    layer?.transform = CATransform3DMakeTranslation(dx, dy, 0)

    let smaller = target.width < base.width - 0.5 || target.height < base.height - 0.5

    if let shape = uncovered ?? (smaller ? PaneFrames.shape(target, radius: PaneLook.radius) : nil) {
      clipMask.path = shape.moved(from: target)

      if layer?.mask !== clipMask { layer?.mask = clipMask }
    } else if layer?.mask != nil {
      layer?.mask = nil
    }
  }

  func syncMotionBase(to current: CGRect) {
    guard motionBaseFrame != nil else { return }

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    layer?.transform = CATransform3DIdentity
    layer?.mask = nil
    CATransaction.commit()
    motionBaseFrame = current
    motionTargetFrame = current

    if frame != current { frame = current }

    layoutSubtreeIfNeeded()
  }

  func endMotion(finalFrame: CGRect? = nil) {
    let wasInMotion = motionBaseFrame != nil

    motionBaseFrame = nil
    motionTargetFrame = nil
    edge.isHidden = false

    if wasInMotion || layer?.mask != nil || layer?.masksToBounds == false || layer?.zPosition != 0 {
      CATransaction.begin()
      CATransaction.setDisableActions(true)
      layer?.mask = nil
      layer?.transform = CATransform3DIdentity
      layer?.opacity = 1
      layer?.zPosition = 0
      layer?.masksToBounds = true
      CATransaction.commit()
      clipsToBounds = true
      alphaValue = 1
    }

    if let finalFrame, frame != finalFrame { frame = finalFrame }

    if page.frame != bounds { page.frame = bounds }

    if edge.frame != bounds { edge.frame = bounds }
  }

  override func hitTest(_ point: NSPoint) -> NSView? {
    (superview as? PaneCanvasView)?.leaves(self) == true ? nil : super.hitTest(point)
  }

  override func performKeyEquivalent(with event: NSEvent) -> Bool {
    focused() && super.performKeyEquivalent(with: event)
  }
}

final class PaneLayerStageView: NSView {
  override init(frame frameRect: NSRect) {
    super.init(frame: frameRect)
    wantsLayer = true
    layer?.masksToBounds = false
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  override var isFlipped: Bool { true }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }
}

extension CGPath {
  fileprivate func moved(from frame: CGRect) -> CGPath? {
    var shift = CGAffineTransform(translationX: -frame.minX, y: -frame.minY)

    return copy(using: &shift)
  }
}

final class PaneMotionDecoration {
  let backdrop = CALayer()
  let border = CALayer()
  private let backdropMask = CAShapeLayer()
  private let borderMask = CAShapeLayer()
  private let rightStrip = CALayer()
  private let bottomStrip = CALayer()
  private let translucent: Bool

  init(
    surfaceColor: CGColor, translucent: Bool, borderColor: CGColor, backdropParent: CALayer?, borderParent: CALayer?
  ) {
    self.translucent = translucent
    backdrop.cornerRadius = PaneLook.radius
    backdrop.cornerCurve = .continuous
    backdrop.masksToBounds = true
    backdrop.isHidden = true

    if translucent {
      rightStrip.backgroundColor = surfaceColor
      bottomStrip.backgroundColor = surfaceColor
      backdrop.addSublayer(rightStrip)
      backdrop.addSublayer(bottomStrip)
    } else {
      backdrop.backgroundColor = surfaceColor
    }

    border.cornerRadius = PaneLook.radius
    border.cornerCurve = .continuous
    border.borderWidth = 1
    border.borderColor = borderColor

    backdropParent?.addSublayer(backdrop)
    borderParent?.addSublayer(border)
  }

  func update(target: CGRect, baseSize: CGSize, uncovered: CGPath? = nil) {
    let shape = uncovered?.moved(from: target)

    for (layer, mask) in [(backdrop, backdropMask), (border, borderMask)] {
      mask.path = shape
      layer.mask = shape == nil ? nil : mask
    }

    border.frame = target
    border.opacity = target.width >= 2 && target.height >= 2 ? 1 : 0

    let extraWidth = target.width - baseSize.width
    let extraHeight = target.height - baseSize.height

    if extraWidth > 0.5 || extraHeight > 0.5 {
      backdrop.isHidden = false
      backdrop.frame = target

      if translucent {
        if extraWidth > 0.5 {
          rightStrip.isHidden = false
          rightStrip.frame = CGRect(x: baseSize.width, y: 0, width: extraWidth, height: target.height)
        } else {
          rightStrip.isHidden = true
        }

        if extraHeight > 0.5 {
          bottomStrip.isHidden = false
          bottomStrip.frame = CGRect(
            x: 0, y: baseSize.height, width: min(baseSize.width, target.width), height: extraHeight)
        } else {
          bottomStrip.isHidden = true
        }
      }
    } else {
      backdrop.isHidden = true
    }
  }

  func remove() {
    backdrop.removeFromSuperlayer()
    border.removeFromSuperlayer()
  }
}

struct PaneLiveDividerDrag {
  let workspace: PaneWorkspace
  let divider: PaneDivider
  let decorations: [PaneID: PaneMotionDecoration]
  let pages: [BrowserPageHosts]
  var frames: [PaneID: CGRect]
  var share: Double?
  var movedAt = 0.0
  var pendingShare: Double?
  var pendingMark: PaneDividerMark?
  var laidOut: (pane: PaneID, from: Double, to: Double)?
}

struct PaneFrameRun {
  enum End { case stays, hides, leaves }

  struct Move {
    let host: PaneContainerView
    let from: CGRect
    let to: CGRect
    var end = End.stays
    var decoration: PaneMotionDecoration?
  }

  let moves: [Move]
  var glide = PaneGlide()
}

extension PaneCanvasView {
  private static let dividerRest = 0.22

  // MARK: Live divider drag

  func beginDividerDrag(_ divider: PaneDivider) {
    guard let workspace else { return }

    finish()
    PaneDividerOverlay.shared.beginResize()

    var decorations: [PaneID: PaneMotionDecoration] = [:]
    var currentFrames: [PaneID: CGRect] = [:]

    CATransaction.begin()
    CATransaction.setDisableActions(true)

    for pane in workspace.panes {
      guard let host = hosts[pane], host.superview === self, !host.isHidden else { continue }

      let frame = host.frame
      let decoration = decoration(pane == workspace.focused)

      host.beginMotion(baseFrame: frame)
      decoration.update(target: frame, baseSize: frame.size)
      decorations[pane] = decoration
      currentFrames[pane] = frame
    }

    CATransaction.commit()

    let pages = workspace.panes.compactMap { hosts[$0] }.flatMap(BrowserTabHost.pages)

    for page in pages { page.paced = true }

    liveDrag = PaneLiveDividerDrag(
      workspace: workspace, divider: divider, decorations: decorations, pages: pages, frames: currentFrames)

    if dragLink == nil {
      let nextLink = displayLink(target: self, selector: #selector(dragTick(_:)))

      nextLink.add(to: .main, forMode: .common)
      dragLink = nextLink
    }
  }

  func updateDividerDrag(to share: Double, mark: PaneDividerMark) {
    guard liveDrag != nil else { return }

    liveDrag?.pendingShare = share
    liveDrag?.pendingMark = mark
  }

  func endDividerDrag() {
    dragLink?.invalidate()
    dragLink = nil

    guard let live = liveDrag else { return }

    liveDrag = nil

    let finalShare = live.pendingShare ?? live.share
    var solved: PaneFrames?

    if let finalShare {
      var next = live.workspace

      next.resize(live.divider, to: finalShare)
      solved = next.frames(in: bounds)
    }

    CATransaction.begin()
    CATransaction.setDisableActions(true)

    for decoration in live.decorations.values { decoration.remove() }

    for pane in live.workspace.panes {
      hosts[pane]?.endMotion(finalFrame: solved?.panes[pane] ?? live.frames[pane])
      hosts[pane]?.layoutSubtreeIfNeeded()
    }

    CATransaction.commit()

    for page in live.pages { page.paced = false }

    if let solved {
      for (bar, barDivider) in zip(bars, solved.dividers) where bar.divider != barDivider {
        bar.divider = barDivider
      }
    }

    if let finalShare, store.shown.id == live.workspace.id, store.shown.root == live.workspace.root {
      workspace?.resize(live.divider, to: finalShare)
      store.resize(live.divider, to: finalShare)
    }

    PaneDividerOverlay.shared.didEndResize()
  }

  @objc private func dragTick(_ link: CADisplayLink) {
    guard var live = liveDrag else { return }

    let now = CACurrentMediaTime()

    // oxlint-disable-next-line visor/comments -- SwiftUI finishes most of a hosting view's layout when the transaction commits
    // Most of a layout's cost comes after it, as the window commits, so it counts until the next frame, which the
    // main thread then gets to late.
    if let laid = live.laidOut {
      pace.laidOut(laid.pane, from: laid.from, to: max(laid.to, now - (link.targetTimestamp - link.timestamp)))
      live.laidOut = nil
      liveDrag = live
    }

    if let share = live.pendingShare, share != live.share {
      var next = live.workspace

      next.resize(live.divider, to: share)
      live.frames = next.frames(in: bounds).panes
      live.share = share
      live.movedAt = now
      liveDrag = live
    }

    follow(live, at: now)

    if let mark = live.pendingMark {
      PaneDividerOverlay.shared.set(mark)
      liveDrag?.pendingMark = nil
    }
  }

  private func follow(_ live: PaneLiveDividerDrag, at now: Double) {
    let resting = now - live.movedAt >= Self.dividerRest
    let behind = live.frames.filter { hosts[$0.key]?.isLaidOut(at: $0.value) == false }.keys
    let turn = behind.filter { resting || (hosts[$0]?.laysOutLive == true && pace.mayLayOut(at: now)) }
      .min { pace.lastLayout(of: $0) < pace.lastLayout(of: $1) }

    CATransaction.begin()
    CATransaction.setDisableActions(true)

    for (pane, frame) in live.frames {
      guard let host = hosts[pane], !host.isLaidOut(at: frame) else { continue }

      if pane == turn {
        host.syncMotionBase(to: frame)
        liveDrag?.laidOut = (pane, now, CACurrentMediaTime())
      } else {
        host.setMotionFrame(frame)
      }

      live.decorations[pane]?.update(target: frame, baseSize: host.motionBaseSize)
    }

    CATransaction.commit()
  }

  private static func paneSurface() -> (color: CGColor, translucent: Bool) {
    let opacity = NSWorkspace.shared.accessibilityDisplayShouldReduceTransparency ? 1.0 : WindowLook.shared.opacity

    return (NSColor(Palette.bg.opacity(opacity)).cgColor, opacity < 0.99)
  }

  private func edgeColor(focused: Bool) -> CGColor {
    let strong = NSWorkspace.shared.accessibilityDisplayShouldIncreaseContrast

    return NSColor(PaneLook.edge(focused: focused, active: window?.isKeyWindow == true, strong: strong)).cgColor
  }

  // MARK: Layout glide

  func animate(_ workspace: PaneWorkspace, from old: [PaneID: CGRect], departing: [PaneContainerView]) {
    // oxlint-disable-next-line visor/comments -- Core Animation shows a transaction as soon as it commits
    // The panes go to their final sizes and are laid out unseen, so the window keeps its picture until they glide.
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    finish()

    let targets = frames(workspace)

    let moves = glide(workspace, from: old, to: targets, departing: departing)

    for bar in bars { bar.isHidden = true }

    for move in moves { move.host.layoutSubtreeIfNeeded() }

    CATransaction.commit()

    run = PaneFrameRun(moves: moves)
    link = displayLink(target: self, selector: #selector(tick))
    link?.add(to: .main, forMode: .common)
  }

  private func glide(
    _ workspace: PaneWorkspace, from old: [PaneID: CGRect], to targets: [PaneID: CGRect],
    departing: [PaneContainerView]
  ) -> [PaneFrameRun.Move] {
    var moves: [PaneFrameRun.Move] = []

    for (pane, target) in targets {
      guard let host = hosts[pane] else { continue }

      let start = old[pane] ?? Self.pushed(target, among: targets, by: old) ?? target

      host.isHidden = false
      host.beginMotion(baseFrame: target, zPosition: 1)
      moves.append(
        PaneFrameRun.Move(
          host: host, from: start, to: target, decoration: decoration(pane == workspace.focused)))
    }

    for pane in workspace.panes where targets[pane] == nil {
      guard let host = hosts[pane] else { continue }

      guard let move = leave(host, .hides, from: old, to: targets, focused: false) else {
        host.isHidden = true

        continue
      }

      moves.append(move)
    }

    for host in departing {
      guard let move = leave(host, .leaves, from: old, to: targets, focused: store.leads(host.pane)) else {
        remove(host)

        continue
      }

      moves.append(move)
    }

    // oxlint-disable-next-line visor/comments -- the panes are see-through, so one lying over another would show it
    // The focused pane passes in front of the ones that move, and those in front of the ones that stay.
    func depth(_ move: PaneFrameRun.Move) -> Int {
      move.host.pane == workspace.focused ? 0 : move.from != move.to ? 1 : 2
    }

    moves.sort { depth($0) < depth($1) }
    show(moves, at: 0)

    return moves
  }

  private func leave(
    _ host: PaneContainerView, _ end: PaneFrameRun.End, from old: [PaneID: CGRect], to targets: [PaneID: CGRect],
    focused: Bool
  ) -> PaneFrameRun.Move? {
    guard let start = old[host.pane], let away = Self.pushed(start, among: old, by: targets) else { return nil }

    host.isHidden = false
    host.beginMotion(baseFrame: host.frame, zPosition: 1)

    return PaneFrameRun.Move(host: host, from: start, to: away, end: end, decoration: decoration(focused))
  }

  private func decoration(_ focused: Bool) -> PaneMotionDecoration {
    let surface = Self.paneSurface()

    return PaneMotionDecoration(
      surfaceColor: surface.color, translucent: surface.translucent, borderColor: edgeColor(focused: focused),
      backdropParent: backdropView.layer, borderParent: borderView.layer)
  }

  private func show(_ moves: [PaneFrameRun.Move], at part: Double) {
    var front: [CGRect] = []

    for move in moves {
      let current = PaneFrames.lerp(move.from, to: move.to, by: part)
      let uncovered = PaneFrames.uncovered(current, by: front, radius: PaneLook.radius)

      move.host.setMotionFrame(current, uncovered: uncovered)
      move.decoration?.update(target: current, baseSize: move.host.motionBaseSize, uncovered: uncovered)
      front.append(current)
    }
  }

  func remove(_ host: PaneContainerView) {
    host.removeFromSuperview()
    store.left(host.pane)
  }

  // oxlint-disable-next-line visor/comments -- the window behind the panes shows through them
  /// Where a pane is once the one beside it has grown over its place: pushed out past that pane's edge. The panes are
  /// see-through, so a pane under another would show.
  private static func pushed(
    _ frame: CGRect, among near: [PaneID: CGRect], by grown: [PaneID: CGRect]
  ) -> CGRect? {
    func covered(_ pane: PaneID) -> Double {
      guard near[pane] != nil, let shared = grown[pane]?.intersection(frame) else { return 0 }

      return shared.width * shared.height
    }

    guard let pane = grown.keys.max(by: { covered($0) < covered($1) }), covered(pane) > 0, let now = near[pane],
      let then = grown[pane]
    else { return nil }

    func edge(_ at: Double, _ now: (low: Double, high: Double), _ then: (low: Double, high: Double)) -> Double {
      if at > now.high + 0.5 { return then.high + PaneFrames.gap }

      if at < now.low - 0.5 { return then.low - PaneFrames.gap }

      return then.low + (at - now.low) / max(now.high - now.low, 1) * (then.high - then.low)
    }

    func side(
      _ low: Double, _ high: Double, _ now: (low: Double, high: Double), _ then: (low: Double, high: Double)
    ) -> (low: Double, length: Double) {
      let start = edge(low, now, then)

      return (start, max(min(edge(high, now, then), max(high, then.high)) - start, 0))
    }

    let across = side(frame.minX, frame.maxX, (now.minX, now.maxX), (then.minX, then.maxX))
    let down = side(frame.minY, frame.maxY, (now.minY, now.maxY), (then.minY, then.maxY))

    return CGRect(x: across.low, y: down.low, width: across.length, height: down.length)
  }

  @objc private func tick(_ displayLink: CADisplayLink) {
    guard var run else { return }

    run.glide.advance(from: displayLink.timestamp, to: displayLink.targetTimestamp)
    self.run = run

    let part = min(run.glide.elapsed / DeskMotion.panelDuration, 1)
    let eased = DeskMotion.panelCurve.value(at: part)

    CATransaction.begin()
    CATransaction.setDisableActions(true)

    show(run.moves, at: eased)

    if part >= 1, let workspace {
      finish()
      place(workspace)
    }

    CATransaction.commit()
  }

  func finish() {
    link?.invalidate()
    link = nil

    if let run {
      CATransaction.begin()
      CATransaction.setDisableActions(true)

      for move in run.moves {
        move.decoration?.remove()
        move.host.endMotion(finalFrame: move.end == .stays ? move.to : nil)

        switch move.end {
        case .stays: break
        case .hides: move.host.isHidden = true
        case .leaves: remove(move.host)
        }
      }

      CATransaction.commit()
    }

    run = nil
    endTurn()
  }
}
