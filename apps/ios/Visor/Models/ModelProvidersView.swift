import SwiftUI
import VisorKit

struct ModelProvidersView: View {
  @Environment(AppModel.self) private var app
  let logins: ModelLogins
  @State private var signingOut: ModelLoginProvider?

  var body: some View {
    @Bindable var bound = logins

    List {
      if let confirmation = logins.confirmation {
        Section {
          Label(confirmation, systemImage: "checkmark.circle.fill").foregroundStyle(Palette.green)
        }
        .listRowBackground(Palette.panel)
      }

      if let status = logins.status.value {
        providers(status)
      } else if let problem = logins.status.problem {
        Section("Can't read the providers") {
          Text(problem).font(.footnote).foregroundStyle(Palette.muted)
        }
        .listRowBackground(Palette.panel)
      } else {
        LoadingRing().frame(maxWidth: .infinity).listRowBackground(Color.clear)
      }
    }
    .listScreen()
    .pageTitle("Model providers")
    .task { await logins.load(app) }
    .ringRefreshable { await logins.load(app) }
    .sheet(item: $bound.chosen, onDismiss: { Task { await logins.dismissed(app) } }) { provider in
      ModelLoginSheet(logins: logins, provider: provider)
    }
    .confirmationDialog(
      "Sign out of \(signingOut?.name ?? "")?",
      isPresented: Binding(get: { signingOut != nil }, set: { if !$0 { signingOut = nil } }),
      titleVisibility: .visible, presenting: signingOut
    ) { provider in
      Button("Sign out", role: .destructive) { Task { await logins.signOut(provider, app) } }
    } message: { provider in
      Text("Visor and Pi's terminal app stop using \(provider.name) until you sign in again.")
    }
  }

  @ViewBuilder
  private func providers(_ status: ModelLoginStatus) -> some View {
    if !status.connected.isEmpty {
      Section {
        ForEach(status.connected) { connected($0) }
      } header: {
        Text("Connected")
      } footer: {
        Text("Shared with Pi's terminal app.")
      }
      .listRowBackground(Palette.panel)
    }

    if !status.addable.isEmpty {
      Section {
        ForEach(status.addable) { addable($0) }
      } header: {
        Text("Add a provider")
      }
      .listRowBackground(Palette.panel)
    }
  }

  private func connected(_ provider: ModelLoginProvider) -> some View {
    HStack(spacing: 12) {
      ProviderRow(provider: provider)

      if provider.canSignIn || provider.signOut == true {
        Menu {
          if provider.canSignIn {
            Button("Reconnect", systemImage: "arrow.counterclockwise") {
              Task { await logins.start(provider, provider.method, app) }
            }
          }

          if provider.signOut == true {
            Button("Sign out", systemImage: "rectangle.portrait.and.arrow.right", role: .destructive) {
              signingOut = provider
            }
          }
        } label: {
          Image(systemName: "ellipsis.circle").font(.title3).foregroundStyle(Palette.muted)
        }
        .accessibilityLabel("More for \(provider.name)")
        .disabled(logins.starting)
      }
    }
  }

  private func addable(_ provider: ModelLoginProvider) -> some View {
    HStack(spacing: 12) {
      ProviderRow(provider: provider)

      if provider.canSignIn {
        Button(provider.signIn == nil ? "Add key" : "Sign in") {
          Task { await logins.start(provider, provider.method, app) }
        }
        .buttonStyle(.bordered)
        .accessibilityLabel(provider.signIn == nil ? "Add a key for \(provider.name)" : "Sign in to \(provider.name)")
        .disabled(logins.starting)
      }
    }
  }
}

private struct ProviderRow: View {
  let provider: ModelLoginProvider

  var body: some View {
    ProviderMark(provider: provider.id, size: 22).frame(width: 28)

    VStack(alignment: .leading, spacing: 2) {
      Text(provider.name).foregroundStyle(Palette.text)
      Text(provider.configured ? provider.rowCaption : provider.tileCaption).font(.footnote)
        .foregroundStyle(Palette.muted)

      if let note = provider.copy?.note { Text(note).font(.footnote).foregroundStyle(Palette.yellow) }
    }

    Spacer()
  }
}
