import SwiftUI
import VisorKit

struct ModelProvidersView: View {
  @Environment(AppModel.self) private var app
  let logins: ModelLogins
  @State private var signingOut: ModelLoginProvider?

  var body: some View {
    @Bindable var bound = logins

    SettingsList {
      if let confirmation = logins.confirmation {
        Section {
          Label(confirmation, systemImage: "checkmark.circle.fill").foregroundStyle(Palette.green)
        }
      }

      if let status = logins.status.value {
        providers(status)
      } else if let problem = logins.status.problem {
        Section("Can't read the providers") {
          Text(problem).foregroundStyle(Palette.muted)
        }
      } else {
        GhostSections(
          label: "Loading the providers",
          sections: [
            GhostSection("Connected", [.item, .item, .item]),
            GhostSection("Add a provider", [.item, .item, .item, .item]),
          ])
      }
    }
    .task { await logins.load(app) }
    .task(id: logins.login?.status == .waiting) { await logins.poll(app) }
    .sheet(item: $bound.chosen, onDismiss: { Task { await logins.dismissed(app) } }) { provider in
      ModelLoginSheet(logins: logins, provider: provider)
    }
    .confirmationDialog(
      "Sign out of \(signingOut?.name ?? "")?",
      isPresented: Binding(get: { signingOut != nil }, set: { if !$0 { signingOut = nil } }),
      presenting: signingOut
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
        ForEach(status.connected) { provider in
          row(provider) {
            if provider.canSignIn {
              Button("Reconnect") { Task { await logins.start(provider, provider.method, app) } }
            }

            if provider.signOut == true { Button("Sign out…") { signingOut = provider } }
          }
          .itemActions {
            if provider.canSignIn {
              Button("Reconnect", systemImage: "arrow.clockwise") {
                Task { await logins.start(provider, provider.method, app) }
              }
            }

            if provider.signOut == true {
              Button("Sign out…", systemImage: "rectangle.portrait.and.arrow.right", role: .destructive) {
                signingOut = provider
              }
            }
          }
        }
      } header: {
        Text("Connected")
      } footer: {
        Text("Shared with Pi's terminal app.")
      }
      .settingsSpan()
    }

    if !status.addable.isEmpty {
      Section("Add a provider") {
        ForEach(status.addable) { provider in
          row(provider) {
            if provider.canSignIn {
              Button(provider.signIn == nil ? "Add key" : "Sign in") {
                Task { await logins.start(provider, provider.method, app) }
              }
            } else {
              Text("Signs in on its own").font(.desk(.caption)).foregroundStyle(Palette.muted)
            }
          }
        }
      }
      .settingsSpan()
    }
  }

  private func row(_ provider: ModelLoginProvider, @ViewBuilder actions: () -> some View) -> some View {
    HStack(spacing: Space.md) {
      ProviderMark(provider: provider.id, size: 24).frame(width: 32)

      VStack(alignment: .leading, spacing: 3) {
        Text(provider.name).font(.desk(.row, weight: .medium))
        Text(provider.configured ? provider.rowCaption : provider.tileCaption).font(.desk(.caption))
          .foregroundStyle(Palette.dim)

        if let note = provider.copy?.note { Text(note).font(.desk(.caption)).foregroundStyle(Palette.yellow) }

        if provider.configured, let docs = provider.copy?.docs {
          Link("How \(provider.name) works in Visor", destination: docs)
            .font(.desk(.caption)).foregroundStyle(Palette.accent)
        }
      }

      Spacer(minLength: Space.md)

      HStack(spacing: Space.xs) { actions() }
        .buttonStyle(BoardButtonStyle())
        .disabled(logins.starting)
    }
    .padding(.vertical, Space.xxs)
  }
}
