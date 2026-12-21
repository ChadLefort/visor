import AppKit
import QuartzCore
import SwiftUI

extension View {
  func windowChrome(sidebar: Bool, rail: CGFloat) -> some View {
    background { WindowChrome(sidebar: sidebar, expanded: Keyboard.shared.sidebarShown, rail: rail) }
  }
}

enum WindowLights {
  static let gap: CGFloat = 20
  static let span: CGFloat = 60
}

private struct WindowChrome: NSViewRepresentable {
  let sidebar: Bool
  let expanded: Bool
  let rail: CGFloat

  func makeNSView(context: Context) -> ChromeView { ChromeView() }

  func updateNSView(_ view: ChromeView, context: Context) {
    let toggled = view.expanded != expanded

    view.sidebar = sidebar
    view.expanded = expanded

    if toggled, !context.environment.accessibilityReduceMotion { view.slideColumns() }

    view.rail = rail
    view.apply()
    view.scheduleDisplaySync()
  }
}

private final class LightsDisplayHook: NSView {
  var onDisplay: (() -> Void)?

  override init(frame: NSRect) {
    super.init(frame: frame)
    wantsLayer = true
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError() }

  override var wantsUpdateLayer: Bool { true }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  override func viewWillDraw() {
    super.viewWillDraw()
    onDisplay?()
  }

  override func updateLayer() {
    onDisplay?()
  }
}

private final class ChromeView: NSView {
  // oxlint-disable-next-line visor/comments -- the macOS unified toolbar is 52 pt tall
  /// AppKit's toolbar is 52 pt where the board's header is 64.
  private static let lightsRow: CGFloat = 26
  // oxlint-disable-next-line visor/comments -- macOS standard window buttons sit 20 pt apart center-to-center
  private static let defaultStep: CGFloat = 20

  var sidebar = true
  var expanded = true
  var rail: CGFloat = 0
  private var placing = false
  private var step: CGFloat = 0
  private let splits = NSHashTable<NSSplitView>.weakObjects()
  private var observedButtons: [NSView] = []
  private weak var observedBar: NSView?
  private var displayHook: LightsDisplayHook?

  deinit {
    NotificationCenter.default.removeObserver(self)
  }

  override func viewWillMove(toWindow newWindow: NSWindow?) {
    super.viewWillMove(toWindow: newWindow)

    if newWindow == nil { detach() }
  }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    attach()
  }

  private func detach() {
    NotificationCenter.default.removeObserver(self)
    observedButtons = []
    observedBar = nil
    displayHook?.removeFromSuperview()
    displayHook = nil
  }

  private func attach() {
    detach()

    guard let window else { return }

    let center = NotificationCenter.default

    center.addObserver(self, selector: #selector(reposition), name: NSWindow.didResizeNotification, object: window)
    center.addObserver(
      self, selector: #selector(reposition), name: NSWindow.willExitFullScreenNotification, object: window)
    center.addObserver(
      self, selector: #selector(reposition), name: NSWindow.didExitFullScreenNotification, object: window)
    // oxlint-disable-next-line visor/comments -- NSSplitView adds a divider per new column
    // A column opening, as a details drawer, brings a divider of its own.
    center.addObserver(
      self, selector: #selector(splitResized), name: NSSplitView.didResizeSubviewsNotification, object: nil)

    if let root = window.contentView { keepSplits(in: root) }

    apply()
  }

  @objc private func reposition(_ notification: Notification) {
    apply()
    scheduleDisplaySync()
  }

  @objc private func splitResized(_ notification: Notification) {
    sized(notification.object as? NSSplitView)
  }

  @objc private func buttonFrameChanged(_ notification: Notification) {
    guard !placing, sidebar, let window, !window.styleMask.contains(.fullScreen) else { return }

    if let bar = Self.buttons(in: window).first?.superview, displayHook?.superview !== bar {
      attachHook(to: bar)
    }

    // oxlint-disable-next-line visor/comments -- _NSThemeWidget ignores re-entrant setFrameOrigin during layout
    // Defer repositioning to NSDisplayCycle's display phase in the same commit, after layout clears re-entrancy.
    scheduleDisplaySync()
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI sets a split column's new width without animating it
  /// SwiftUI hands the split view the sidebar's new width with no animation, so the layout it causes runs in an
  /// animation group that lets AppKit move the columns there over the panel's duration.
  func slideColumns() {
    guard let root = window?.contentView else { return }

    NSAnimationContext.runAnimationGroup { context in
      context.duration = DeskMotion.panelDuration
      context.timingFunction = CAMediaTimingFunction(controlPoints: 0.2, 0, 0, 1)
      context.allowsImplicitAnimation = true
      root.layoutSubtreeIfNeeded()
    }
  }

  func scheduleDisplaySync() {
    guard sidebar, let hook = displayHook else { return }

    hook.needsDisplay = true
    hook.layer?.setNeedsDisplay()
  }

  private func attachHook(to bar: NSView) {
    displayHook?.removeFromSuperview()
    let hook = LightsDisplayHook(frame: NSRect(x: 0, y: 0, width: 1, height: 1))
    hook.onDisplay = { [weak self] in self?.apply() }
    bar.addSubview(hook)
    displayHook = hook
  }

  private func watch(buttons: [NSButton], in bar: NSView) {
    let tracked: [NSView] = buttons + [bar]
    let sameTargets =
      observedBar === bar && observedButtons.count == tracked.count
      && zip(observedButtons, tracked).allSatisfy { $0 === $1 }

    if !sameTargets {
      let center = NotificationCenter.default

      for old in observedButtons {
        center.removeObserver(self, name: NSView.frameDidChangeNotification, object: old)
      }

      for view in tracked {
        view.postsFrameChangedNotifications = true
        center.addObserver(
          self, selector: #selector(buttonFrameChanged), name: NSView.frameDidChangeNotification, object: view)
      }

      observedButtons = tracked
      observedBar = bar
    }

    if displayHook?.superview !== bar { attachHook(to: bar) }
  }

  private func sized(_ split: NSSplitView?) {
    guard let split, split.window == nil || split.window === window else { return }

    splits.add(split)
    apply()
    scheduleDisplaySync()
  }

  private func keepSplits(in view: NSView) {
    for child in view.subviews {
      if let split = child as? NSSplitView { splits.add(split) }

      keepSplits(in: child)
    }
  }

  func apply() {
    guard !placing, let window else { return }

    placing = true
    defer { placing = false }

    for split in splits.allObjects where split.window === window { Self.hideSeams(of: split) }

    guard sidebar, !window.styleMask.contains(.fullScreen) else { return }

    let buttons = Self.buttons(in: window)

    guard buttons.count == 3, let bar = buttons[0].superview else { return }

    watch(buttons: buttons, in: bar)

    if step <= 0 {
      let first = buttons[1].frame.minX - buttons[0].frame.minX
      let second = buttons[2].frame.minX - buttons[1].frame.minX

      if first > 0, abs(first - second) < 1 { step = first }
    }

    let spacing = step > 0 ? step : Self.defaultStep
    let size = buttons[0].frame.size
    let row = expanded ? SidebarView.panelInset + SidebarView.headerCenter : Self.lightsRow
    let target = bar.convert(
      CGPoint(x: rail + WindowLights.gap + size.width / 2, y: window.frame.height - row), from: nil)
    let placed = CGPoint(x: (target.x - size.width / 2).rounded(), y: (target.y - size.height / 2).rounded())
    let origins = (0..<3).map { CGPoint(x: placed.x + spacing * CGFloat($0), y: placed.y) }

    let displaced = zip(buttons, origins).contains { button, origin in
      button.frame.origin != origin || button.layer?.animationKeys()?.isEmpty == false
    }

    guard displaced else { return }

    CATransaction.begin()
    CATransaction.setDisableActions(true)

    for (button, origin) in zip(buttons, origins) {
      button.layer?.removeAllAnimations()

      if button.frame.origin != origin { button.setFrameOrigin(origin) }
    }

    CATransaction.commit()
  }

  private static func buttons(in window: NSWindow) -> [NSButton] {
    [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton].compactMap {
      window.standardWindowButton($0)
    }
  }

  // oxlint-disable-next-line visor/comments -- NSSplitView draws column seams
  /// AppKit draws a hairline and a shadow where each column of a split view meets the next.
  private static func hideSeams(of split: NSSplitView) {
    for part in split.subviews {
      let kind = NSStringFromClass(type(of: part))

      // oxlint-disable-next-line visor/comments -- NSSplitView toggles its seam views itself
      // AppKit shows and hides these itself as columns open and close, so they go clear rather than hidden.
      if seams.contains(kind) { part.alphaValue = 0 }

      // oxlint-disable-next-line visor/comments -- NSSplitViewItem glass draws an edge rim
      // A column's own glass draws a rim along its edges, the dark line beside the sidebar, in a backdrop layer
      // beside the one showing the column's views.
      guard kind == "_NSSplitViewItemViewWrapper" else { continue }

      for case let glass as NSGlassEffectView in part.subviews {
        guard let content = glass.contentView else { continue }

        for layered in glass.subviews where !content.isDescendant(of: layered) { layered.layer.map(hideBackdrops) }
      }
    }
  }

  private static func hideBackdrops(in layer: CALayer) {
    if NSStringFromClass(type(of: layer)) == "CABackdropLayer" {
      if !layer.isHidden { layer.isHidden = true }
    } else {
      layer.sublayers?.forEach(hideBackdrops)
    }
  }

  private static let seams: Set<String> = ["NSSplitDividerView", "_NSSplitViewShadowView"]
}
