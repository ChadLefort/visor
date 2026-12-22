import AppKit
import QuartzCore
import SwiftUI

extension View {
  func windowChrome(sidebar: Bool) -> some View {
    background { WindowChromeObserver(sidebar: sidebar) }
  }

  func windowLightsClearance(forBack: Bool = false) -> some View {
    modifier(WindowLightsClearance(forBack: forBack))
  }
}

enum WindowLights {
  static let gap: CGFloat = 20
  static let span: CGFloat = 60
  // oxlint-disable-next-line visor/comments -- the macOS unified toolbar is 52 pt tall
  static let foldedRow: CGFloat = 26

  struct LeadingToolbar {
    let items: [NSView]
    let firstItem: NSView
    let maxX: CGFloat
  }

  @MainActor
  static func buttons(in window: NSWindow) -> [NSButton] {
    [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton].compactMap {
      window.standardWindowButton($0)
    }
  }

  @MainActor
  static func leadingToolbar(in window: NSWindow) -> LeadingToolbar? {
    guard let toolbar = toolbarView(in: window) else { return nil }

    let viewers = collectViews(named: "NSToolbarItemViewer", in: toolbar)
      .filter { !$0.isHidden && $0.frame.width > 0 }
      .sorted { $0.frame.minX < $1.frame.minX }

    guard let flexIndex = viewers.firstIndex(where: isFlexibleSpace), flexIndex > 0 else { return nil }

    let leading = Array(viewers[..<flexIndex])
    let flex = viewers[flexIndex]

    guard let first = leading.first else { return nil }

    let platters = collectViews(named: "NSToolbarPlatterView", in: toolbar).filter {
      !$0.isHidden && $0.frame.width > 0 && $0.frame.minX < flex.frame.minX
    }
    let maxX = leading.last?.frame.maxX ?? first.frame.maxX

    return LeadingToolbar(items: leading + platters, firstItem: first, maxX: maxX)
  }

  @MainActor
  static func allAnimatedToolbarViews(in window: NSWindow) -> [NSView] {
    guard let toolbar = toolbarView(in: window) else { return [] }

    return collectViews(named: "NSToolbarItemViewer", in: toolbar)
      + collectViews(named: "NSToolbarPlatterView", in: toolbar)
  }

  @MainActor
  private static func toolbarView(in window: NSWindow) -> NSView? {
    guard let bar = buttons(in: window).first?.superview else { return nil }

    return bar.subviews.first { NSStringFromClass(type(of: $0)) == "NSToolbarView" }
  }

  @MainActor
  private static func isFlexibleSpace(_ viewer: NSView) -> Bool {
    viewer.subviews.contains { NSStringFromClass(type(of: $0)).contains("FlexibleSpace") }
  }

  @MainActor
  private static func collectViews(named className: String, in view: NSView) -> [NSView] {
    if NSStringFromClass(type(of: view)) == className { return [view] }

    return view.subviews.flatMap { collectViews(named: className, in: $0) }
  }
}

private struct WindowLightsClearance: ViewModifier {
  let forBack: Bool
  @Environment(\.paneModel) private var pane
  @Environment(AppModel.self) private var app
  @Environment(DrawerWidths.self) private var drawers
  @Environment(Keyboard.self) private var keyboard
  @Environment(PaneStore.self) private var paneStore

  func body(content: Content) -> some View {
    let needed = pane == nil && !drawers.slide.columnOpen && !keyboard.focusing
    let takes = needed && (forBack || !hasBackButton)

    content.padding(.leading, takes ? WindowLights.span : 0)
  }

  private var hasBackButton: Bool {
    guard !paneStore.chrome else { return false }

    let docked = paneStore.docked.navigation
    let place = docked.shown(among: app.tabs)
    let path = docked.paths[place] ?? []

    guard let top = path.last else { return false }

    switch top {
    case .conversation, .linked: return path.first != top
    default: return true
    }
  }
}

private struct WindowChromeObserver: View {
  let sidebar: Bool
  @Environment(DrawerWidths.self) private var drawers

  var body: some View {
    WindowChrome(sidebar: sidebar, expanded: drawers.slide.columnOpen)
  }
}

private struct WindowChrome: NSViewRepresentable {
  let sidebar: Bool
  let expanded: Bool

  func makeNSView(context: Context) -> ChromeView { ChromeView() }

  func updateNSView(_ view: ChromeView, context: Context) {
    view.sidebar = sidebar
    view.expanded = expanded
    view.apply()
    view.scheduleDisplaySync()
  }
}

private final class ChromeView: NSView {
  // oxlint-disable-next-line visor/comments -- macOS standard window buttons sit 20 pt apart center-to-center
  private static let defaultStep: CGFloat = 20

  var sidebar = true
  var expanded = true
  private var placing = false
  private var step: CGFloat = 0
  private let splits = NSHashTable<NSSplitView>.weakObjects()
  private var observedButtons: [NSView] = []
  private weak var observedBar: NSView?
  private var displayHook: DisplayPassHook?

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
      self, selector: #selector(reposition), name: NSWindow.didEnterFullScreenNotification, object: window)
    center.addObserver(
      self, selector: #selector(reposition), name: NSWindow.didBecomeKeyNotification, object: window)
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

    if let bar = WindowLights.buttons(in: window).first?.superview, displayHook?.superview !== bar {
      attachHook(to: bar)
    }

    // oxlint-disable-next-line visor/comments -- _NSThemeWidget ignores re-entrant setFrameOrigin during layout
    // Defer repositioning to NSDisplayCycle's display phase in the same commit, after layout clears re-entrancy.
    scheduleDisplaySync()
  }

  func scheduleDisplaySync() {
    guard sidebar, let hook = displayHook else { return }

    hook.needsLayout = true
    hook.needsDisplay = true
    hook.layer?.setNeedsDisplay()
  }

  private func attachHook(to bar: NSView) {
    displayHook?.removeFromSuperview()
    let hook = DisplayPassHook(frame: NSRect(x: 0, y: 0, width: 1, height: 1))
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

    if window.styleMask.contains(.fullScreen) { return Self.clearSidebarBar(in: window) }

    guard sidebar else { return }

    let buttons = WindowLights.buttons(in: window)

    guard buttons.count == 3, let bar = buttons[0].superview else { return }

    watch(buttons: buttons, in: bar)

    if step <= 0 {
      let first = buttons[1].frame.minX - buttons[0].frame.minX
      let second = buttons[2].frame.minX - buttons[1].frame.minX

      if first > 0, abs(first - second) < 1 { step = first }
    }

    let spacing = step > 0 ? step : Self.defaultStep
    let size = buttons[0].frame.size
    let row = expanded ? SidebarPanel.inset + SidebarPanel.headerCenter : WindowLights.foldedRow
    let target = bar.convert(
      CGPoint(x: SidebarPanel.railEdge + WindowLights.gap + size.width / 2, y: window.frame.height - row), from: nil)
    let placed = CGPoint(x: (target.x - size.width / 2).rounded(), y: (target.y - size.height / 2).rounded())
    let origins = (0..<3).map { CGPoint(x: placed.x + spacing * CGFloat($0), y: placed.y) }

    let displaced = zip(buttons, origins).contains { button, origin in
      button.frame.origin != origin || Self.hasForeignAnimations(button.layer)
    }

    guard displaced else { return }

    CATransaction.begin()
    CATransaction.setDisableActions(true)

    for (button, origin) in zip(buttons, origins) {
      if let layer = button.layer, let keys = layer.animationKeys() {
        for key in keys where key != SidebarSlide.lightsAnimationKey { layer.removeAnimation(forKey: key) }
      }

      if button.frame.origin != origin { button.setFrameOrigin(origin) }
    }

    CATransaction.commit()
  }

  private static func hasForeignAnimations(_ layer: CALayer?) -> Bool {
    guard let keys = layer?.animationKeys() else { return false }

    return keys.contains { $0 != SidebarSlide.lightsAnimationKey }
  }

  // oxlint-disable-next-line visor/comments -- AppKit moves the title bar into a window over this one in full screen
  /// Full screen moves the title bar into a window over this one, and that window's content view paints a solid
  /// layer of its own over the sidebar's column, which covers the sidebar's top row.
  private static func clearSidebarBar(in window: NSWindow) {
    guard let bar = WindowLights.buttons(in: window).first?.superview?.superview?.superview, bar.window !== window
    else { return }

    if !bar.subviews.contains(where: { $0 is ClicksThrough }) {
      bar.addSubview(ClicksThrough(to: window, filling: bar), positioned: .below, relativeTo: nil)
    }

    CATransaction.begin()
    CATransaction.setDisableActions(true)

    for strip in bar.layer?.sublayers ?? [] where strip.delegate === bar { strip.opacity = 0 }

    CATransaction.commit()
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

// oxlint-disable-next-line visor/comments -- the full screen title bar window takes clicks meant for the page under it
/// The title bar's own window lies over the page in full screen and takes every click in its strip, so the ones that
/// land between its toolbar items go on to the page.
private final class ClicksThrough: NSView {
  private weak var page: NSWindow?

  init(to page: NSWindow, filling bar: NSView) {
    self.page = page
    super.init(frame: bar.bounds)
    autoresizingMask = [.width, .height]
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

  override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

  override func mouseDown(with event: NSEvent) { pass(event) }

  override func mouseDragged(with event: NSEvent) { pass(event) }

  override func mouseUp(with event: NSEvent) { pass(event) }

  override func rightMouseDown(with event: NSEvent) { pass(event) }

  override func rightMouseUp(with event: NSEvent) { pass(event) }

  private func pass(_ event: NSEvent) {
    guard let page, let window else { return }

    let place = page.convertPoint(fromScreen: window.convertPoint(toScreen: event.locationInWindow))
    let passed = NSEvent.mouseEvent(
      with: event.type, location: place, modifierFlags: event.modifierFlags, timestamp: event.timestamp,
      windowNumber: page.windowNumber, context: nil, eventNumber: event.eventNumber, clickCount: event.clickCount,
      pressure: event.pressure)

    if let passed { page.sendEvent(passed) }
  }
}
