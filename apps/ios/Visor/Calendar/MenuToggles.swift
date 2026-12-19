import SwiftUI

extension View {
  // oxlint-disable-next-line visor/comments -- macOS menus close after each pick
  /// A Mac's menu closes as menus there do.
  func keepsMenuOpen() -> some View {
    #if canImport(UIKit)
      menuActionDismissBehavior(.disabled)
    #else
      self
    #endif
  }
}
