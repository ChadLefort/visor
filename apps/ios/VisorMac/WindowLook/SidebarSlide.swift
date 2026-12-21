import AppKit
import Observation
import QuartzCore
import SwiftUI

// oxlint-disable-next-line visor/comments -- AppKit lays out the whole split view and toolbar whenever a column width changes
/// Slides the sidebar between open and rail on Core Animation layers only: the split column width changes once (at the
/// start on collapse, at the end on expand) while a mask reveals or covers the stationary sidebar and sublayer
/// transforms move the page sheet, leading toolbar items and window buttons together.
@Observable
final class SidebarSlide {
  static let lightsAnimationKey = "sidebarSlide.lights"
  private static let detailAnimationKey = "sidebarSlide.x"
  private static let maskAnimationKey = "sidebarSlide.maskW"
  private static let toolbarAnimationKey = "sidebarSlide.toolbarX"

  private(set) var columnOpen: Bool
  private(set) var isClosed: Bool
  private(set) var isMoving = false

  @ObservationIgnored private var targetOpen: Bool
  @ObservationIgnored private var generation: UInt64 = 0
  @ObservationIgnored private var phase: Phase = .idle
  @ObservationIgnored private weak var anchorView: NSView?
  @ObservationIgnored private weak var sidebarHost: NSView?
  @ObservationIgnored private weak var splitView: NSSplitView?
  @ObservationIgnored private weak var sidebarWrapper: NSView?
  @ObservationIgnored private weak var detailWrapper: NSView?
  @ObservationIgnored private weak var detailHost: NSView?
  @ObservationIgnored private var displayHook: SlideDisplayHook?
  @ObservationIgnored private var resizeObserver: NSObjectProtocol?
  @ObservationIgnored private var splitObserver: NSObjectProtocol?
  @ObservationIgnored private let sidebarMask = CALayer()
  @ObservationIgnored private let detailMask = CALayer()
  @ObservationIgnored private var animatedToolbarViewers: [WeakView] = []
  @ObservationIgnored private var lastRail: CGFloat = SidebarView.railColumn
  @ObservationIgnored private var lastOpenWidth: CGFloat = 320

  private enum Phase {
    case idle
    case awaitingCollapseLayout(
      generation: UInt64,
      oldTitleMaxX: CGFloat?,
      rail: CGFloat,
      openWidth: CGFloat
    )
    case animating(
      generation: UInt64,
      toOpen: Bool,
      rail: CGFloat,
      openWidth: CGFloat
    )
    case awaitingExpandCleanup(generation: UInt64, openWidth: CGFloat)
  }

  private struct WeakView {
    weak var view: NSView?
  }

  init(open: Bool) {
    columnOpen = open
    isClosed = !open
    targetOpen = open
    sidebarMask.anchorPoint = .zero
    sidebarMask.position = .zero
    sidebarMask.backgroundColor = NSColor.black.cgColor
    detailMask.anchorPoint = .zero
    detailMask.position = .zero
    detailMask.backgroundColor = NSColor.black.cgColor
  }

  isolated deinit {
    if let resizeObserver { NotificationCenter.default.removeObserver(resizeObserver) }
    if let splitObserver { NotificationCenter.default.removeObserver(splitObserver) }
  }

  func attach(to view: NSView) {
    anchorView = view
    resolveHierarchy()
    installObservers(for: view.window)

    if let window = view.window { ensureDisplayHook(in: window) }

    if !isMoving, !columnOpen {
      applyStaticClosedMask(rail: lastRail)
    }
  }

  func detach(from view: NSView) {
    guard anchorView === view else { return }

    anchorView = nil
    displayHook?.removeFromSuperview()
    displayHook = nil

    if let resizeObserver {
      NotificationCenter.default.removeObserver(resizeObserver)
      self.resizeObserver = nil
    }

    if let splitObserver {
      NotificationCenter.default.removeObserver(splitObserver)
      self.splitObserver = nil
    }
  }

  func attachHost(_ view: NSView) {
    sidebarHost = view
    if !view.wantsLayer { view.wantsLayer = true }

    if let sidebarWrapper, sidebarWrapper.alphaValue != 0 {
      sidebarWrapper.alphaValue = 0
    }

    if !isMoving {
      if columnOpen {
        removeSidebarMask()
      } else {
        applyStaticClosedMask(rail: lastRail)
      }
    }
  }

  func detachHost(_ view: NSView) {
    guard sidebarHost === view else { return }

    sidebarHost = nil
  }

  func updateMaskHeight() {
    guard let maskTarget else { return }

    let height = maskTarget.bounds.height

    guard height > 0 else { return }

    if maskTarget.layer?.mask === sidebarMask, abs(sidebarMask.bounds.height - height) > 0.5 {
      CATransaction.begin()
      CATransaction.setDisableActions(true)
      sidebarMask.bounds = CGRect(x: 0, y: 0, width: sidebarMask.bounds.width, height: height)
      CATransaction.commit()
    }
  }

  func checkLayoutPhase() {
    switch phase {
    case .awaitingCollapseLayout, .awaitingExpandCleanup:
      handleDisplayPhase()
    case .idle, .animating:
      break
    }
  }

  private var maskTarget: NSView? { sidebarHost ?? sidebarWrapper }

  func clearSplitAutosave() {
    if let split = splitView, let name = split.autosaveName, name.contains("SidebarNavigationSplitView") {
      split.autosaveName = nil
      let key = "NSSplitView Subview Frames \(name)"

      if UserDefaults.standard.object(forKey: key) != nil { UserDefaults.standard.removeObject(forKey: key) }
    }
  }

  func settleIfMoving(rail: CGFloat, openWidth: CGFloat, drawers: DrawerWidths) {
    guard isMoving else { return }

    sync(open: targetOpen, rail: rail, openWidth: openWidth, drawers: drawers)
  }

  func sync(open: Bool, rail: CGFloat, openWidth: CGFloat, drawers: DrawerWidths) {
    lastRail = rail
    lastOpenWidth = openWidth
    targetOpen = open
    generation &+= 1
    phase = .idle
    resolveHierarchy()
    clearAnimationsAndTransforms()
    drawers.setFolded(open ? nil : Double(rail))
    setColumnOpen(open)
    isMoving = false
    isClosed = !open

    if open {
      removeSidebarMask()
    } else {
      applyStaticClosedMask(rail: rail)
    }
  }

  func move(open: Bool, rail: CGFloat, openWidth: CGFloat, drawers: DrawerWidths, still: Bool = DeskMotion.still) {
    lastRail = rail
    lastOpenWidth = openWidth

    guard open != targetOpen || (still && (isMoving || columnOpen != open)) else { return }

    if still {
      sync(open: open, rail: rail, openWidth: openWidth, drawers: drawers)
      return
    }

    resolveHierarchy()

    guard let window = splitView?.window, maskTarget != nil, sidebarWrapper != nil, detailWrapper != nil,
      detailHost != nil
    else {
      sync(open: open, rail: rail, openWidth: openWidth, drawers: drawers)
      return
    }

    targetOpen = open
    generation &+= 1
    let gen = generation

    switch phase {
    case .awaitingCollapseLayout:
      if open {
        phase = .idle
        clearAnimationsAndTransforms()
        removeSidebarMask()
        drawers.setFolded(nil)
        setColumnOpen(true)
        isMoving = false
        isClosed = false
        return
      }
    case .awaitingExpandCleanup:
      if !open {
        phase = .idle
        drawers.setFolded(Double(rail))
        setColumnOpen(false)
        isMoving = true
        isClosed = false
        beginLayerAnimation(
          generation: gen, toOpen: false, fromTx: openWidth - rail, fromMaskW: openWidth - SidebarPanel.inset,
          titleDx: computeExpandTitleDx(in: window, openWidth: openWidth),
          lightsDy: computeOpenLightsDy(in: window), rail: rail, openWidth: openWidth, drawers: drawers)
        return
      }
    case .animating:
      retargetAnimation(generation: gen, toOpen: open, in: window, rail: rail, openWidth: openWidth, drawers: drawers)
      return
    case .idle:
      break
    }

    if !open {
      let oldTitleMaxX = WindowLights.leadingToolbar(in: window)?.maxX

      isMoving = true
      isClosed = false
      drawers.setFolded(Double(rail))
      setColumnOpen(false)
      phase = .awaitingCollapseLayout(generation: gen, oldTitleMaxX: oldTitleMaxX, rail: rail, openWidth: openWidth)
      scheduleDisplayHook(in: window)
    } else {
      isMoving = true
      isClosed = false
      beginLayerAnimation(
        generation: gen, toOpen: true, fromTx: 0, fromMaskW: rail - SidebarPanel.inset,
        titleDx: computeExpandTitleDx(in: window, openWidth: openWidth),
        lightsDy: computeOpenLightsDy(in: window), rail: rail, openWidth: openWidth, drawers: drawers)
    }
  }

  private func handleDisplayPhase() {
    guard let window = splitView?.window else { return }

    switch phase {
    case .awaitingCollapseLayout(let gen, let oldTitleMaxX, let rail, let openWidth):
      guard gen == generation else { return }
      guard let sidebarWrapper, abs(sidebarWrapper.frame.width - rail) < 2 else { return }

      let newTitleMaxX = WindowLights.leadingToolbar(in: window)?.maxX
      let titleDx: CGFloat =
        if let old = oldTitleMaxX, let current = newTitleMaxX {
          old - current
        } else {
          computeExpandTitleDx(in: window, openWidth: openWidth)
        }
      let lightsDy = computeOpenLightsDy(in: window)

      beginLayerAnimation(
        generation: gen, toOpen: false, fromTx: openWidth - rail, fromMaskW: openWidth - SidebarPanel.inset,
        titleDx: titleDx, lightsDy: lightsDy, rail: rail, openWidth: openWidth, drawers: DrawerWidths.shared)

    case .awaitingExpandCleanup(let gen, let openWidth):
      guard gen == generation else { return }
      guard let sidebarWrapper, abs(sidebarWrapper.frame.width - openWidth) < 2 else { return }

      phase = .idle
      clearAnimationsAndTransforms()
      removeSidebarMask()
      isMoving = false
      isClosed = false

    case .idle, .animating:
      break
    }
  }

  private func beginLayerAnimation(
    generation gen: UInt64, toOpen: Bool, fromTx: CGFloat, fromMaskW: CGFloat,
    titleDx: CGFloat, lightsDy: CGFloat, rail: CGFloat, openWidth: CGFloat, drawers: DrawerWidths
  ) {
    guard let window = splitView?.window, let maskTarget, let detailWrapper, let detailHost else {
      sync(open: toOpen, rail: rail, openWidth: openWidth, drawers: drawers)
      return
    }

    let travel = openWidth - rail
    let toTx: CGFloat = toOpen ? travel : 0
    let toMaskW: CGFloat = toOpen ? (openWidth - SidebarPanel.inset) : (rail - SidebarPanel.inset)
    let fromTitleTx: CGFloat = toOpen ? 0 : titleDx
    let toTitleTx: CGFloat = toOpen ? titleDx : 0
    let fromLightsTy: CGFloat = toOpen ? 0 : lightsDy
    let toLightsTy: CGFloat = toOpen ? lightsDy : 0

    let viewers = WindowLights.leadingToolbar(in: window)?.items ?? []
    let buttons = WindowLights.buttons(in: window)

    animatedToolbarViewers = viewers.map { WeakView(view: $0) }
    installMasks(maskTarget: maskTarget, detailHost: detailHost, maskWidth: fromMaskW, rail: rail)

    phase = .animating(generation: gen, toOpen: toOpen, rail: rail, openWidth: openWidth)

    commitAnimations(
      generation: gen, toOpen: toOpen, detailWrapper: detailWrapper,
      fromTx: fromTx, toTx: toTx, fromMaskW: fromMaskW, toMaskW: toMaskW,
      viewers: viewers, fromTitleTx: { _ in fromTitleTx }, toTitleTx: toTitleTx,
      buttons: buttons, fromLightsTy: { _ in fromLightsTy }, toLightsTy: toLightsTy,
      rail: rail, drawers: drawers)
  }

  private func retargetAnimation(
    generation gen: UInt64, toOpen: Bool, in window: NSWindow,
    rail: CGFloat, openWidth: CGFloat, drawers: DrawerWidths
  ) {
    guard let maskTarget, let detailWrapper, let detailHost else {
      sync(open: toOpen, rail: rail, openWidth: openWidth, drawers: drawers)
      return
    }

    let travel = openWidth - rail
    let curTx = presentedSublayerX(of: detailWrapper.layer) ?? (toOpen ? 0 : travel)
    let curMaskW =
      (sidebarMask.animation(forKey: Self.maskAnimationKey) != nil
        ? sidebarMask.presentation()?.bounds.width : nil) ?? sidebarMask.bounds.width
    let toTx: CGFloat = toOpen ? travel : 0
    let toMaskW: CGFloat = toOpen ? (openWidth - SidebarPanel.inset) : (rail - SidebarPanel.inset)
    let targetTitleDx: CGFloat = toOpen ? computeExpandTitleDx(in: window, openWidth: openWidth) : 0
    let targetLightsDy: CGFloat = toOpen ? computeOpenLightsDy(in: window) : 0

    let viewers = WindowLights.leadingToolbar(in: window)?.items ?? []
    let buttons = WindowLights.buttons(in: window)

    animatedToolbarViewers = viewers.map { WeakView(view: $0) }
    installMasks(maskTarget: maskTarget, detailHost: detailHost, maskWidth: curMaskW, rail: rail)

    phase = .animating(generation: gen, toOpen: toOpen, rail: rail, openWidth: openWidth)

    commitAnimations(
      generation: gen, toOpen: toOpen, detailWrapper: detailWrapper,
      fromTx: curTx, toTx: toTx, fromMaskW: curMaskW, toMaskW: toMaskW,
      viewers: viewers, fromTitleTx: { self.presentedTransformX(of: $0.layer) ?? 0 }, toTitleTx: targetTitleDx,
      buttons: buttons, fromLightsTy: { self.presentedTransformY(of: $0.layer) ?? 0 }, toLightsTy: targetLightsDy,
      rail: rail, drawers: drawers)
  }

  private func commitAnimations(
    generation gen: UInt64, toOpen: Bool, detailWrapper: NSView,
    fromTx: CGFloat, toTx: CGFloat, fromMaskW: CGFloat, toMaskW: CGFloat,
    viewers: [NSView], fromTitleTx: (NSView) -> CGFloat, toTitleTx: CGFloat,
    buttons: [NSButton], fromLightsTy: (NSButton) -> CGFloat, toLightsTy: CGFloat,
    rail: CGFloat, drawers: DrawerWidths
  ) {
    let duration = DeskMotion.drawerDuration
    let timing = DeskMotion.drawerTiming
    let maskHeight = max(maskTarget?.bounds.height ?? 0, 1)

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    CATransaction.setCompletionBlock { [weak self] in
      MainActor.assumeIsolated {
        self?.animationCompleted(generation: gen, toOpen: toOpen, rail: rail, drawers: drawers)
      }
    }

    if let detailLayer = detailWrapper.layer {
      let anim = CABasicAnimation(keyPath: "sublayerTransform.translation.x")

      anim.fromValue = fromTx
      anim.toValue = toTx
      anim.duration = duration
      anim.timingFunction = timing
      detailLayer.sublayerTransform = CATransform3DMakeTranslation(toTx, 0, 0)
      detailLayer.add(anim, forKey: Self.detailAnimationKey)
    }

    if PaneStore.shared.chrome, let canvasLayer = PaneStore.shared.canvas?.layer {
      let fromCanvas = presentedSublayerX(of: canvasLayer) ?? fromTx
      let anim = CABasicAnimation(keyPath: "sublayerTransform.translation.x")

      anim.fromValue = fromCanvas
      anim.toValue = toTx
      anim.duration = duration
      anim.timingFunction = timing
      canvasLayer.sublayerTransform = CATransform3DMakeTranslation(toTx, 0, 0)
      canvasLayer.add(anim, forKey: Self.detailAnimationKey)
    }

    let maskAnim = CABasicAnimation(keyPath: "bounds.size.width")

    maskAnim.fromValue = fromMaskW
    maskAnim.toValue = toMaskW
    maskAnim.duration = duration
    maskAnim.timingFunction = timing
    sidebarMask.bounds = CGRect(x: 0, y: 0, width: toMaskW, height: maskHeight)
    sidebarMask.add(maskAnim, forKey: Self.maskAnimationKey)

    for viewer in viewers {
      if !viewer.wantsLayer { viewer.wantsLayer = true }
      guard let layer = viewer.layer else { continue }

      let fromX = fromTitleTx(viewer)
      let anim = CABasicAnimation(keyPath: "transform.translation.x")

      anim.fromValue = fromX
      anim.toValue = toTitleTx
      anim.duration = duration
      anim.timingFunction = timing
      layer.transform = CATransform3DMakeTranslation(toTitleTx, 0, 0)
      layer.add(anim, forKey: Self.toolbarAnimationKey)
    }

    for button in buttons {
      if !button.wantsLayer { button.wantsLayer = true }
      guard let layer = button.layer else { continue }

      let fromY = fromLightsTy(button)
      let anim = CABasicAnimation(keyPath: "transform.translation.y")

      anim.fromValue = fromY
      anim.toValue = toLightsTy
      anim.duration = duration
      anim.timingFunction = timing
      layer.transform = CATransform3DMakeTranslation(0, toLightsTy, 0)
      layer.add(anim, forKey: Self.lightsAnimationKey)
    }

    CATransaction.commit()
  }

  private func animationCompleted(generation gen: UInt64, toOpen: Bool, rail: CGFloat, drawers: DrawerWidths) {
    guard gen == generation else { return }

    if toOpen {
      guard let window = splitView?.window else {
        sync(open: true, rail: rail, openWidth: lastOpenWidth, drawers: drawers)
        return
      }

      phase = .awaitingExpandCleanup(generation: gen, openWidth: lastOpenWidth)
      drawers.setFolded(nil)
      setColumnOpen(true)
      scheduleDisplayHook(in: window)
    } else {
      phase = .idle
      clearAnimationsAndTransforms()
      applyStaticClosedMask(rail: rail)
      isMoving = false
      isClosed = true
    }
  }

  private func setColumnOpen(_ next: Bool) {
    guard columnOpen != next else { return }

    var transaction = Transaction(animation: nil)
    transaction.disablesAnimations = true
    withTransaction(transaction) { columnOpen = next }
  }
}

extension SidebarSlide {
  private func resolveHierarchy() {
    guard let anchorView else { return }

    var current: NSView? = anchorView
    var foundWrapper: NSView?
    var foundSplit: NSSplitView?

    while let view = current {
      if foundWrapper == nil, NSStringFromClass(type(of: view)) == "_NSSplitViewItemViewWrapper" {
        foundWrapper = view
      }

      if let split = view as? NSSplitView {
        foundSplit = split
        break
      }

      current = view.superview
    }

    splitView = foundSplit
    sidebarWrapper = foundWrapper

    // oxlint-disable-next-line visor/comments -- NavigationSplitView paints an AppKit glass backdrop inside its sidebar column
    // Keep the split column as an invisible geometry holder so SidebarLayerHost owns the stationary sidebar surface
    // without shrinking or clipping its list when the column folds to the rail.
    if let foundWrapper, sidebarHost != nil, foundWrapper.alphaValue != 0 {
      foundWrapper.alphaValue = 0
    }

    if let foundSplit, let foundWrapper {
      let detail = foundSplit.arrangedSubviews.first { $0 !== foundWrapper }

      detailWrapper = detail
      detailHost = detail?.subviews.first
    }
  }

  private func installMasks(maskTarget: NSView, detailHost: NSView, maskWidth: CGFloat, rail: CGFloat) {
    let sidebarH = max(maskTarget.bounds.height, 1)
    let detailBounds = detailHost.bounds

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    if !maskTarget.wantsLayer { maskTarget.wantsLayer = true }
    sidebarMask.removeAllAnimations()
    sidebarMask.bounds = CGRect(x: 0, y: 0, width: maskWidth, height: sidebarH)
    if maskTarget.layer?.mask !== sidebarMask { maskTarget.layer?.mask = sidebarMask }

    if !detailHost.wantsLayer { detailHost.wantsLayer = true }
    detailMask.bounds = CGRect(x: 0, y: 0, width: max(detailBounds.width, 1), height: max(detailBounds.height, 1))
    detailMask.position = CGPoint(x: rail, y: 0)
    if detailHost.layer?.mask !== detailMask { detailHost.layer?.mask = detailMask }
    CATransaction.commit()
  }

  private func applyStaticClosedMask(rail: CGFloat) {
    guard let maskTarget else { return }

    let height = max(maskTarget.bounds.height, 1)

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    if !maskTarget.wantsLayer { maskTarget.wantsLayer = true }
    sidebarMask.removeAllAnimations()
    sidebarMask.bounds = CGRect(x: 0, y: 0, width: max(rail - SidebarPanel.inset, 0), height: height)
    if maskTarget.layer?.mask !== sidebarMask { maskTarget.layer?.mask = sidebarMask }
    CATransaction.commit()
  }

  private func removeSidebarMask() {
    guard let maskTarget else { return }

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    sidebarMask.removeAllAnimations()
    if maskTarget.layer?.mask === sidebarMask { maskTarget.layer?.mask = nil }
    CATransaction.commit()
  }

  private func clearAnimationsAndTransforms() {
    CATransaction.begin()
    CATransaction.setDisableActions(true)

    if let detailLayer = detailWrapper?.layer {
      detailLayer.removeAnimation(forKey: Self.detailAnimationKey)
      detailLayer.sublayerTransform = CATransform3DIdentity
    }

    if let detailHost, detailHost.layer?.mask === detailMask {
      detailHost.layer?.mask = nil
    }

    if let canvasLayer = PaneStore.shared.canvas?.layer {
      canvasLayer.removeAnimation(forKey: Self.detailAnimationKey)
      canvasLayer.sublayerTransform = CATransform3DIdentity
    }

    for entry in animatedToolbarViewers {
      guard let layer = entry.view?.layer else { continue }

      layer.removeAnimation(forKey: Self.toolbarAnimationKey)
      layer.transform = CATransform3DIdentity
    }

    animatedToolbarViewers = []

    if let window = splitView?.window {
      for viewer in WindowLights.allAnimatedToolbarViews(in: window) {
        guard let layer = viewer.layer else { continue }

        if layer.animation(forKey: Self.toolbarAnimationKey) != nil || !CATransform3DIsIdentity(layer.transform) {
          layer.removeAnimation(forKey: Self.toolbarAnimationKey)
          layer.transform = CATransform3DIdentity
        }
      }

      for button in WindowLights.buttons(in: window) {
        guard let layer = button.layer else { continue }

        layer.removeAnimation(forKey: Self.lightsAnimationKey)
        layer.transform = CATransform3DIdentity
      }
    }

    CATransaction.commit()
  }

  private func ensureDisplayHook(in window: NSWindow) {
    guard let host = WindowLights.buttons(in: window).first?.superview ?? splitView else { return }

    if displayHook?.superview !== host {
      displayHook?.removeFromSuperview()
      let hook = SlideDisplayHook(frame: NSRect(x: 0, y: 0, width: 1, height: 1))
      hook.onDisplay = { [weak self] in self?.handleDisplayPhase() }
      host.addSubview(hook)
      displayHook = hook
    }
  }

  private func scheduleDisplayHook(in window: NSWindow) {
    ensureDisplayHook(in: window)
    displayHook?.needsLayout = true
    displayHook?.needsDisplay = true
    displayHook?.layer?.setNeedsDisplay()
  }

  private func installObservers(for window: NSWindow?) {
    if let resizeObserver {
      NotificationCenter.default.removeObserver(resizeObserver)
      self.resizeObserver = nil
    }

    if let splitObserver {
      NotificationCenter.default.removeObserver(splitObserver)
      self.splitObserver = nil
    }

    guard let window else { return }

    let center = NotificationCenter.default

    resizeObserver = center.addObserver(
      forName: NSWindow.didResizeNotification, object: window, queue: .main
    ) { [weak self] _ in
      MainActor.assumeIsolated {
        guard let self else { return }

        if self.isMoving {
          self.sync(open: self.targetOpen, rail: self.lastRail, openWidth: self.lastOpenWidth, drawers: .shared)
        } else {
          self.updateMaskHeight()
        }
      }
    }

    if let splitView {
      splitObserver = center.addObserver(
        forName: NSSplitView.didResizeSubviewsNotification, object: splitView, queue: .main
      ) { [weak self] _ in
        MainActor.assumeIsolated {
          guard let self, let window = self.splitView?.window else { return }

          switch self.phase {
          case .awaitingCollapseLayout, .awaitingExpandCleanup:
            self.scheduleDisplayHook(in: window)
          case .idle, .animating:
            break
          }
        }
      }
    }
  }

  private func presentedSublayerX(of layer: CALayer?) -> CGFloat? {
    guard let layer else { return nil }

    if layer.animation(forKey: Self.detailAnimationKey) != nil, let presented = layer.presentation() {
      return presented.sublayerTransform.m41
    }

    return layer.sublayerTransform.m41
  }

  private func presentedTransformX(of layer: CALayer?) -> CGFloat? {
    guard let layer else { return nil }

    if layer.animation(forKey: Self.toolbarAnimationKey) != nil, let presented = layer.presentation() {
      return presented.transform.m41
    }

    return layer.transform.m41
  }

  private func presentedTransformY(of layer: CALayer?) -> CGFloat? {
    guard let layer else { return nil }

    if layer.animation(forKey: Self.lightsAnimationKey) != nil, let presented = layer.presentation() {
      return presented.transform.m42
    }

    return layer.transform.m42
  }

  private func computeOpenLightsDy(in window: NSWindow) -> CGFloat {
    guard let bar = WindowLights.buttons(in: window).first?.superview else { return 0 }

    let delta = (SidebarView.panelInset + SidebarView.headerCenter) - WindowLights.foldedRow

    return bar.isFlipped ? delta : -delta
  }

  private func computeExpandTitleDx(in window: NSWindow, openWidth: CGFloat) -> CGFloat {
    guard let first = WindowLights.leadingToolbar(in: window)?.firstItem else { return 0 }

    // oxlint-disable-next-line visor/comments -- AppKit places the first detail toolbar item 4 pt past the sidebar split
    return max((openWidth + 4) - (first.frame.minX + WindowLights.span), 0)
  }
}
