import SwiftUI

extension View {
  func chipRoom() -> some View {
    #if os(macOS)
      padding(.horizontal, 14).frame(height: ControlHeight.regular)
    #else
      padding(.horizontal, 10).frame(minHeight: 34)
    #endif
  }
}
