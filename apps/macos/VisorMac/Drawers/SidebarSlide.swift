import AppKit
import Observation
import QuartzCore
import SwiftUI
import VisorKit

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
  @ObservationIgnored private var displayHook: DisplayPassHook?
  @ObservationIgnored private var resizeObserver: NSObjectProtocol?
  @ObservationIgnored private var splitObserver: NSObjectProtocol?
  @ObservationIgnored private let sidebarMask = CALayer()
  @ObservationIgnored private let detailMask = CALayer()
  @ObservationIgnored private var animatedToolbarViewers: [Weak<NSView>] = []
  @ObservationIgnored private var lastOpenWidth = CGFloat(SidebarLimits.shared.navigation.default)
  @ObservationIgnored var fold: (Double?) -> Void = { _ in }
  @ObservationIgnored private var focused = false
  @ObservationIgnored private var focusAwaitsLayout: (() -> Double)?
  @ObservationIgnored private var focusTurn: UInt64 = 0
  @ObservationIgnored private weak var hiddenBar: NSView?

  private var rail: CGFloat { SidebarPanel.railColumn }

  private enum Phase {
    case idle
    case awaitingCollapseLayout(
      generation: UInt64,
      oldTitleMaxX: CGFloat?,
      openWidth: CGFloat
    )
    case animating(
      generation: UInt64,
      toOpen: Bool,
      openWidth: CGFloat
    )
    case awaitingExpandCleanup(generation: UInt64, openWidth: CGFloat)
  }

  private struct Pose {
    var detailX: CGFloat
    var maskWidth: CGFloat
    let titleX: CGFloat
    let lightsY: CGFloat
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
    removeObservers()
  }

  func attach(to view: NSView) {
    anchorView = view
    resolveHierarchy()
    installObservers(for: view.window)

    if let window = view.window { ensureDisplayHook(in: window) }

    if !isMoving, !columnOpen {
      applyStaticClosedMask()
    }

    if focused { restFocus() }
  }

  func detach(from view: NSView) {
    guard anchorView === view else { return }

    anchorView = nil
    displayHook?.removeFromSuperview()
    displayHook = nil
    hiddenBar?.alphaValue = 1
    hiddenBar?.isHidden = false

    removeObservers()
  }

  func attachHost(_ view: NSView) {
    sidebarHost = view
    if !view.wantsLayer { view.wantsLayer = true }

    if focused { restFocus() }

    if let sidebarWrapper, sidebarWrapper.alphaValue != 0 {
      sidebarWrapper.alphaValue = 0
    }

    if !isMoving {
      if columnOpen {
        removeSidebarMask()
      } else {
        applyStaticClosedMask()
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
    startFocusSlide()

    switch phase {
    case .awaitingCollapseLayout, .awaitingExpandCleanup:
      handleDisplayPhase()
    case .idle, .animating:
      break
    }
  }

  private var maskTarget: NSView? { sidebarHost ?? sidebarWrapper }

  func clearSplitAutosave() { splitView?.dropSidebarAutosave() }

  // oxlint-disable-next-line visor/comments -- unfolding lets an open details drawer take room back from the open width mid-slide, so cleanup waits for the width it now has
  func follow(openWidth: CGFloat) {
    lastOpenWidth = openWidth

    guard case .awaitingExpandCleanup(let gen, let waited) = phase, waited != openWidth else { return }

    phase = .awaitingExpandCleanup(generation: gen, openWidth: openWidth)
    handleDisplayPhase()
  }

  func settleIfMoving(openWidth: CGFloat) {
    guard isMoving else { return }

    sync(open: targetOpen, openWidth: openWidth)
  }

  func sync(open: Bool, openWidth: CGFloat) {
    lastOpenWidth = openWidth
    targetOpen = open
    generation &+= 1
    phase = .idle
    resolveHierarchy()
    clearAnimationsAndTransforms()
    fold(open ? nil : Double(rail))
    setColumnOpen(open)
    isMoving = false
    isClosed = !open

    if open {
      removeSidebarMask()
    } else {
      applyStaticClosedMask()
    }
  }

  func move(open: Bool, openWidth: CGFloat, still: Bool = DeskMotion.still) {
    lastOpenWidth = openWidth

    guard open != targetOpen || (still && (isMoving || columnOpen != open)) else { return }

    if still {
      sync(open: open, openWidth: openWidth)
      return
    }

    resolveHierarchy()

    guard let window = splitView?.window, maskTarget != nil, sidebarWrapper != nil, detailWrapper != nil,
      detailHost != nil
    else {
      sync(open: open, openWidth: openWidth)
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
        fold(nil)
        setColumnOpen(true)
        isMoving = false
        isClosed = false
        return
      }
    case .awaitingExpandCleanup:
      if !open {
        phase = .idle
        fold(Double(rail))
        setColumnOpen(false)
        isMoving = true
        isClosed = false
        animate(generation: gen, toOpen: false, openWidth: openWidth)
        return
      }
    case .animating:
      animate(generation: gen, toOpen: open, openWidth: openWidth, midSlide: true)
      return
    case .idle:
      break
    }

    if !open {
      let oldTitleMaxX = WindowLights.leadingToolbar(in: window)?.maxX

      isMoving = true
      isClosed = false
      fold(Double(rail))
      setColumnOpen(false)
      phase = .awaitingCollapseLayout(generation: gen, oldTitleMaxX: oldTitleMaxX, openWidth: openWidth)
      scheduleDisplayHook(in: window)
    } else {
      isMoving = true
      isClosed = false
      animate(generation: gen, toOpen: true, openWidth: openWidth)
    }
  }

  private func handleDisplayPhase() {
    startFocusSlide()

    guard let window = splitView?.window else { return }

    switch phase {
    case .awaitingCollapseLayout(let gen, let oldTitleMaxX, let openWidth):
      guard gen == generation else { return }
      guard let sidebarWrapper, abs(sidebarWrapper.frame.width - rail) < 2 else { return }

      let newTitleMaxX = WindowLights.leadingToolbar(in: window)?.maxX
      let titleDx: CGFloat? =
        if let old = oldTitleMaxX, let current = newTitleMaxX { old - current } else { nil }

      animate(generation: gen, toOpen: false, openWidth: openWidth, titleDx: titleDx)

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

  private func animate(
    generation gen: UInt64, toOpen: Bool, openWidth: CGFloat, titleDx: CGFloat? = nil, midSlide: Bool = false
  ) {
    guard let window = splitView?.window, let maskTarget, let detailWrapper, let detailHost else {
      sync(open: toOpen, openWidth: openWidth)
      return
    }

    let closed = Pose(detailX: 0, maskWidth: rail - SidebarPanel.inset, titleX: 0, lightsY: 0)
    let opened = Pose(
      detailX: openWidth - rail, maskWidth: openWidth - SidebarPanel.inset,
      titleX: titleDx ?? computeExpandTitleDx(in: window, openWidth: openWidth),
      lightsY: computeOpenLightsDy(in: window))
    var from = toOpen ? closed : opened

    if midSlide {
      from.detailX = detailWrapper.layer?.drawn(during: Self.detailAnimationKey).sublayerTransform.m41 ?? from.detailX
      from.maskWidth = sidebarMask.drawn(during: Self.maskAnimationKey).bounds.width
    }

    let viewers = WindowLights.leadingToolbar(in: window)?.items ?? []

    animatedToolbarViewers = viewers.map { Weak(value: $0) }
    installMasks(maskTarget: maskTarget, detailHost: detailHost, maskWidth: from.maskWidth)

    phase = .animating(generation: gen, toOpen: toOpen, openWidth: openWidth)

    commitAnimations(
      generation: gen, toOpen: toOpen, detailWrapper: detailWrapper, viewers: viewers,
      buttons: WindowLights.buttons(in: window), from: from, to: toOpen ? opened : closed, midSlide: midSlide)
  }

  private func commitAnimations(
    generation gen: UInt64, toOpen: Bool, detailWrapper: NSView, viewers: [NSView], buttons: [NSButton],
    from: Pose, to: Pose, midSlide: Bool
  ) {
    let maskHeight = max(maskTarget?.bounds.height ?? 0, 1)

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    CATransaction.setCompletionBlock { [weak self] in
      MainActor.assumeIsolated {
        self?.animationCompleted(generation: gen, toOpen: toOpen)
      }
    }

    if let detailLayer = detailWrapper.layer {
      detailLayer.sublayerTransform = CATransform3DMakeTranslation(to.detailX, 0, 0)
      detailLayer.slide(
        "sublayerTransform.translation.x", from: from.detailX, to: to.detailX, key: Self.detailAnimationKey)
    }

    if PaneStore.shared.chrome, let canvasLayer = PaneStore.shared.canvas?.layer {
      let fromCanvas = canvasLayer.drawn(during: Self.detailAnimationKey).sublayerTransform.m41

      canvasLayer.sublayerTransform = CATransform3DMakeTranslation(to.detailX, 0, 0)
      canvasLayer.slide(
        "sublayerTransform.translation.x", from: fromCanvas, to: to.detailX, key: Self.detailAnimationKey)
    }

    sidebarMask.bounds = CGRect(x: 0, y: 0, width: to.maskWidth, height: maskHeight)
    sidebarMask.slide("bounds.size.width", from: from.maskWidth, to: to.maskWidth, key: Self.maskAnimationKey)

    for viewer in viewers {
      if !viewer.wantsLayer { viewer.wantsLayer = true }
      guard let layer = viewer.layer else { continue }

      let fromX = midSlide ? layer.drawn(during: Self.toolbarAnimationKey).transform.m41 : from.titleX

      layer.transform = CATransform3DMakeTranslation(to.titleX, 0, 0)
      layer.slide("transform.translation.x", from: fromX, to: to.titleX, key: Self.toolbarAnimationKey)
    }

    for button in buttons {
      if !button.wantsLayer { button.wantsLayer = true }
      guard let layer = button.layer else { continue }

      let fromY = midSlide ? layer.drawn(during: Self.lightsAnimationKey).transform.m42 : from.lightsY

      layer.transform = CATransform3DMakeTranslation(0, to.lightsY, 0)
      layer.slide("transform.translation.y", from: fromY, to: to.lightsY, key: Self.lightsAnimationKey)
    }

    CATransaction.commit()
  }

  private func animationCompleted(generation gen: UInt64, toOpen: Bool) {
    guard gen == generation else { return }

    if toOpen {
      guard let window = splitView?.window else {
        sync(open: true, openWidth: lastOpenWidth)
        return
      }

      phase = .awaitingExpandCleanup(generation: gen, openWidth: lastOpenWidth)
      fold(nil)
      setColumnOpen(true)
      scheduleDisplayHook(in: window)
    } else {
      phase = .idle
      clearAnimationsAndTransforms()
      applyStaticClosedMask()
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

// MARK: Focus

extension SidebarSlide {
  private static let focusSidebarKey = "focusSlide.sidebarX"
  private static let focusBarKey = "focusSlide.bar"

  private var titleBar: NSView? { splitView?.window.flatMap(WindowLights.bar) }
  private var columnWidth: CGFloat { columnOpen ? lastOpenWidth : rail }

  // oxlint-disable-next-line visor/comments -- the page is laid out once, at the width it ends on, and only its layers move, so a long chat never lays out again mid-slide
  func focus(_ on: Bool, open: Bool, openWidth: CGFloat, still: Bool, travel: @escaping () -> Double) {
    let page = pageOffset

    sync(open: open, openWidth: openWidth)
    focused = on
    focusTurn &+= 1

    guard !still, sidebarHost != nil, detailWrapper != nil, let window = splitView?.window else { return restFocus() }

    focusAwaitsLayout = { page + travel() }

    if !on, sidebarHost?.isHidden == true { placeSidebar(at: -columnWidth) }

    sidebarHost?.isHidden = false
    titleBar?.isHidden = false
    scheduleDisplayHook(in: window)
  }

  private var pageOffset: CGFloat {
    detailWrapper?.layer?.drawn(during: Self.detailAnimationKey).sublayerTransform.m41 ?? 0
  }

  private func slidePage(from start: CGFloat) {
    let canvas = PaneStore.shared.chrome ? PaneStore.shared.canvas?.layer : nil

    for page in [detailWrapper?.layer, canvas].compactMap(\.self) {
      page.slide("sublayerTransform.translation.x", from: start, to: 0, key: Self.detailAnimationKey)
    }
  }

  func glidePage(from distance: CGFloat) {
    guard !isMoving, focusAwaitsLayout == nil else { return }

    resolveHierarchy()

    // oxlint-disable-next-line visor/comments -- NSSplitView and its columns clip at the page's new edge, which would cut off a page that is still on its way there
    let clipping = [splitView, detailWrapper].compactMap(\.self).filter(\.clipsToBounds)

    for view in clipping { view.clipsToBounds = false }

    CATransaction.begin()
    CATransaction.setCompletionBlock {
      MainActor.assumeIsolated {
        for view in clipping { view.clipsToBounds = true }
      }
    }
    slidePage(from: pageOffset + distance)
    CATransaction.commit()
  }

  private func startFocusSlide() {
    guard let start = focusAwaitsLayout, let sidebarWrapper, let sidebar = sidebarHost?.layer else { return }
    guard abs(sidebarWrapper.frame.width - (focused ? 0 : columnWidth)) < 2 else { return }

    focusAwaitsLayout = nil

    let turn = focusTurn
    let sidebarFrom = sidebar.drawn(during: Self.focusSidebarKey).sublayerTransform.m41
    let sidebarTo = focused ? -columnWidth : 0

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    CATransaction.setCompletionBlock { [weak self] in
      MainActor.assumeIsolated {
        guard let self, self.focusTurn == turn else { return }

        self.restFocus()
      }
    }

    placeSidebar(at: sidebarTo)
    sidebar.slide("sublayerTransform.translation.x", from: sidebarFrom, to: sidebarTo, key: Self.focusSidebarKey)
    sidebarMask.slide("position.x", from: sidebarFrom, to: sidebarTo, key: Self.focusSidebarKey)

    slidePage(from: start())

    if let titleBar, let layer = titleBar.layer {
      let from = CGFloat(layer.drawn(during: Self.focusBarKey).opacity)

      titleBar.alphaValue = focused ? 0 : 1
      layer.slide("opacity", from: from, to: titleBar.alphaValue, key: Self.focusBarKey)
    }

    CATransaction.commit()
  }

  private func restFocus() {
    focusAwaitsLayout = nil
    placeSidebar(at: focused ? -columnWidth : 0)
    sidebarHost?.isHidden = focused
    titleBar?.alphaValue = focused ? 0 : 1
    titleBar?.isHidden = focused
    hiddenBar = focused ? titleBar : nil
  }

  private func placeSidebar(at x: CGFloat) {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    sidebarHost?.layer?.sublayerTransform = CATransform3DMakeTranslation(x, 0, 0)
    sidebarMask.position.x = x
    CATransaction.commit()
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

    // oxlint-disable-next-line visor/comments -- NavigationSplitView paints glass inside its sidebar column, so it stays as invisible geometry and SidebarLayerHost draws the sidebar
    if let foundWrapper, sidebarHost != nil, foundWrapper.alphaValue != 0 {
      foundWrapper.alphaValue = 0
    }

    if let foundSplit, let foundWrapper {
      let detail = foundSplit.arrangedSubviews.first { $0 !== foundWrapper }

      detailWrapper = detail
      detailHost = detail?.subviews.first
    }
  }

  private func installMasks(maskTarget: NSView, detailHost: NSView, maskWidth: CGFloat) {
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

  private func applyStaticClosedMask() {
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
      guard let layer = entry.value?.layer else { continue }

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
      let hook = DisplayPassHook(frame: NSRect(x: 0, y: 0, width: 1, height: 1))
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

  private func removeObservers() {
    for observer in [resizeObserver, splitObserver].compactMap(\.self) {
      NotificationCenter.default.removeObserver(observer)
    }

    resizeObserver = nil
    splitObserver = nil
  }

  private func installObservers(for window: NSWindow?) {
    removeObservers()

    guard let window else { return }

    let center = NotificationCenter.default

    resizeObserver = center.addObserver(
      forName: NSWindow.didResizeNotification, object: window, queue: .main
    ) { [weak self] _ in
      MainActor.assumeIsolated {
        guard let self else { return }

        if self.focused, self.focusAwaitsLayout == nil { self.restFocus() }

        if self.isMoving {
          self.sync(open: self.targetOpen, openWidth: self.lastOpenWidth)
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

  private func computeOpenLightsDy(in window: NSWindow) -> CGFloat {
    guard let bar = WindowLights.buttons(in: window).first?.superview else { return 0 }

    let delta = (SidebarPanel.inset + SidebarPanel.headerCenter) - WindowLights.foldedRow

    return bar.isFlipped ? delta : -delta
  }

  private func computeExpandTitleDx(in window: NSWindow, openWidth: CGFloat) -> CGFloat {
    guard let first = WindowLights.leadingToolbar(in: window)?.firstItem else { return 0 }

    // oxlint-disable-next-line visor/comments -- AppKit places the first detail toolbar item 4 pt past the sidebar split
    return max((openWidth + 4) - (first.frame.minX + WindowLights.span), 0)
  }
}
