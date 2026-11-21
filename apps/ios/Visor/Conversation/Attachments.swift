import PhotosUI
import SwiftUI
import VisorKit

/// What + adds to a message: a new photo, photos from the library, a file, or a link.
struct AttachmentSheet: View {
  enum Choice { case camera, photos, file, link }

  let choose: (Choice) -> Void

  var body: some View {
    NavigationStack {
      List {
        Section {
          if UIImagePickerController.isSourceTypeAvailable(.camera) {
            option("Camera", detail: "Take a new photo", systemImage: "camera") { choose(.camera) }
          }

          option("Photo", detail: "Choose from your library", systemImage: "photo.on.rectangle") { choose(.photos) }
          option("File", detail: "Upload a file to Visor", systemImage: "doc") { choose(.file) }
        }

        Section {
          option("Link", detail: "A ticket or pull request", systemImage: "link") { choose(.link) }
        }
      }
      .navigationTitle("Add attachment")
      .navigationBarTitleDisplayMode(.inline)
    }
    .presentationDetents([.medium])
    .presentationDragIndicator(.visible)
  }

  private func option(_ title: String, detail: String, systemImage: String, action: @escaping () -> Void) -> some View {
    Button(action: action) {
      Label {
        VStack(alignment: .leading, spacing: 2) {
          Text(title).foregroundStyle(Palette.text)
          Text(detail).font(.subheadline).foregroundStyle(Palette.muted)
        }
      } icon: {
        Image(systemName: systemImage).foregroundStyle(Palette.accent)
      }
    }
  }
}

/// The camera, for a photo taken now.
struct CameraPicker: UIViewControllerRepresentable {
  let taken: (UIImage) -> Void
  @Environment(\.dismiss) private var dismiss

  func makeUIViewController(context: Context) -> UIImagePickerController {
    let picker = UIImagePickerController()

    picker.sourceType = .camera
    picker.delegate = context.coordinator

    return picker
  }

  func updateUIViewController(_ picker: UIImagePickerController, context: Context) {}

  func makeCoordinator() -> Coordinator { Coordinator(self) }

  final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
    let parent: CameraPicker

    init(_ parent: CameraPicker) {
      self.parent = parent
    }

    func imagePickerController(
      _ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
    ) {
      if let image = info[.originalImage] as? UIImage { parent.taken(image) }

      parent.dismiss()
    }

    func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
      parent.dismiss()
    }
  }
}

extension View {
  /// Asks for a Jira key or a pull request's address to link.
  func linkPrompt(isPresented: Binding<Bool>, link: @escaping (ItemLinks) -> Void) -> some View {
    modifier(LinkPrompt(isPresented: isPresented, link: link))
  }
}

private struct LinkPrompt: ViewModifier {
  @Binding var isPresented: Bool
  let link: (ItemLinks) -> Void
  @State private var typed = ""

  func body(content: Content) -> some View {
    content.alert("Link a ticket or pull request", isPresented: $isPresented) {
      TextField("TEST-428 or a pull request link", text: $typed)
        .textInputAutocapitalization(.characters)
      Button("Link") {
        if let links = ItemLinks(typed) { link(links) }
        typed = ""
      }
      Button("Cancel", role: .cancel) { typed = "" }
    }
  }
}

struct AttachedImages: View {
  @Binding var images: [ImageAttachment]

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 8) {
        ForEach(Array(images.enumerated()), id: \.offset) { index, image in
          if let data = Data(base64Encoded: image.data), let ui = UIImage(data: data) {
            Image(uiImage: ui).resizable().scaledToFill().frame(width: 56, height: 56).clipShape(
              .rect(cornerRadius: 10)
            )
            .overlay(alignment: .topTrailing) {
              Button("Remove", systemImage: "xmark.circle.fill") { images.remove(at: index) }
                .labelStyle(.iconOnly).foregroundStyle(.white, .black.opacity(0.6))
            }
          }
        }
      }
    }
  }
}

/// Photos sent inline as base64, each kept as small as the server takes.
enum ImageAttachments {
  static func load(_ items: [PhotosPickerItem]) async -> [ImageAttachment] {
    var images: [ImageAttachment] = []

    for item in items.prefix(AttachmentLimits.server.images) {
      guard let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) else {
        continue
      }

      if let attachment = attachment(image) { images.append(attachment) }
    }

    return images
  }

  /// A photo as a JPEG, its quality stepped down until its base64 fits what the server takes.
  static func attachment(_ image: UIImage) -> ImageAttachment? {
    let limit = AttachmentLimits.server.imageLength
    var quality = 0.85
    var data = image.jpegData(compressionQuality: quality)?.base64EncodedString()

    while let current = data, current.count > limit, quality > 0.2 {
      quality -= 0.15
      data = image.jpegData(compressionQuality: quality)?.base64EncodedString()
    }

    guard let data, data.count <= limit else { return nil }

    return ImageAttachment(mimeType: "image/jpeg", data: data)
  }
}

/// Files sent to the server for a message, each read from where the owner picked it.
enum Uploads {
  nonisolated struct Body: Encodable {
    let name: String
    let data: String
  }

  static func send(_ urls: [URL], client: VisorClient?, app: AppModel) async -> [UploadedFile] {
    guard let client else { return [] }

    var sent: [UploadedFile] = []

    for url in urls.prefix(AttachmentLimits.server.files) {
      let access = url.startAccessingSecurityScopedResource()

      defer { if access { url.stopAccessingSecurityScopedResource() } }

      guard let data = try? Data(contentsOf: url), data.count <= AttachmentLimits.server.fileBytes else {
        app.failure =
          "\(url.lastPathComponent) is over \(UploadedFile.formatSize(Double(AttachmentLimits.server.fileBytes)))."

        continue
      }

      do {
        sent.append(
          try await client.post("/api/uploads", Body(name: url.lastPathComponent, data: data.base64EncodedString())))
      } catch {
        app.failure = error.localizedDescription
      }
    }

    return sent
  }
}
