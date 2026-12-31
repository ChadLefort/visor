import SwiftUI
import VisorKit

struct AccountView: View {
  @Environment(AppModel.self) private var app
  @State private var name = ""
  @State private var signingOut = false
  @State private var busy = false
  @Environment(\.rerunSetup) private var rerunSetup

  var body: some View {
    SettingsList {
      Section {
        VStack(alignment: .leading, spacing: Space.lg) {
          HStack(alignment: .top, spacing: Space.md) {
            ProfilePhotoField().frame(maxWidth: .infinity, alignment: .leading)

            Button("Sign out", systemImage: "rectangle.portrait.and.arrow.right") { signingOut = true }
              .buttonStyle(BoardButtonStyle())
              .fixedSize()
              .help("This Mac forgets its sign-in. Other devices stay signed in.")
          }

          nameField
        }
        .padding(.vertical, Space.xs)
      } header: {
        Text("Profile")
      } footer: {
        if let owner = app.owner { Text("Signed in as @\(owner.username)") }
      }
      .settingsSpan()

      if let rerunSetup {
        Section {
          LabeledContent {
            Button("Run setup again", systemImage: "arrow.counterclockwise") { Task { await rerunSetup() } }
              .buttonStyle(BoardButtonStyle())
          } label: {
            Text("Everything you set before stays until you change it.").foregroundStyle(Palette.muted)
          }
        } header: {
          Text("Setup")
        }
        .settingsSpan()
      }
    }
    .disabled(busy)
    .confirmationDialog("Sign out of Visor on this Mac?", isPresented: $signingOut, titleVisibility: .visible) {
      Button("Sign out", role: .destructive) { app.signOut() }
    }
    .onAppear { name = app.owner?.name ?? "" }
    .onChange(of: app.owner?.name) { name = $1 ?? "" }
  }

  private var nameField: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      Text("Name").font(.desk(.body, weight: .semibold)).foregroundStyle(Palette.text)

      HStack(spacing: Space.sm) {
        TextField("Name", text: $name, prompt: Text("Your name"))
          .labelsHidden()
          .textContentType(.name)
          .boardField()
          .frame(maxWidth: 400)
          .onSubmit { Task { await rename() } }

        Button("Save name") { Task { await rename() } }
          .buttonStyle(BoardButtonStyle())
          .fixedSize()
          .disabled(renamed == nil)
      }
    }
  }

  private var renamed: String? {
    let typed = name.trimmingCharacters(in: .whitespacesAndNewlines)

    return typed.isEmpty || typed == app.owner?.name ? nil : typed
  }

  private func rename() async {
    guard let renamed else {
      name = app.owner?.name ?? ""
      return
    }

    await run("Couldn't rename you") { _ = try await $0.rename(owner: renamed) }
  }

  private func run(_ what: String, _ action: (VisorClient) async throws -> Void) async {
    busy = true
    defer { busy = false }

    await app.attempt(what, action)
    await app.reloadProfile()
  }
}
