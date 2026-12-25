import Foundation
import SwiftUI
import VisorKit

extension View {
  func prewarmsCode() -> some View { modifier(CodePrewarm()) }
}

private struct CodePrewarm: ViewModifier {
  @Environment(AppModel.self) private var app

  func body(content: Content) -> some View {
    content.task(id: app.dashboard == nil ? nil : app.client?.server.origin) {
      guard app.dashboard != nil, let client = app.client else { return }

      await MainThreadQuiet.wait()

      guard !Task.isCancelled else { return }

      StartupTimeline.mark("codePrewarm")
      CodeSession.prewarm(client)
    }
  }
}
