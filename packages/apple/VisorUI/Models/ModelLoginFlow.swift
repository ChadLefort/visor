import SwiftUI
import VisorKit

extension View {
  func modelLoginFlow(
    _ logins: ModelLogins, signingOut: Binding<ModelLoginProvider?>,
    stops: @escaping (ModelLoginProvider) -> String
  ) -> some View {
    modifier(ModelLoginFlow(logins: logins, signingOut: signingOut, stops: stops))
  }
}

private struct ModelLoginFlow: ViewModifier {
  @Environment(AppModel.self) private var app
  @Bindable var logins: ModelLogins
  @Binding var signingOut: ModelLoginProvider?
  let stops: (ModelLoginProvider) -> String

  func body(content: Content) -> some View {
    content
      .sheet(item: $logins.chosen, onDismiss: { Task { await logins.dismissed(app) } }) { provider in
        ModelLoginSheet(logins: logins, provider: provider)
      }
      .confirmationDialog(
        "Sign out of \(signingOut?.name ?? "")?",
        isPresented: Binding(get: { signingOut != nil }, set: { if !$0 { signingOut = nil } }),
        titleVisibility: .visible, presenting: signingOut
      ) { provider in
        Button("Sign out", role: .destructive) { Task { await logins.signOut(provider, app) } }
      } message: { provider in
        Text("\(stops(provider)) until you sign in again.")
      }
  }
}
