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

          Task { await app.saveProfilePhoto(data, busy: $busy) }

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
          .font(.desk(.body)).foregroundStyle(Palette.muted)
      }
    }
    .disabled(busy)
    .fileImporter(isPresented: $choosing, allowedContentTypes: [.image]) { result in
      guard let url = try? result.get() else { return }

      Task { await savePhoto(from: url) }
    }
    .confirmationDialog("Remove your photo?", isPresented: $removing, titleVisibility: .visible) {
      Button("Remove", role: .destructive) {
        Task {
          await app.changeProfile("Couldn't remove the photo", busy: $busy) { try await $0.removeProfilePhoto() }
        }
      }
    } message: {
      Text("Visor shows your initials instead, on every device.")
    }
  }

  private func savePhoto(from url: URL) async {
    let open = url.startAccessingSecurityScopedResource()
    defer { if open { url.stopAccessingSecurityScopedResource() } }

    await app.saveProfilePhoto(try? Data(contentsOf: url), busy: $busy)
  }
}
