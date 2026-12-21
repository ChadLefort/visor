import SwiftUI

// oxlint-disable-next-line visor/comments -- SwiftUI can't show an alert from under a sheet
/// A sheet carries its own, since an alert from the screen under a sheet can't show over it.
private struct FailureAlert: ViewModifier {
  @Environment(AppModel.self) private var app

  func body(content: Content) -> some View {
    content.alert("Something went wrong", isPresented: .constant(app.failure != nil)) {
      Button("OK") { app.failure = nil }
    } message: {
      Text(app.failure ?? "")
    }
  }
}

extension View {
  func failureAlert() -> some View { modifier(FailureAlert()) }
}
