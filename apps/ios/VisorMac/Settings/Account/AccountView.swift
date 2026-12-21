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
      Section { identity }.settingsBare()

      Section {
        VStack(alignment: .leading, spacing: Space.lg) {
          photo
          nameField
        }
        .padding(.vertical, Space.xs)
      } header: {
        Text("Profile")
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

  private var identity: some View {
    HStack(spacing: Space.md) {
      AccountAvatar(owner: app.owner, size: 40)

      VStack(alignment: .leading, spacing: 2) {
        Text(app.owner?.name ?? "").font(.system(size: 16, weight: .semibold)).foregroundStyle(Palette.text)
        Text(app.owner.map { "@\($0.username)" } ?? "").font(.system(size: 14)).foregroundStyle(Palette.muted)
      }

      Spacer(minLength: Space.md)

      Button("Sign out", systemImage: "rectangle.portrait.and.arrow.right") { signingOut = true }
        .buttonStyle(BoardButtonStyle())
        .help("This Mac forgets its sign-in. Other devices stay signed in.")
    }
  }

  private var photo: some View {
    HStack(spacing: Space.lg) {
      AccountAvatar(owner: app.owner, size: 72)
        .overlay {
          if dropping { RoundedRectangle(cornerRadius: 72 * 0.24).stroke(Palette.accent, lineWidth: 3) }
        }
        .dropDestination(for: Data.self) { items, _ in
          guard let data = items.first else { return false }

          Task { await savePhoto(data) }

          return true
        } isTargeted: {
          dropping = $0
        }

      VStack(alignment: .leading, spacing: Space.xs) {
        HStack(spacing: Space.sm) {
          Button(app.ownerPhoto == nil ? "Add a photo" : "Change photo", systemImage: "camera") { choosing = true }

          if app.ownerPhoto != nil { Button("Remove photo", systemImage: "trash") { removingPhoto = true } }
        }
        .buttonStyle(BoardButtonStyle())

        Text("Cropped to a square. Shown beside your messages, or drop a picture on it.")
          .font(.system(size: 14)).foregroundStyle(Palette.muted)
      }
    }
  }

  private var nameField: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      Text("Name").font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.text)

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
