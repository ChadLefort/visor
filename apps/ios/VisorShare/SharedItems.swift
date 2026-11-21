import Foundation
import ImageIO
import UIKit
import UniformTypeIdentifiers
import VisorKit

/// A picture to send with the chat, and a small copy for its chip.
struct SharedPicture: Identifiable {
  let id = UUID()
  let attachment: ImageAttachment
  let preview: UIImage
}

/// A file to upload when the chat starts, copied where the extension can read it until then.
struct SharedFile: Identifiable {
  let id = UUID()
  let name: String
  let url: URL
  let size: Int
}

/// Everything another app shared, read from its item providers.
struct SharedItems {
  var content = SharedContent()
  var pictures: [SharedPicture] = []
  var files: [SharedFile] = []
  /// What couldn't come along, like a file over the server's size limit.
  var skipped: [String] = []

  var isEmpty: Bool { content.isEmpty && pictures.isEmpty && files.isEmpty }

  /// Reads each item one at a time, so only one picture is ever being shrunk in the extension's
  /// small memory.
  static func load(_ items: [NSExtensionItem], into folder: URL) async -> SharedItems {
    var shared = SharedItems()
    let limits = AttachmentLimits.server

    for item in items {
      let title = (item.attributedTitle ?? item.attributedContentText)?.string

      for provider in item.attachments ?? [] {
        if provider.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
          guard shared.pictures.count < limits.images else {
            shared.skipped.append("Only \(limits.images) pictures go with a chat.")

            continue
          }

          if let picture = await picture(provider) {
            shared.pictures.append(picture)
          } else {
            shared.skipped.append("A picture couldn't be read.")
          }
        } else if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier),
          let url = await object(provider, URL.self), !url.isFileURL
        {
          shared.content.add(link: url, title: title)
        } else if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier),
          let text = await object(provider, String.self)
        {
          shared.content.add(text: text)
        } else if shared.files.count < limits.files {
          switch await file(provider, into: folder, limit: limits.fileBytes) {
          case .success(let file): shared.files.append(file)
          case .failure(let problem): shared.skipped.append(problem.message)
          }
        }
      }
    }

    return shared
  }

  private nonisolated static func object<T: _ObjectiveCBridgeable & Sendable>(
    _ provider: NSItemProvider, _ type: T.Type
  ) async
    -> T?
  where T._ObjectiveCType: NSItemProviderReading {
    await withCheckedContinuation { done in
      _ = provider.loadObject(ofClass: type) { value, _ in done.resume(returning: value) }
    }
  }

  // The file only lasts until the handler returns, so the picture shrinks inside it.
  private nonisolated static func picture(_ provider: NSItemProvider) async -> SharedPicture? {
    await withCheckedContinuation { done in
      _ = provider.loadFileRepresentation(for: .image) { url, _, _ in
        let source = url.flatMap { CGImageSourceCreateWithURL($0 as CFURL, nil) }

        guard let source, let attachment = ImageAttachment.downscaled(source),
          let preview = ImageAttachment.thumbnail(source, side: 168)
        else { return done.resume(returning: nil) }

        done.resume(returning: SharedPicture(attachment: attachment, preview: UIImage(cgImage: preview)))
      }
    }
  }

  struct Problem: Error {
    let message: String
  }

  private nonisolated static func file(
    _ provider: NSItemProvider, into folder: URL, limit: Int
  ) async -> Result<
    SharedFile, Problem
  > {
    let type = provider.registeredContentTypes.first ?? .data

    return await withCheckedContinuation { done in
      _ = provider.loadFileRepresentation(for: type) { url, _, _ in
        guard let url else { return done.resume(returning: .failure(Problem(message: "A file couldn't be read."))) }

        let name = url.lastPathComponent
        let size = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0

        guard size <= limit else {
          return done.resume(
            returning: .failure(Problem(message: "\(name) is over \(UploadedFile.formatSize(Double(limit))).")))
        }

        let copy = folder.appending(path: UUID().uuidString)

        do {
          try FileManager.default.createDirectory(at: copy, withIntermediateDirectories: true)
          try FileManager.default.copyItem(at: url, to: copy.appending(path: name))
          done.resume(returning: .success(SharedFile(name: name, url: copy.appending(path: name), size: size)))
        } catch {
          done.resume(returning: .failure(Problem(message: "\(name) couldn't be read.")))
        }
      }
    }
  }
}
