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
        GhostSections(label: "Loading the providers", rows: [2, 3])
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
            if provider.canSignIn, provider.signOut == true {
              Menu("Reconnect") {
                Button("Sign out…") { signingOut = provider }
              } primaryAction: {
                Task { await logins.start(provider, provider.method, app) }
              }
              .menuStyle(.button)
              .menuIndicator(.visible)
            } else if provider.canSignIn {
              Button("Reconnect") { Task { await logins.start(provider, provider.method, app) } }
            } else if provider.signOut == true {
              Button("Sign out") { signingOut = provider }
            }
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
              Text("Signs in on its own").font(.system(size: 12)).foregroundStyle(Palette.muted)
            }
          }
        }
      }
      .settingsSpan()
    }

    if let images = status.images {
      Section {
        row(images) {
          Button(images.configured ? "Reconnect" : "Sign in") {
            Task { await logins.start(images, .oauth, app) }
          }
        }
      } header: {
        Text("Image generation")
      } footer: {
        Text("Uses your ChatGPT plan's image quota, separate from your OpenAI model sign-in.")
      }
      .settingsSpan()
    }
  }

  private func row(_ provider: ModelLoginProvider, @ViewBuilder actions: () -> some View) -> some View {
    HStack(spacing: Space.md) {
      ProviderMark(provider: provider.id, size: 24).frame(width: 32)

      VStack(alignment: .leading, spacing: 3) {
        Text(provider.name).font(.system(size: 14.5, weight: .medium))
        Text(Self.about(provider)).font(.system(size: 12.5)).foregroundStyle(Palette.dim).lineLimit(1)
      }

      Spacer(minLength: Space.md)

      HStack(spacing: Space.xs) { actions() }
        .buttonStyle(BoardButtonStyle())
        .disabled(logins.starting)
    }
    .padding(.vertical, Space.xxs)
  }

  private static func about(_ provider: ModelLoginProvider) -> String {
    let how = provider.signIn ?? "API key"
    let parts = [provider.configured ? "Signed in" : nil, how == provider.name ? nil : how].compactMap { $0 }

    return parts.isEmpty ? "Not signed in" : parts.joined(separator: " · ")
  }
}
