#if os(macOS)
  import AppKit
  import SwiftUI

  extension View {
    // oxlint-disable-next-line visor/comments -- a macOS NavigationStack keeps covered pages mounted, and changing its opacity shows them again, so each page hides itself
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

  // oxlint-disable-next-line visor/comments -- AppKit leaves the keys with a field SwiftUI hides, so a covered page gives them up and has them back once shown
  final class PageKeysView: ClickThroughView {
    private static weak var left: PageKeysView?

    private var saved: SavedFocus?

    fileprivate var top: Bool {
      didSet {
        guard top != oldValue else { return }

        if !top { Self.left = self }

        // oxlint-disable-next-line visor/comments -- SwiftUI changes what takes clicks after it updates its AppKit views, so this waits for the update to end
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
