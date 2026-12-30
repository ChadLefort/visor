#if os(macOS)
  import AppKit
  import SwiftUI

  extension View {
    // oxlint-disable-next-line visor/comments -- a macOS NavigationStack keeps covered pages mounted, and changing the stack's opacity shows them again
    /// A page under another one hides itself, since the stack doesn't always do it.
    func shownOnTop(_ top: Bool) -> some View {
      opacity(top ? 1 : 0)
        .allowsHitTesting(top)
        .accessibilityHidden(!top)
        .environment(\.vimCovered, !top)
        .transformEnvironment(\.paneShown) { $0 = $0 && top }
        .background { PageKeys(top: top) }
    }
  }

  private struct PageKeys: NSViewRepresentable {
    let top: Bool

    func makeNSView(context: Context) -> PageKeysView { PageKeysView(top: top) }

    func updateNSView(_ view: PageKeysView, context: Context) { view.top = top }
  }

  // oxlint-disable-next-line visor/comments -- AppKit leaves the first responder alone when SwiftUI hides the view that has it
  /// A covered page stays in the window, so its field would keep the keys and take what's typed on the page over it. It
  /// gives them up instead, and has them back once it's shown again.
  final class PageKeysView: ClickThroughView {
    private static weak var left: PageKeysView?

    private var saved: SavedFocus?

    fileprivate var top: Bool {
      didSet {
        guard top != oldValue else { return }

        if !top { Self.left = self }

        // oxlint-disable-next-line visor/comments -- SwiftUI changes what takes clicks after it updates its AppKit views
        // Clicks reach the page on top only once this update is over.
        Task { @MainActor [weak self] in
          guard let self else { return }

          if self.top { Task { @MainActor in self.takeBack() } } else { Self.giveUp(in: self.window) }
        }
      }
    }

    fileprivate init(top: Bool) {
      self.top = top
      super.init(frame: .zero)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    static func giveUp(in window: NSWindow?) {
      guard let window, let left, left.window === window, !left.top,
        let holder = SavedFocus.owner(of: window.firstResponder) as? NSView, !holder.takesClicks
      else { return }

      left.saved = SavedFocus(in: window)
      window.makeFirstResponder(nil)
    }

    private func takeBack() {
      guard top, let window else { return }

      if window.firstResponder === window { _ = saved?.restore(in: window) }

      saved = nil
    }
  }
#endif
