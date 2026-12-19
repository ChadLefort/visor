import AppKit
import SwiftUI

extension View {
  func windowChrome(sidebar: Bool, rail: CGFloat?) -> some View {
    background { WindowChrome(sidebar: sidebar, rail: rail) }
  }
}

enum WindowLights {
  static let gap: CGFloat = 20
  static let span: CGFloat = 60
}

private struct WindowChrome: NSViewRepresentable {
  let sidebar: Bool
  let rail: CGFloat?

  func makeNSView(context: Context) -> ChromeView { ChromeView() }

  func updateNSView(_ view: ChromeView, context: Context) {
    view.sidebar = sidebar
    view.rail = rail
    view.apply()
  }
}

private final class ChromeView: NSView {
  // oxlint-disable-next-line visor/comments -- the macOS unified toolbar is 52 pt tall
  /// AppKit's toolbar is 52 pt where the board's header is 64.
  private static let firstLight = CGPoint(x: 33, y: 26)

  var sidebar = true
  var rail: CGFloat?
  private var observers: [NSObjectProtocol] = []
  private let splits = NSHashTable<NSSplitView>.weakObjects()

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    observers.forEach(NotificationCenter.default.removeObserver)
    observers = []

    guard let window, let close = window.standardWindowButton(.closeButton) else { return }

    // oxlint-disable-next-line visor/comments -- AppKit relayouts title bar buttons
    // AppKit lays the buttons out again whenever the title bar changes: on resizing, on leaving full screen and when
    // the toolbar's items change, so they go back each time they move.
    close.postsFrameChangedNotifications = true

    let center = NotificationCenter.default
    let moved: [(NSNotification.Name, AnyObject)] = [
      (NSView.frameDidChangeNotification, close),
      (NSWindow.didResizeNotification, window),
      (NSWindow.didExitFullScreenNotification, window),
    ]

    // oxlint-disable-next-line visor/comments -- AppKit frame notifications fire mid-layout
    // AppKit posts these partway through laying the title bar out, and sets the buttons' frames again after, so they
    // move once it's done.
    observers = moved.map { name, object in
      center.addObserver(forName: name, object: object, queue: .main) { [weak self] _ in
        Task { @MainActor in self?.apply() }
      }
    }
    // oxlint-disable-next-line visor/comments -- NSSplitView adds a divider per new column
    // A column opening, as a details drawer, brings a divider of its own.
    observers.append(
      center.addObserver(forName: NSSplitView.didResizeSubviewsNotification, object: nil, queue: .main) {
        [weak self] posted in
        let split = posted.object as? NSSplitView

        MainActor.assumeIsolated { self?.sized(split) }
      })

    if let root = window.contentView { keepSplits(in: root) }

    apply()
  }

  private func sized(_ split: NSSplitView?) {
    guard let split, split.window == nil || split.window === window else { return }

    splits.add(split)
    apply()
  }

  private func keepSplits(in view: NSView) {
    for child in view.subviews {
      if let split = child as? NSSplitView { splits.add(split) }

      keepSplits(in: child)
    }
  }

  func apply() {
    guard let window else { return }

    for split in splits.allObjects where split.window === window { Self.hideSeams(of: split) }

    guard sidebar, !window.styleMask.contains(.fullScreen) else { return }

    let buttons = [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton].compactMap {
      window.standardWindowButton($0)
    }

    guard buttons.count == 3, let bar = buttons[0].superview else { return }

    let step = buttons[1].frame.minX - buttons[0].frame.minX
    let size = buttons[0].frame.size
    let first = rail.map { CGPoint(x: $0 + WindowLights.gap + size.width / 2, y: Self.firstLight.y) } ?? Self.firstLight
    let target = bar.convert(CGPoint(x: first.x, y: window.frame.height - first.y), from: nil)
    let placed = CGPoint(x: (target.x - size.width / 2).rounded(), y: (target.y - size.height / 2).rounded())

    guard buttons[0].frame.origin != placed else { return }

    for (index, button) in buttons.enumerated() {
      button.setFrameOrigin(CGPoint(x: placed.x + step * CGFloat(index), y: placed.y))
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
