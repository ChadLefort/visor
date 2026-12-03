import PhotosUI
import SwiftUI
import VisorKit

struct AccountView: View {
  @Environment(AppModel.self) private var app
  @State private var name = ""
  @State private var picked: PhotosPickerItem?
  @State private var removingPhoto = false
  @State private var busy = false

  var body: some View {
    List {
      Section {
        HStack(spacing: 16) {
          AccountAvatar(owner: app.owner, size: 64)

          VStack(alignment: .leading, spacing: 8) {
            PhotosPicker(app.ownerPhoto == nil ? "Add photo" : "Change photo", selection: $picked, matching: .images)

            if app.ownerPhoto != nil {
              Button("Remove photo", role: .destructive) { removingPhoto = true }
                .confirmationDialog("Remove your photo?", isPresented: $removingPhoto, titleVisibility: .visible) {
                  Button("Remove", role: .destructive) {
                    Task { await run("Couldn't remove the photo") { try await $0.removeProfilePhoto() } }
                  }
                } message: {
                  Text("Visor shows your initials instead, on every device.")
                }
            }
          }
          .buttonStyle(.borderless)
        }
        .padding(.vertical, 4)
      }
      .listRowBackground(Palette.panel)

      Section {
        TextField("Name", text: $name)
          .textContentType(.name)
          .submitLabel(.done)
          .onSubmit { Task { await rename() } }
        LabeledContent("Username", value: app.owner?.username ?? "")
        LabeledContent("Server", value: app.server?.origin.host() ?? "")
      }
      .listRowBackground(Palette.panel)

      Section {
        Button("Sign out", role: .destructive) { app.signOut() }
      }
      .listRowBackground(Palette.panel)
    }
    .listScreen()
    .pageTitle("Account")
    .disabled(busy)
    .pinnedBar(.bottom, inset: false) {
      if renamed {
        SaveBar(count: 1, canSave: nameValid && !busy, discard: { name = app.owner?.name ?? "" }, save: rename)
      }
    }
    .onAppear { name = app.owner?.name ?? "" }
    .onChange(of: app.owner?.name) { name = app.owner?.name ?? "" }
    .onChange(of: picked) {
      guard let item = picked else { return }

      picked = nil
      Task { await savePhoto(item) }
    }
  }

  private var typedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

  private var nameValid: Bool { !typedName.isEmpty }

  private var renamed: Bool { app.owner != nil && typedName != app.owner?.name }

  private func rename() async {
    guard nameValid else { return }

    let typed = typedName

    await run("Couldn't rename you") { _ = try await $0.rename(owner: typed) }
  }

  private func savePhoto(_ item: PhotosPickerItem) async {
    guard let data = try? await item.loadTransferable(type: Data.self), let jpeg = ProfilePhoto.square(data) else {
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

enum ProfilePhoto {
  static func square(_ data: Data) -> Data? {
    guard let image = UIImage(data: data) else { return nil }

    let side = min(image.size.width, image.size.height)
    let target = CGSize(width: 256, height: 256)
    let scale = target.width / side
    let format = UIGraphicsImageRendererFormat()

    format.scale = 1

    let squared = UIGraphicsImageRenderer(size: target, format: format).image { _ in
      image.draw(
        in: CGRect(
          x: (target.width - image.size.width * scale) / 2, y: (target.height - image.size.height * scale) / 2,
          width: image.size.width * scale, height: image.size.height * scale))
    }

    return squared.jpegData(compressionQuality: 0.9)
  }
}
