import SwiftUI

#if os(macOS)
  extension View {
    func hidesTabBar() -> some View { self }

    // oxlint-disable-next-line visor/comments -- AppKit menu bezel clips multi-line labels
    /// A Mac menu boxes its label in a bezel a line tall, which clips the branch's two lines, so it draws as the row.
    func branchMenuLook() -> some View {
      menuStyle(.button).buttonStyle(.plain).menuIndicator(.hidden).padding(Space.xs).rowHighlight()
    }
  }
#else
  extension View {
    func hidesTabBar() -> some View { toolbar(.hidden, for: .tabBar) }

    func branchMenuLook() -> some View { self }
  }
#endif
