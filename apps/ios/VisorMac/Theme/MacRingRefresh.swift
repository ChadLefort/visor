import SwiftUI

extension View {
  func ringRefreshable(_ action: @escaping @MainActor () async -> Void) -> some View {
    refreshable(action: action)
      .background {
        Button("Reload") { Task { await action() } }
          .keyboardShortcut("r", modifiers: .command)
          .hidden()
      }
  }
}
