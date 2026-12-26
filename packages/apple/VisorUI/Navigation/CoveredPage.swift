#if os(macOS)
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
    }
  }
#endif
