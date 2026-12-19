import SwiftUI

extension View {
  func paneTitle(_ title: String) -> some View {
    #if canImport(UIKit)
      pageTitle(title)
    #else
      self
    #endif
  }
}
