import SwiftUI

#if os(macOS)
  extension View {
    func hidesTabBar() -> some View { self }

    // oxlint-disable-next-line visor/comments -- a Mac menu's bezel is a line tall and clips the branch's two lines, so it draws as the row
    func branchMenuLook() -> some View {
      menuStyle(.button).buttonStyle(.plain).menuIndicator(.hidden).padding(Space.xs).rowHighlight(radius: Space.xs)
    }
  }
#else
  extension View {
    func hidesTabBar() -> some View { toolbar(.hidden, for: .tabBar) }

    func branchMenuLook() -> some View { self }
  }
#endif
