import AVFoundation
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers
import VisorKit

enum TakenMedia {
  case photo(ImageAttachment)
  case video(URL)
}

struct PickedMovie: Transferable {
  let url: URL

  static var transferRepresentation: some TransferRepresentation {
    FileRepresentation(contentType: .movie) { movie in
      SentTransferredFile(movie.url)
    } importing: { received in
      try keep(received.file)
    }
  }

  // oxlint-disable-next-line visor/comments -- PhotosPicker deletes the transferred file once handed over
  // The picker deletes its copy once it's handed over.
  static func keep(_ file: URL) throws -> PickedMovie {
    let directory = FileManager.default.temporaryDirectory.appending(path: "picked-\(UUID().uuidString)")

    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)

    let copy = directory.appending(path: file.lastPathComponent)

    try FileManager.default.copyItem(at: file, to: copy)

    return PickedMovie(url: copy)
  }

  static func discard(_ url: URL) {
    try? FileManager.default.removeItem(at: url.deletingLastPathComponent())
  }
}

enum VideoPreview {
  static func load(_ url: URL) async -> (frame: PlatformImage?, duration: Double) {
    let asset = AVURLAsset(url: url)
    let generator = AVAssetImageGenerator(asset: asset)

    generator.appliesPreferredTrackTransform = true
    generator.maximumSize = CGSize(width: AttachmentTray.size * 3, height: AttachmentTray.size * 3)

    let frame = try? await generator.image(at: .zero).image
    let seconds = (try? await asset.load(.duration).seconds) ?? 0

    return (frame.map { PlatformImage(cgImage: $0) }, seconds)
  }
}

enum ImageAttachments {
  static func load(_ items: [PhotosPickerItem], onFailure: (String) -> Void) async -> [ImageAttachment] {
    var images: [ImageAttachment] = []
    var failed = 0

    for item in items.prefix(AttachmentLimits.server.images) {
      do {
        guard let data = try await item.loadTransferable(type: Data.self), let image = ImageAttachment.shrunk(data)
        else {
          failed += 1

          continue
        }

        images.append(image)
      } catch {
        failed += 1
      }
    }

    if failed > 0 {
      onFailure(failed == 1 ? "Couldn't load the photo." : "Couldn't load \(failed) photos.")
    }

    return images
  }
}

enum Uploads {
  static func send(_ urls: [URL], client: VisorClient?, app: AppModel) async -> [UploadedFile] {
    guard let client else { return [] }

    var sent: [UploadedFile] = []

    for url in urls.prefix(AttachmentLimits.server.files) {
      let access = url.startAccessingSecurityScopedResource()

      defer { if access { url.stopAccessingSecurityScopedResource() } }

      let name = url.lastPathComponent

      if let file = await app.attempt("Couldn't upload \(name)", on: client, { try await $0.upload(url, name: name) }) {
        sent.append(file)
      }
    }

    return sent
  }
}

extension View {
  func attachmentPickers(
    _ attaching: Binding<Bool>, images: Binding<[ImageAttachment]>, files: Binding<[UploadedFile]>,
    client: VisorClient?, link: @escaping () -> Void, directory: (name: String?, pick: () -> Void)? = nil,
    shell: (() -> Void)? = nil, added: @escaping () -> Void = {}
  ) -> some View {
    #if os(macOS)
      modifier(
        AttachmentPickers(
          attaching: attaching, videos: false,
          took: { shot in
            if case .photo(let image) = shot {
              images.wrappedValue.append(image)
              added()
            }
          },
          picked: { items, app in
            let loaded = await ImageAttachments.load(items) { app.failure = $0 }

            if !loaded.isEmpty {
              images.wrappedValue += loaded
              added()
            }
          },
          files: { urls, app in
            let sent = await Uploads.send(urls, client: client, app: app)

            if !sent.isEmpty {
              files.wrappedValue += sent
              added()
            }
          },
          link: link, directory: directory, shell: shell))
    #else
      modifier(
        AttachmentPickers(
          attaching: attaching, videos: false,
          took: { shot in
            if case .photo(let image) = shot {
              images.wrappedValue.append(image)
              added()
            }
          },
          picked: { items, app in
            let loaded = await ImageAttachments.load(items) { app.failure = $0 }

            if !loaded.isEmpty {
              images.wrappedValue += loaded
              added()
            }
          },
          files: { urls, app in
            let sent = await Uploads.send(urls, client: client, app: app)

            if !sent.isEmpty {
              files.wrappedValue += sent
              added()
            }
          },
          link: link, directory: directory))
    #endif
  }
}
