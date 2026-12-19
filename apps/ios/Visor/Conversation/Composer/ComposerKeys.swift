import SwiftUI

enum MenuKeys {
  static let highlights = false
}

extension View {
  func menuKeys(
    focused: Bool, count: Int, chosen: Binding<Int>, pick: @escaping (Int) -> Void, close: @escaping () -> Void
  ) -> some View {
    self
  }

  func composerKeys(focused: Bool, canSend: Bool, send: @escaping () -> Void) -> some View { self }
}
