import SwiftUI
import VisorKit

struct ImageGenerationView: View {
  @Environment(AppModel.self) private var app
  let logins: ModelLogins

  var body: some View {
    @Bindable var bound = logins

    SettingsList {
      if let confirmation = logins.confirmation {
        Section {
          Label(confirmation, systemImage: "checkmark.circle.fill").foregroundStyle(Palette.green)
        }
      }

      if let status = logins.status.value {
        if let provider = status.images {
          Section {
            providerRow(provider)
          } header: {
            Text("Image generation")
          } footer: {
            Text("Uses your ChatGPT plan's image quota, separate from your OpenAI model sign-in.")
          }
          .settingsSpan()
        } else {
          Section {
            Text("Image generation sign-in is not available on this Visor.").foregroundStyle(Palette.muted)
          }
        }
      } else if let problem = logins.status.problem {
        Section("Can't read the image sign-in") {
          Text(problem).foregroundStyle(Palette.muted)
        }
      } else {
        GhostSections(label: "Loading the image sign-in", rows: [1])
      }
    }
    .task { await logins.load(app) }
    .task(id: logins.login?.status == .waiting) { await logins.poll(app) }
    .sheet(item: $bound.chosen, onDismiss: dismissLogin) { provider in
      ModelLoginSheet(logins: logins, provider: provider)
    }
  }

  private func dismissLogin() { Task { await logins.dismissed(app) } }

  private func providerRow(_ provider: ModelLoginProvider) -> some View {
    let busy = logins.starting || logins.login?.status == .waiting

    return HStack(spacing: Space.md) {
      ProviderMark(provider: provider.id, size: 24).frame(width: 32)

      VStack(alignment: .leading, spacing: 3) {
        Text(provider.name).font(.system(size: 14.5, weight: .medium)).foregroundStyle(Palette.text)
        Text(Self.signInLabel(provider)).font(.system(size: 12.5)).foregroundStyle(Palette.dim).lineLimit(1)
      }

      Spacer(minLength: Space.md)

      HStack(spacing: Space.sm) {
        if provider.configured {
          Label("Signed in", systemImage: "checkmark")
            .font(.system(size: 12, weight: .medium))
            .foregroundStyle(Palette.accent)
            .padding(.horizontal, Space.sm)
            .padding(.vertical, 4)
            .background(Palette.accent.opacity(0.14), in: .capsule)

          Button("Reconnect") {
            Task { await logins.start(provider, .oauth, app) }
          }
          .buttonStyle(BoardButtonStyle())
          .disabled(busy)
          .accessibilityLabel("Reconnect \(provider.name)")
        } else {
          Button("Sign in") {
            Task { await logins.start(provider, .oauth, app) }
          }
          .buttonStyle(BoardButtonStyle(prominent: true))
          .disabled(busy)
          .accessibilityLabel("Sign in to \(provider.name)")
        }
      }
    }
    .padding(.vertical, Space.xxs)
  }

  private static func signInLabel(_ provider: ModelLoginProvider) -> String {
    guard let signIn = provider.signIn else { return "API key" }

    if signIn == provider.name { return "Your account" }

    if let open = signIn.lastIndex(of: "("),
      let close = signIn.lastIndex(of: ")"),
      open < close,
      close == signIn.index(before: signIn.endIndex)
    {
      return String(signIn[signIn.index(after: open)..<close])
    }

    return signIn
  }
}
