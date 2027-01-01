import SwiftUI

extension View {
  func panel(radius: CGFloat = Space.cardRadius) -> some View {
    background(Palette.panel, in: .rect(cornerRadius: radius))
  }

  @ViewBuilder
  func screenBackground() -> some View {
    #if canImport(UIKit)
      background { Palette.bg.ignoresSafeArea() }
    #else
      self
    #endif
  }
}
