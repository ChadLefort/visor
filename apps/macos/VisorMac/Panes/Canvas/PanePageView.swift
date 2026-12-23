import AppKit
import SwiftUI
import VisorKit

/// One pane's page. It moves with its pane between the canvas and a window of its own, so neither builds it again.
typealias PanePageView = NSHostingView<ModifiedContent<PaneRoot, PaneEnvironment>>

// oxlint-disable-next-line visor/comments -- SwiftUI draws a change a pass after AppKit has moved the view
/// A pane's edge, apart from its page so the canvas can hide it in the very frame a move starts.
final class PaneEdgeView: NSHostingView<PaneEdge> {
  convenience init(_ pane: PaneID) {
    self.init(rootView: PaneEdge(pane: pane))
    sizingOptions = []
    safeAreaRegions = []
  }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }
}

struct PaneHandedPage {
  let page: PanePageView
  let responder: NSView?
}

extension PanePageView {
  convenience init(_ model: PaneModel, in environment: PaneEnvironment) {
    self.init(rootView: PaneRoot(model: model).modifier(environment))
  }

  // oxlint-disable-next-line visor/comments -- NSHostingView bridges toolbar items to its window by default
  /// A docked pane's page keeps its controls in its own bar, so nothing of it goes to the window's toolbar. In a
  /// window of its own they go there.
  func settle(floating: Bool) {
    sizingOptions = floating ? .standardBounds : []
    safeAreaRegions = floating ? .all : []
    sceneBridgingOptions = floating ? [.toolbars] : []
  }

  func takeKeys(for model: PaneModel?, last: NSView?) -> Bool {
    guard let window else { return false }

    if model?.showsLiveTerminal == true,
      let terminal = Self.terminal(in: self, activeOnly: true) ?? Self.terminal(in: self, activeOnly: false),
      window.makeFirstResponder(terminal)
    {
      return true
    }

    if let last, last.window === window, last.isDescendant(of: self), !last.isHiddenOrHasHiddenAncestor,
      window.makeFirstResponder(last)
    {
      return true
    }

    if let session = model?.browserPane?.session, let web = BrowserFocus.shownPage(of: session, in: window),
      window.makeFirstResponder(web)
    {
      return true
    }

    return window.makeFirstResponder(self)
  }

  private static func terminal(in view: NSView, activeOnly: Bool) -> TerminalCanvas? {
    if let canvas = view as? TerminalCanvas, !activeOnly || canvas.wantsKeys { return canvas }

    for child in view.subviews {
      if let found = terminal(in: child, activeOnly: activeOnly) { return found }
    }

    return nil
  }
}
