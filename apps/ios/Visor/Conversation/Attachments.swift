import AVFoundation
import PhotosUI
import SwiftUI
import VisorKit

/// What + adds to a message: a new photo, photos from the library, a file, or a link.
struct AttachmentSheet: View {
  enum Choice { case camera, photos, file, link }

  var choices: Set<Choice> = [.camera, .photos, .file, .link]
  let choose: (Choice) -> Void

  var body: some View {
    NavigationStack {
      List {
        Section {
          if choices.contains(.camera), UIImagePickerController.isSourceTypeAvailable(.camera) {
            option("Camera", detail: "Take a new photo", systemImage: "camera") { choose(.camera) }
          }

          if choices.contains(.photos) {
            option("Photo", detail: "Choose from your library", systemImage: "photo.on.rectangle") { choose(.photos) }
          }

          if choices.contains(.file) {
            option("File", detail: "Upload a file to Visor", systemImage: "doc") { choose(.file) }
          }
        }

        if choices.contains(.link) {
          Section {
            option("Link", detail: "A ticket, pull request, todo or event", systemImage: "link") { choose(.link) }
          }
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

/// One attachment as the composer's tray shows it.
struct AttachmentThumb: Identifiable {
  enum Picture {
    case encoded(ImageAttachment)
    case decoded(UIImage)
  }

  let id: String
  let picture: Picture?
  /// A video's length, which marks the thumbnail as a video.
  var duration: Double?
  /// Whether it's on its way to Visor, which a spinner shows and which keeps it from being removed.
  var uploading = false
}

/// The attachments inside a composer's card, in a row above its text that scrolls sideways when there
/// are more than fit.
struct AttachmentTray: View {
  static let size: CGFloat = 72

  let items: [AttachmentThumb]
  let remove: (Int) -> Void

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 8) {
        ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
          Thumbnail(item: item) { remove(index) }
        }
      }
    }
    .scrollClipDisabled()
    .padding(.top, 2)
  }

  private struct Thumbnail: View {
    let item: AttachmentThumb
    let remove: () -> Void

    var body: some View {
      picture
        .frame(width: AttachmentTray.size, height: AttachmentTray.size)
        .clipShape(.rect(cornerRadius: 14))
        .overlay {
          if let duration = item.duration { videoMarks(duration) }
        }
        .overlay {
          if item.uploading {
            ProgressView().tint(.white).frame(maxWidth: .infinity, maxHeight: .infinity).background(
              .black.opacity(0.45)
            )
            .clipShape(.rect(cornerRadius: 14))
          }
        }
        .overlay(alignment: .topTrailing) {
          if !item.uploading {
            Button(action: remove) {
              Image(systemName: "xmark").font(.system(size: 10, weight: .bold)).foregroundStyle(.white)
                .frame(width: 20, height: 20).background(.black.opacity(0.6), in: .circle)
                .overlay { Circle().stroke(.white.opacity(0.3), lineWidth: 1) }
                .frame(width: 32, height: 32).contentShape(.rect)
            }
            .accessibilityLabel(item.duration == nil ? "Remove photo" : "Remove video")
          }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(item.duration == nil ? "attached-photo" : "attached-video")
    }

    @ViewBuilder private var picture: some View {
      switch item.picture {
      case .encoded(let image):
        if let data = image.bytes, let ui = UIImage(data: data) {
          Image(uiImage: ui).resizable().scaledToFill()
        } else {
          Palette.panelLight
        }
      case .decoded(let ui): Image(uiImage: ui).resizable().scaledToFill()
      case nil: Palette.panelLight.overlay { Image(systemName: "film").foregroundStyle(Palette.muted) }
      }
    }

    private func videoMarks(_ duration: Double) -> some View {
      ZStack(alignment: .bottomLeading) {
        Image(systemName: "play.fill").font(.system(size: 12)).foregroundStyle(.white)
          .frame(width: 28, height: 28).background(.black.opacity(0.5), in: .circle)
          .frame(maxWidth: .infinity, maxHeight: .infinity)

        Text(MediaKind.clock(duration)).font(.caption2.monospacedDigit().weight(.medium)).foregroundStyle(.white)
          .padding(.horizontal, 5).padding(.vertical, 1).background(.black.opacity(0.55), in: .capsule).padding(5)
      }
    }
  }
}

/// A picked video, kept as the file the library gave and not read into memory.
struct PickedMovie: Transferable {
  let url: URL

  static var transferRepresentation: some TransferRepresentation {
    FileRepresentation(contentType: .movie) { movie in
      SentTransferredFile(movie.url)
    } importing: { received in
      // The library's copy goes once this returns, so keep one, in its own folder under its own name
      // and container, mp4 or mov.
      let folder = FileManager.default.temporaryDirectory.appending(path: "picked-\(UUID().uuidString)")

      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)

      let copy = folder.appending(path: received.file.lastPathComponent)

      try FileManager.default.copyItem(at: received.file, to: copy)

      return PickedMovie(url: copy)
    }
  }

  /// Takes the copy away, folder and all.
  static func discard(_ url: URL) {
    try? FileManager.default.removeItem(at: url.deletingLastPathComponent())
  }
}

/// A video's first frame and length, for its thumbnail.
enum VideoPreview {
  static func load(_ url: URL) async -> (frame: UIImage?, duration: Double) {
    let asset = AVURLAsset(url: url)
    let generator = AVAssetImageGenerator(asset: asset)

    generator.appliesPreferredTrackTransform = true
    // The tray's size at three times, which is as sharp as the phone draws it.
    generator.maximumSize = CGSize(width: AttachmentTray.size * 3, height: AttachmentTray.size * 3)

    let frame = try? await generator.image(at: .zero).image
    let seconds = (try? await asset.load(.duration).seconds) ?? 0

    return (frame.map { UIImage(cgImage: $0) }, seconds)
  }
}

/// Photos sent inline as base64, each shrunk to what the server takes.
enum ImageAttachments {
  static func load(_ items: [PhotosPickerItem]) async -> [ImageAttachment] {
    var images: [ImageAttachment] = []

    for item in items.prefix(AttachmentLimits.server.images) {
      guard let data = try? await item.loadTransferable(type: Data.self), let image = ImageAttachment.shrunk(data)
      else { continue }

      images.append(image)
    }

    return images
  }

  /// A photo just taken, through its JPEG so it keeps the way the camera held it.
  static func attachment(_ image: UIImage) -> ImageAttachment? {
    image.jpegData(compressionQuality: 1).flatMap(ImageAttachment.shrunk)
  }
}

/// Files sent to the server for a message, each read from where the owner picked it.
enum Uploads {
  static func send(_ urls: [URL], client: VisorClient?, app: AppModel) async -> [UploadedFile] {
    guard let client else { return [] }

    var sent: [UploadedFile] = []

    for url in urls.prefix(AttachmentLimits.server.files) {
      let access = url.startAccessingSecurityScopedResource()

      defer { if access { url.stopAccessingSecurityScopedResource() } }

      let name = url.lastPathComponent
      let size = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0

      guard size <= AttachmentLimits.server.fileBytes else {
        app.failure = UploadedFile.tooLarge(name)

        continue
      }

      if let file = await app.attempt("Couldn't upload \(name)", on: client, { try await $0.upload(url, name: name) }) {
        sent.append(file)
      }
    }

    return sent
  }
}
