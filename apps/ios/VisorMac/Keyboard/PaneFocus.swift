import AppKit

// oxlint-disable-next-line visor/comments -- SwiftUI split view and inspector focus behaviour
/// SwiftUI keeps each column in an item of the split view behind `NavigationSplitView` and `inspector`, and gives
/// the first control in one the keys when its view takes them.
enum PaneFocus {
  enum Pane {
    case sidebar, content, inspector
  }

  static func focus(_ pane: Pane) {
    guard let window = NSApp.keyWindow, let item = columns(in: window).first(where: { kind($0) == pane }) else {
      return
    }

    give(item, in: window)
  }

  static func step(_ by: Int) {
    guard let window = NSApp.keyWindow else { return }

    let shown = columns(in: window)
    let responder = window.firstResponder as? NSView
    let at = shown.firstIndex { item in responder?.isDescendant(of: item.viewController.view) == true } ?? 0
    let next = at + by

    if shown.indices.contains(next) { give(shown[next], in: window) }
  }

  private static func kind(_ item: NSSplitViewItem) -> Pane {
    switch item.behavior {
    case .sidebar: .sidebar
    case .inspector: .inspector
    default: .content
    }
  }

  private static func columns(in window: NSWindow) -> [NSSplitViewItem] {
    guard let root = window.contentView else { return [] }

    return controllers(in: root)
      .flatMap(\.splitViewItems)
      .filter { !$0.isCollapsed && !$0.viewController.view.isHidden && controllers(in: $0.viewController.view).isEmpty }
      .sorted { origin($0) < origin($1) }
  }

  private static func controllers(in view: NSView) -> [NSSplitViewController] {
    view.subviews.flatMap { child -> [NSSplitViewController] in
      if let split = child as? NSSplitView, let controller = split.delegate as? NSSplitViewController {
        return [controller] + controllers(in: split)
      }

      return controllers(in: child)
    }
  }

  private static func origin(_ item: NSSplitViewItem) -> CGFloat {
    item.viewController.view.convert(CGPoint.zero, to: nil).x
  }

  private static func give(_ item: NSSplitViewItem, in window: NSWindow) {
    let view = item.viewController.view

    window.makeFirstResponder(firstKeyView(in: view) ?? view)
  }

  private static func firstKeyView(in view: NSView) -> NSView? {
    if view.canBecomeKeyView, view.acceptsFirstResponder { return view }

    for child in view.subviews where !child.isHidden {
      if let found = firstKeyView(in: child) { return found }
    }

    return nil
  }
}
