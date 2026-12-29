import SwiftUI
import VisorKit

struct ImageGenerationView: View {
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
        .listRowBackground(Palette.panel)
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
          .listRowBackground(Palette.panel)
        } else {
          Section {
            Text("Image generation sign-in is not available on this Visor.").foregroundStyle(Palette.muted)
          }
          .listRowBackground(Palette.panel)
        }
      } else if let problem = logins.status.problem {
        Section("Can't read the image sign-in") {
          Text(problem).font(.footnote).foregroundStyle(Palette.muted)
        }
        .listRowBackground(Palette.panel)
      } else {
        GhostSections(label: "Loading the image sign-in", sections: [GhostSection("Image generation", [.item])])
      }
    }
    .pageTitle("Image generation")
    .task { await logins.load(app) }
    .task(id: logins.login?.status == .waiting) { await logins.poll(app) }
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
      Text("Visor stops generating images with \(provider.name) until you sign in again.")
    }
  }

  private func providerRow(_ provider: ModelLoginProvider) -> some View {
    let busy = logins.starting || logins.login?.status == .waiting

    return HStack(spacing: 12) {
      ProviderMark(provider: provider.id, size: 22).frame(width: 28)

      VStack(alignment: .leading, spacing: 2) {
        Text(provider.name).foregroundStyle(Palette.text)
        Text(provider.configured ? "Signed in" : "Image generation")
          .font(.footnote)
          .foregroundStyle(provider.configured ? Palette.accent : Palette.muted)
      }

      Spacer()

      if provider.configured {
        Menu {
          Button("Reconnect", systemImage: "arrow.counterclockwise") {
            Task { await logins.start(provider, .oauth, app) }
          }

          if provider.signOut == true {
            Button("Sign out", systemImage: "rectangle.portrait.and.arrow.right", role: .destructive) {
              signingOut = provider
            }
          }
        } label: {
          Image(systemName: "ellipsis.circle").font(.title3).foregroundStyle(Palette.muted)
        }
        .disabled(busy)
        .accessibilityLabel("More for \(provider.name)")
      } else {
        Button("Sign in") {
          Task { await logins.start(provider, .oauth, app) }
        }
        .buttonStyle(.bordered)
        .disabled(busy)
        .accessibilityLabel("Sign in to \(provider.name)")
      }
    }
  }
}
