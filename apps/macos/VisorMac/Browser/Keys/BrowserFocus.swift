import AppKit
import SwiftUI
import VisorKit

enum BrowserFocus {
  private static var taken: Set<UInt16> = []
  private static var keyUps: Any?

  static func keys(_ responder: NSResponder?) -> BrowserPageKeys? {
    var ancestor = responder as? NSView

    while let view = ancestor {
      if let host = view as? BrowserTabHost { return host.keys }

      ancestor = view.superview
    }

    return nil
  }

  // oxlint-disable-next-line visor/comments -- AppKit sends a key's release to the first responder even when its press was taken
  /// A page that never got a key's press shouldn't hear its release either.
  static func pressed(_ event: NSEvent, taken took: Bool) {
    guard took, Keyboard.shared.preferences.vim, keys(event.window?.firstResponder) != nil else {
      taken.remove(event.keyCode)

      return
    }

    taken.insert(event.keyCode)

    guard keyUps == nil else { return }

    keyUps = NSEvent.addLocalMonitorForEvents(matching: .keyUp) { event in
      let swallows = MainActor.assumeIsolated {
        guard taken.remove(event.keyCode) != nil else { return false }

        VimGlide.shared.lifted(event)

        return keys(event.window?.firstResponder) != nil
      }

      return swallows ? nil : event
    }
  }

  static func move(_ side: PaneSide, in window: NSWindow) -> (() -> Void)? {
    guard let session = PaneStore.shared.shownBrowser else { return nil }

    if let start = start(of: session, in: window) {
      return switch side {
      case .up: { landOnBar(in: window) }
      case .down where !start.holdsKeys: { start.land() }
      default: nil
      }
    }

    let stop: BrowserStop =
      if editsAddress(in: window) {
        .bar
      } else if keys(window.firstResponder) != nil {
        .page
      } else {
        side == .down ? .bar : .page
      }

    return switch stop.next(side, hasPage: page(of: session, in: window) != nil) {
    case .bar: { landOnBar(in: window) }
    case .page: { landOnPage(of: session, in: window) }
    case nil: nil
    }
  }

  static func shownPage(of session: BrowserSession, in window: NSWindow) -> NSView? {
    page(of: session, in: window).flatMap(keyView)
  }

  static func editsAddress(in window: NSWindow) -> Bool {
    PaneStore.shared.shownBrowser != nil && TextVim.shared.editableTextView(window.firstResponder) != nil
  }

  @discardableResult
  static func arrive(in window: NSWindow?) -> Bool {
    guard Keyboard.shared.preferences.vim, let window, let session = PaneStore.shared.shownBrowser else { return false }

    if let start = start(of: session, in: window) {
      start.land()
    } else if page(of: session, in: window) != nil {
      landOnPage(of: session, in: window)
    } else {
      landOnBar(in: window)
    }

    return true
  }

  static func landOnBar(address: Bool = false, in window: NSWindow) {
    let session = PaneStore.shared.shownBrowser

    VimControls.shared.land(
      on: .browserBar, in: window, at: address ? VimControls.field : MediaBar.control,
      around: VimControls.Around(
        origin: session.flatMap { start(of: $0, in: window)?.keys }
          ?? session?.shown.flatMap { keyView(in: $0.hosts.page) },
        move: { side in
          guard side == .up || side == .down else { return false }

          if side == .down, let session, let start = start(of: session, in: window) {
            VimControls.shared.leave(restoring: false)
            start.land()
          } else if side == .down, let session, page(of: session, in: window) != nil {
            VimControls.shared.leave(restoring: true)
            landOnPage(of: session, in: window)
          } else {
            PaneKeys.navigate(side)
          }

          return true
        },
        pressed: {
          DispatchQueue.main.async {
            guard window.firstResponder === window, let session else { return }

            if let start = start(of: session, in: window) {
              start.land()
            } else {
              follow(session.shown?.hosts, in: window)
            }
          }
        },
        escaped: { if $0 == MediaBar.control { session?.shown?.media.notNow() } }))
  }

  static func follow(_ hosts: BrowserPageHosts?, in window: NSWindow?) {
    guard let window, let hosts, let view = keyView(in: hosts.page) else { return }

    window.makeFirstResponder(view)
    VimFocus.shared.syncResponder(in: window)
  }

  private static func start(of session: BrowserSession, in window: NSWindow) -> BrowserStart? {
    guard let tab = session.shown, tab.address == nil, tab.start.canLand(in: window) else { return nil }

    return tab.start
  }

  private static func landOnPage(of session: BrowserSession, in window: NSWindow) {
    guard let tab = session.shown, let view = keyView(in: tab.hosts.page) else { return }

    let store = PaneStore.shared

    window.makeFirstResponder(view)
    tab.keys.landed()
    VimFocus.shared.land(on: store.keyed != nil || store.chrome ? .pane(store.active.id) : .content, in: window)
  }

  // oxlint-disable-next-line visor/comments -- AppKit's hit test sees the SwiftUI start and error pages drawn over Chromium's view
  /// The shown tab's page, unless the start page or an error covers it, or it crashed and left no view to type in.
  private static func page(of session: BrowserSession, in window: NSWindow) -> NSView? {
    guard let page = session.shown?.hosts.page, page.window === window, !page.isHiddenOrHasHiddenAncestor,
      keyView(in: page) != nil
    else { return nil }

    let frame = page.convert(page.bounds, to: nil)
    let hit = window.contentView?.superview?.hitTest(CGPoint(x: frame.midX, y: frame.midY))

    return hit?.isDescendant(of: page) == true ? page : nil
  }

  private static func keyView(in view: NSView) -> NSView? {
    for child in view.subviews where !child.isHidden {
      if let found = keyView(in: child) { return found }
    }

    return view.acceptsFirstResponder ? view : nil
  }
}

struct BrowserModeBadge: View {
  let tab: BrowserTab
  @Environment(Keyboard.self) private var keyboard
  @Environment(VimFocus.self) private var vimFocus

  var body: some View {
    if keyboard.preferences.vim, holdsKeys, let mode = tab.keys.state.mode {
      VimModeBadge(mode: mode).allowsHitTesting(false)
    }
  }

  // oxlint-disable-next-line visor/comments -- AppKit's first responder isn't observable
  /// Reads the window's first responder, which nothing observes, so it follows `revision`.
  private var holdsKeys: Bool {
    _ = vimFocus.revision

    return BrowserFocus.keys(tab.hosts.page.window?.firstResponder) === tab.keys
  }
}
