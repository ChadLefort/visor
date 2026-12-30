import SwiftUI

extension View {
  func keepsMenuOpen() -> some View {
    #if canImport(UIKit)
      menuActionDismissBehavior(.disabled)
    #else
      self
    #endif
  }
}
