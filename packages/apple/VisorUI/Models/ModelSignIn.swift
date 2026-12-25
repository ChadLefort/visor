import SwiftUI
import VisorKit

struct ModelSignInButton: View {
  @Environment(AppModel.self) private var app
  #if os(macOS)
    @Environment(SettingsModel.self) private var settings

    var body: some View {
      Button("Sign in") {
        settings.page = "Providers"
        app.showSettings()
      }
      .composerBarAction()
    }
  #else
    @State private var logins = ModelLogins()
    @State private var open = false

    var body: some View {
      Button("Sign in") { open = true }
        .composerBarAction()
        .sheet(isPresented: $open) {
          NavigationStack { ModelProvidersView(logins: logins) }.drawer()
        }
    }
  #endif
}

struct NoModelNote: View {
  var body: some View {
    HStack(spacing: 12) {
      Label(Sentences.shared.noModelAccount, systemImage: "person.badge.key")
        .foregroundStyle(Palette.text)
        .frame(maxWidth: .infinity, alignment: .leading)

      ModelSignInButton()
    }
    .composerBar()
    .accessibilityElement(children: .contain)
  }
}
