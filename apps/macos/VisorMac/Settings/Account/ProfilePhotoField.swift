import SwiftUI
import UniformTypeIdentifiers
import VisorKit

struct ProfilePhotoField: View {
  @Environment(AppModel.self) private var app
  @State private var choosing = false
  @State private var removing = false
  @State private var dropping = false
  @State private var busy = false

  var body: some View {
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

          if app.ownerPhoto != nil { Button("Remove photo", systemImage: "trash") { removing = true } }
        }
        .buttonStyle(BoardButtonStyle())

        Text("Cropped to a square and shown beside your messages. You can also drop a picture here.")
          .font(.system(size: 14)).foregroundStyle(Palette.muted)
      }
    }
    .disabled(busy)
    .fileImporter(isPresented: $choosing, allowedContentTypes: [.image]) { result in
      guard let url = try? result.get() else { return }

      Task { await savePhoto(from: url) }
    }
    .confirmationDialog("Remove your photo?", isPresented: $removing, titleVisibility: .visible) {
      Button("Remove", role: .destructive) {
        Task { await run("Couldn't remove the photo") { try await $0.removeProfilePhoto() } }
      }
    } message: {
      Text("Visor shows your initials instead, on every device.")
    }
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
