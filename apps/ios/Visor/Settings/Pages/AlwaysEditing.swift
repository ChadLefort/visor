import SwiftUI

extension View {
  // oxlint-disable-next-line visor/comments -- macOS List reorders by drag without edit mode
  /// A Mac list moves its rows by dragging, so it needs no edit mode.
  func alwaysEditing() -> some View {
    #if canImport(UIKit)
      environment(\.editMode, .constant(.active))
    #else
      self
    #endif
  }
}
