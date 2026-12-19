import SwiftUI
import UniformTypeIdentifiers
import VisorKit

struct AccountView: View {
  @Environment(AppModel.self) private var app
  @State private var name = ""
  @State private var choosing = false
  @State private var removingPhoto = false
  @State private var signingOut = false
  @State private var dropping = false
  @State private var busy = false
  @Environment(\.rerunSetup) private var rerunSetup

  var body: some View {
    SettingsList {
      Section {
        HStack(spacing: Space.md) {
          AccountAvatar(owner: app.owner, size: 52)
            .overlay {
              if dropping { RoundedRectangle(cornerRadius: 14).stroke(Palette.accent, lineWidth: 3) }
            }
            .dropDestination(for: Data.self) { items, _ in
              guard let data = items.first else { return false }

              Task { await savePhoto(data) }

              return true
            } isTargeted: {
              dropping = $0
            }

          VStack(alignment: .leading, spacing: 2) {
            Text(app.owner?.name ?? "").font(.system(size: 17, weight: .semibold)).foregroundStyle(Palette.text)
            Text([app.owner?.username, app.server?.origin.host()].compactMap { $0 }.joined(separator: " · "))
              .font(.system(size: 13)).foregroundStyle(Palette.muted)
          }

          Spacer(minLength: Space.md)

          Button("Sign Out…", role: .destructive) { signingOut = true }
            .buttonStyle(BoardButtonStyle())
            .help("This Mac forgets its sign-in. Other devices stay signed in.")
        }
        .padding(.vertical, Space.sm)
      }
      .listRowBackground(Palette.panel)

      Section {
        LabeledContent {
          HStack(spacing: Space.sm) {
            TextField("Name", text: $name, prompt: Text("Your name"))
              .labelsHidden()
              .textContentType(.name)
              .boardField()
              .frame(width: 260)
              .onSubmit { Task { await rename() } }

            Button("Save") { Task { await rename() } }
              .buttonStyle(BoardButtonStyle(prominent: true))
              .disabled(renamed == nil)
          }
        } label: {
          Text("Name")
          Text("Visor calls you this on every device.")
        }

        SettingsAction(
          title: "Photo", detail: "Drop a picture on your photo to use it. Visor shows it on every device."
        ) {
          Button(app.ownerPhoto == nil ? "Choose Photo…" : "Change Photo…") { choosing = true }

          if app.ownerPhoto != nil { Button("Remove Photo…") { removingPhoto = true } }
        }
      } header: {
        Text("Profile")
      }
      .listRowBackground(Palette.panel)

      if let rerunSetup {
        Section {
          SettingsAction(
            title: "Rerun setup",
            detail: "Walks through the first-run steps again. Everything you set stays as it is until you change it."
          ) {
            Button("Rerun Setup…") { Task { await rerunSetup() } }
          }
        } header: {
          Text("Setup")
        }
        .listRowBackground(Palette.panel)
      }
    }
    .disabled(busy)
    .fileImporter(isPresented: $choosing, allowedContentTypes: [.image]) { result in
      guard let url = try? result.get() else { return }

      Task { await savePhoto(from: url) }
    }
    .confirmationDialog("Remove your photo?", isPresented: $removingPhoto, titleVisibility: .visible) {
      Button("Remove", role: .destructive) {
        Task { await run("Couldn't remove the photo") { try await $0.removeProfilePhoto() } }
      }
    } message: {
      Text("Visor shows your initials instead, on every device.")
    }
    .confirmationDialog("Sign out of Visor on this Mac?", isPresented: $signingOut, titleVisibility: .visible) {
      Button("Sign Out", role: .destructive) { app.signOut() }
    }
    .onAppear { name = app.owner?.name ?? "" }
    .onChange(of: app.owner?.name) { name = $1 ?? "" }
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

  private func savePhoto(from url: URL) async {
    let open = url.startAccessingSecurityScopedResource()
    defer { if open { url.stopAccessingSecurityScopedResource() } }

    guard let data = try? Data(contentsOf: url) else {
      app.failure = "Couldn't read that photo."

      return
    }

    await savePhoto(data)
  }

  private func savePhoto(_ data: Data) async {
    guard let jpeg = ProfilePhoto.square(data) else {
      app.failure = "Couldn't read that photo."

      return
    }

    await run("Couldn't save the photo") { try await $0.saveProfilePhoto(jpeg: jpeg) }
  }

  private func run(_ what: String, _ action: (VisorClient) async throws -> Void) async {
    busy = true
    defer { busy = false }

    await app.attempt(what, action)
    await app.reloadProfile()
  }
}
