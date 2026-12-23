import AppKit
import QuartzCore
import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- AppKit asks every view in a window for a key equivalent
/// AppKit offers a ⌘ key to every view in the window, so a pane that isn't the focused one turns it down for the
/// page inside it.
final class PaneContainerView: NSView {
  let pane: PaneID
  weak var model: PaneModel?
  let page: PanePageView
  weak var lastResponder: NSView?
  private let focused: () -> Bool
  private var motionBaseFrame: CGRect?
  private var motionTargetFrame: CGRect?
  private let clipMask = CALayer()

  init(model: PaneModel, page: PanePageView, focused: @escaping () -> Bool) {
    pane = model.id
    self.model = model
    self.page = page
    self.focused = focused
    super.init(frame: .zero)
    wantsLayer = true
    layer?.cornerRadius = PaneLook.radius
    layer?.cornerCurve = .continuous
    layer?.masksToBounds = true
    clipsToBounds = true
    clipMask.backgroundColor = NSColor.white.cgColor
    clipMask.cornerRadius = PaneLook.radius
    clipMask.cornerCurve = .continuous
    addSubview(page)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  override var isFlipped: Bool { true }

  override var acceptsFirstResponder: Bool { true }

  var motionBaseSize: CGSize { motionBaseFrame?.size ?? bounds.size }

  var visualFrame: CGRect { motionTargetFrame ?? frame }

  override func layout() {
    super.layout()

    let target = CGRect(origin: .zero, size: motionBaseFrame?.size ?? bounds.size)

    if page.frame != target { page.frame = target }
  }

  func beginMotion(baseFrame: CGRect, zPosition: CGFloat = 0) {
    if frame != baseFrame { frame = baseFrame }

    motionBaseFrame = baseFrame
    motionTargetFrame = baseFrame
    clipsToBounds = false

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    layer?.masksToBounds = false
    layer?.zPosition = zPosition
    layer?.mask = nil
    CATransaction.commit()
  }

  func setMotionFrame(_ target: CGRect) {
    guard let base = motionBaseFrame else { return }

    motionTargetFrame = target

    let dx = target.minX - base.minX
    let dy = target.minY - base.minY

    layer?.transform = CATransform3DMakeTranslation(dx, dy, 0)

    if target.width < base.width - 0.5 || target.height < base.height - 0.5 {
      clipMask.frame = CGRect(origin: .zero, size: target.size)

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
  }

  func endMotion(finalFrame: CGRect? = nil) {
    let wasInMotion = motionBaseFrame != nil

    motionBaseFrame = nil
    motionTargetFrame = nil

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

final class PaneMotionDecoration {
  let backdrop = CALayer()
  let border = CALayer()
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

  func update(target: CGRect, baseSize: CGSize, opacity: Float = 1) {
    border.frame = target
    border.opacity = target.width >= 2 && target.height >= 2 ? opacity : 0

    let extraWidth = target.width - baseSize.width
    let extraHeight = target.height - baseSize.height

    if extraWidth > 0.5 || extraHeight > 0.5 {
      backdrop.isHidden = false
      backdrop.frame = target
      backdrop.opacity = opacity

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
  var lastFrames: [PaneID: CGRect]
  var appliedShare: Double?
  var pendingShare: Double?
  var pendingMark: PaneDividerMark?
}

struct PaneFrameRun {
  struct Move {
    let host: PaneContainerView
    let from: CGRect
    let to: CGRect
    let arriving: Bool
    let decoration: PaneMotionDecoration?
  }

  let moves: [Move]
  let fading: [PaneContainerView]
  let fadingDecorations: [PaneMotionDecoration]
  let removing: [PaneContainerView]
  let switched: Bool
  let duration: Double
  var started: CFTimeInterval?
}

extension PaneCanvasView {
  private static let dividerReflowDelay = Duration.milliseconds(220)

  // MARK: Live divider drag

  func beginDividerDrag(_ divider: PaneDivider) {
    guard let workspace else { return }

    finish()
    reflowTask?.cancel()
    reflowTask = nil
    store.isResizingDivider = true
    PaneDividerOverlay.shared.setSuppressesEdge(true)

    let surface = Self.paneSurface()
    let border = edgeColor(focused: false)
    let focusedBorder = edgeColor(focused: true)
    var decorations: [PaneID: PaneMotionDecoration] = [:]
    var currentFrames: [PaneID: CGRect] = [:]

    CATransaction.begin()
    CATransaction.setDisableActions(true)

    for pane in workspace.panes {
      guard let host = hosts[pane], host.superview === self, !host.isHidden else { continue }

      let frame = host.frame
      let decoration = PaneMotionDecoration(
        surfaceColor: surface.color, translucent: surface.translucent,
        borderColor: pane == workspace.focused ? focusedBorder : border,
        backdropParent: backdropView.layer, borderParent: borderView.layer)

      host.beginMotion(baseFrame: frame)
      decoration.update(target: frame, baseSize: frame.size)
      decorations[pane] = decoration
      currentFrames[pane] = frame
    }

    CATransaction.commit()

    liveDrag = PaneLiveDividerDrag(
      workspace: workspace, divider: divider, decorations: decorations, lastFrames: currentFrames)

    if dragLink == nil {
      let nextLink = displayLink(target: self, selector: #selector(dragTick))

      nextLink.add(to: .main, forMode: .common)
      dragLink = nextLink
    }
  }

  func updateDividerDrag(to share: Double, mark: PaneDividerMark) {
    guard liveDrag != nil else { return }

    liveDrag?.pendingShare = share
    liveDrag?.pendingMark = mark
    scheduleDividerReflow()
  }

  func endDividerDrag() {
    reflowTask?.cancel()
    reflowTask = nil
    dragLink?.invalidate()
    dragLink = nil

    guard let live = liveDrag else { return }

    liveDrag = nil

    let finalShare = live.pendingShare ?? live.appliedShare
    var solved: PaneFrames?

    if let finalShare {
      var next = live.workspace

      next.resize(live.divider, to: finalShare)
      solved = next.frames(in: bounds)
    }

    CATransaction.begin()
    CATransaction.setDisableActions(true)

    for decoration in live.decorations.values { decoration.remove() }

    CATransaction.commit()

    for pane in live.workspace.panes {
      hosts[pane]?.endMotion(finalFrame: solved?.panes[pane] ?? live.lastFrames[pane])
    }

    if let solved {
      for (bar, barDivider) in zip(bars, solved.dividers) where bar.divider != barDivider {
        bar.divider = barDivider
      }
    }

    store.isResizingDivider = false
    PaneDividerOverlay.shared.setSuppressesEdge(false)

    if let finalShare, store.shown.id == live.workspace.id, store.shown.root == live.workspace.root {
      workspace?.resize(live.divider, to: finalShare)
      store.resize(live.divider, to: finalShare)
    }

    PaneDividerOverlay.shared.didEndResize()
  }

  @objc private func dragTick() {
    guard var live = liveDrag else { return }

    if let share = live.pendingShare, share != live.appliedShare {
      live.lastFrames = applyDividerShare(share, from: live)
      live.appliedShare = share
      liveDrag = live
    }

    if let mark = live.pendingMark {
      PaneDividerOverlay.shared.set(mark)
      liveDrag?.pendingMark = nil
    }
  }

  private func scheduleDividerReflow() {
    reflowTask?.cancel()
    reflowTask = Task { [weak self] in
      try? await Task.sleep(for: Self.dividerReflowDelay)

      guard !Task.isCancelled, let self, let live = self.liveDrag else { return }

      CATransaction.begin()
      CATransaction.setDisableActions(true)

      for (pane, frame) in live.lastFrames {
        guard let host = self.hosts[pane] else { continue }

        host.syncMotionBase(to: frame)
        live.decorations[pane]?.update(target: frame, baseSize: frame.size)
      }

      CATransaction.commit()
    }
  }

  private func applyDividerShare(_ share: Double, from live: PaneLiveDividerDrag) -> [PaneID: CGRect] {
    var next = live.workspace

    next.resize(live.divider, to: share)

    let solved = next.frames(in: bounds)

    CATransaction.begin()
    CATransaction.setDisableActions(true)

    for (pane, frame) in solved.panes {
      guard let host = hosts[pane] else { continue }

      host.setMotionFrame(frame)
      live.decorations[pane]?.update(target: frame, baseSize: host.motionBaseSize)
    }

    CATransaction.commit()

    return solved.panes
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

  func animate(
    _ workspace: PaneWorkspace, from old: [PaneID: CGRect], departing: [PaneContainerView], switched: Bool
  ) {
    // oxlint-disable-next-line visor/comments -- Core Animation shows a transaction as soon as it commits
    // The panes go to their final sizes and are laid out unseen, so the window keeps its picture until they glide.
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    finish()

    let targets = frames(workspace)
    let surface = Self.paneSurface()
    let border = edgeColor(focused: false)
    let focusedBorder = edgeColor(focused: true)
    var moves: [PaneFrameRun.Move] = []
    var hiding: [PaneContainerView] = []
    var fadingDecorations: [PaneMotionDecoration] = []

    if !switched { PaneDividerOverlay.shared.setSuppressesEdge(true) }

    for (pane, target) in targets {
      guard let host = hosts[pane] else { continue }

      let arriving = switched || old[pane] == nil || host.isHidden
      let start =
        switched
        ? target
        : old[pane].map { host.isHidden ? target : $0 } ?? Self.entry(of: target, among: old, targets)

      host.isHidden = false

      if switched {
        if host.frame != target { host.frame = target }

        host.layer?.opacity = 0
        host.layer?.transform = CATransform3DMakeTranslation(0, 4, 0)
        moves.append(
          PaneFrameRun.Move(host: host, from: start, to: target, arriving: true, decoration: nil))
      } else {
        let decoration = PaneMotionDecoration(
          surfaceColor: surface.color, translucent: surface.translucent,
          borderColor: pane == workspace.focused ? focusedBorder : border,
          backdropParent: backdropView.layer, borderParent: borderView.layer)
        let opacity: Float = arriving ? 0 : 1

        host.beginMotion(baseFrame: target, zPosition: 1)
        host.setMotionFrame(start)
        host.layer?.opacity = opacity
        decoration.update(target: start, baseSize: host.motionBaseSize, opacity: opacity)
        moves.append(
          PaneFrameRun.Move(host: host, from: start, to: target, arriving: arriving, decoration: decoration))
      }
    }

    for pane in workspace.panes where targets[pane] == nil {
      guard let host = hosts[pane] else { continue }

      if !host.isHidden, let frame = old[pane] {
        let decoration = PaneMotionDecoration(
          surfaceColor: surface.color, translucent: surface.translucent, borderColor: border,
          backdropParent: backdropView.layer, borderParent: borderView.layer)

        host.layer?.zPosition = 0
        decoration.update(target: frame, baseSize: frame.size, opacity: 1)
        fadingDecorations.append(decoration)
        hiding.append(host)
      } else {
        host.isHidden = true
      }
    }

    for host in departing {
      let decoration = PaneMotionDecoration(
        surfaceColor: surface.color, translucent: surface.translucent, borderColor: border,
        backdropParent: backdropView.layer, borderParent: borderView.layer)

      host.layer?.zPosition = 0
      decoration.update(target: host.frame, baseSize: host.frame.size, opacity: 1)
      fadingDecorations.append(decoration)
    }

    for bar in bars { bar.isHidden = true }

    for move in moves { move.host.layoutSubtreeIfNeeded() }

    CATransaction.commit()

    let duration = switched ? DeskMotion.base : DeskMotion.panelDuration

    run = PaneFrameRun(
      moves: moves, fading: departing + hiding, fadingDecorations: fadingDecorations, removing: departing,
      switched: switched, duration: duration, started: nil)
    link = displayLink(target: self, selector: #selector(tick))
    link?.add(to: .main, forMode: .common)
  }

  private static func entry(of target: CGRect, among old: [PaneID: CGRect], _ targets: [PaneID: CGRect]) -> CGRect {
    let middle = CGPoint(x: target.midX, y: target.midY)

    guard let (giver, was) = old.first(where: { $0.value.contains(middle) }), let now = targets[giver] else {
      return target
    }

    if target.minX >= now.maxX { return CGRect(x: was.maxX, y: was.minY, width: 0, height: was.height) }

    if target.minY >= now.maxY { return CGRect(x: was.minX, y: was.maxY, width: was.width, height: 0) }

    if target.maxX <= now.minX { return CGRect(x: was.minX, y: was.minY, width: 0, height: was.height) }

    return CGRect(x: was.minX, y: was.minY, width: was.width, height: 0)
  }

  @objc private func tick(_ displayLink: CADisplayLink) {
    guard var run else { return }

    let start = run.started ?? displayLink.timestamp

    if run.started == nil {
      run.started = start
      self.run = run
    }

    let elapsed = max(0, displayLink.timestamp - start)
    let part = min(elapsed / run.duration, 1)
    let eased = DeskMotion.panelCurve.value(at: part)
    let fade = Float(max(0, 1 - elapsed / DeskMotion.fast))

    CATransaction.begin()
    CATransaction.setDisableActions(true)

    for host in run.fading { host.layer?.opacity = fade }

    for decoration in run.fadingDecorations {
      decoration.border.opacity = fade
      decoration.backdrop.opacity = fade
    }

    for move in run.moves {
      if run.switched {
        move.host.layer?.transform = CATransform3DMakeTranslation(0, CGFloat(4 * (1 - eased)), 0)
        move.host.layer?.opacity = Float(eased)
      } else {
        let current = PaneFrames.lerp(move.from, to: move.to, by: eased)
        let opacity: Float = move.arriving ? Float(max(0, (part - 0.35) / 0.65)) : 1

        move.host.setMotionFrame(current)

        if move.arriving { move.host.layer?.opacity = opacity }

        move.decoration?.update(target: current, baseSize: move.host.motionBaseSize, opacity: opacity)
      }
    }

    CATransaction.commit()

    if part >= 1, let workspace {
      finish()
      place(workspace)
    }
  }

  func finish() {
    link?.invalidate()
    link = nil

    if let run {
      CATransaction.begin()
      CATransaction.setDisableActions(true)

      for move in run.moves { move.decoration?.remove() }

      for decoration in run.fadingDecorations { decoration.remove() }

      CATransaction.commit()

      for move in run.moves { move.host.endMotion(finalFrame: move.to) }

      for host in run.fading where !run.removing.contains(where: { $0 === host }) { host.endMotion() }

      for host in run.removing {
        host.endMotion()
        host.removeFromSuperview()
      }

      if !run.switched, liveDrag == nil { PaneDividerOverlay.shared.setSuppressesEdge(false) }
    }

    run = nil
  }
}
