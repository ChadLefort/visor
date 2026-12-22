import AppKit
import ImageIO
import SwiftUI
import UniformTypeIdentifiers
import VisorKit

struct PictureGalleryItem: Identifiable, Hashable {
  let id: String
  let picture: Picture
  let messageID: String?

  init(id: String, picture: Picture, messageID: String? = nil) {
    self.id = id
    self.picture = picture
    self.messageID = messageID
  }

  init(_ entry: ConversationPicture) {
    id = entry.id
    messageID = entry.messageID
    switch entry.content {
    case .attached(let image): picture = .attached(image)
    case .served(let source): picture = .served(source)
    }
  }
}

struct PictureThumbnailSnapshot {
  let rect: CGRect
  let cornerRadius: CGFloat
  weak var window: NSWindow?
}

@MainActor
final class PictureThumbnails {
  static let shared = PictureThumbnails()

  private struct Entry {
    weak var view: NSView?
    let messageID: String?
    let pictureID: String
    let cornerRadius: CGFloat
  }

  private var entries: [Entry] = []

  private init() {}

  func register(_ view: NSView, messageID: String?, pictureID: String, cornerRadius: CGFloat) {
    entries.removeAll { $0.view == nil || $0.view === view }
    entries.append(Entry(view: view, messageID: messageID, pictureID: pictureID, cornerRadius: cornerRadius))
  }

  func unregister(_ view: NSView) {
    entries.removeAll { $0.view == nil || $0.view === view }
  }

  func snapshot(of view: NSView, cornerRadius: CGFloat) -> PictureThumbnailSnapshot? {
    guard let window = view.window, !view.isHiddenOrHasHiddenAncestor, let content = window.contentView else {
      return nil
    }

    let inWindow = view.convert(view.bounds, to: nil)
    let height = content.bounds.height
    let rect = CGRect(x: inWindow.minX, y: height - inWindow.maxY, width: inWindow.width, height: inWindow.height)
    let visible = CGRect(origin: .zero, size: content.bounds.size)

    guard !rect.isEmpty, rect.intersects(visible) else { return nil }

    return PictureThumbnailSnapshot(rect: rect, cornerRadius: cornerRadius, window: window)
  }

  func snapshot(for item: PictureGalleryItem, in window: NSWindow?) -> PictureThumbnailSnapshot? {
    entries.removeAll { $0.view == nil }

    let candidates = entries.filter { entry in
      guard let view = entry.view, window == nil || view.window === window else { return false }

      return entry.pictureID == item.picture.id
    }

    let chosen =
      candidates.first { $0.messageID == item.messageID }
      ?? candidates.first { item.messageID == nil || $0.messageID == nil }

    guard let chosen, let view = chosen.view else { return nil }

    return snapshot(of: view, cornerRadius: chosen.cornerRadius)
  }
}

final class PictureAnchorBox {
  weak var view: NSView?
}

extension View {
  func pictureThumbnailAnchor(
    messageID: String?, picture: Picture, cornerRadius: CGFloat, box: PictureAnchorBox
  ) -> some View {
    background {
      PictureAnchor(messageID: messageID, pictureID: picture.id, cornerRadius: cornerRadius, box: box)
    }
  }
}

private struct PictureAnchor: NSViewRepresentable {
  let messageID: String?
  let pictureID: String
  let cornerRadius: CGFloat
  let box: PictureAnchorBox

  func makeNSView(context: Context) -> PictureAnchorView { PictureAnchorView() }

  func updateNSView(_ view: PictureAnchorView, context: Context) {
    view.configure(messageID: messageID, pictureID: pictureID, cornerRadius: cornerRadius)
    box.view = view
  }
}

private final class PictureAnchorView: NSView {
  private var messageID: String?
  private var pictureID = ""
  private var cornerRadius: CGFloat = 14

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  func configure(messageID: String?, pictureID: String, cornerRadius: CGFloat) {
    self.messageID = messageID
    self.pictureID = pictureID
    self.cornerRadius = cornerRadius

    if window != nil {
      PictureThumbnails.shared.register(self, messageID: messageID, pictureID: pictureID, cornerRadius: cornerRadius)
    }
  }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    if window != nil {
      PictureThumbnails.shared.register(self, messageID: messageID, pictureID: pictureID, cornerRadius: cornerRadius)
    } else {
      PictureThumbnails.shared.unregister(self)
    }
  }

  override func viewWillMove(toWindow newWindow: NSWindow?) {
    super.viewWillMove(toWindow: newWindow)

    if newWindow == nil { PictureThumbnails.shared.unregister(self) }
  }
}

@MainActor
final class PictureFileExport {
  static let shared = PictureFileExport()
  private var cache: [String: URL] = [:]

  private init() {}

  func fileURL(for picture: Picture, image: NSImage) async -> URL? {
    if let cached = cache[picture.id], FileManager.default.fileExists(atPath: cached.path()) { return cached }

    let cgImage = image.cgImage(forProposedRect: nil, context: nil, hints: nil)
    let rawBytes: Data? =
      if case .attached(let attachment) = picture, attachment.url == nil {
        attachment.bytes
      } else {
        nil
      }
    let ext = Self.fileExtension(for: picture)
    let digest = abs(picture.id.hashValue)
    let url = await Self.writeTempImage(cgImage: cgImage, rawBytes: rawBytes, name: "picture-\(digest)", ext: ext)

    if let url { cache[picture.id] = url }

    return url
  }

  private static func fileExtension(for picture: Picture) -> String {
    if case .attached(let attachment) = picture {
      switch attachment.mimeType.lowercased() {
      case "image/jpeg", "image/jpg": return "jpg"
      case "image/webp": return "webp"
      case "image/gif": return "gif"
      default: return "png"
      }
    }

    if let source = picture.source, let ext = URL(string: source)?.pathExtension.lowercased(),
      ["png", "jpg", "jpeg", "webp", "gif", "heic"].contains(ext)
    {
      return ext
    }

    return "png"
  }

  @concurrent private static func writeTempImage(
    cgImage: CGImage?, rawBytes: Data?, name: String, ext: String
  ) async -> URL? {
    let directory = FileManager.default.temporaryDirectory.appending(
      path: "visor-pictures", directoryHint: .isDirectory)

    try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)

    if let rawBytes, !rawBytes.isEmpty {
      let url = directory.appending(path: "\(name).\(ext)")

      if (try? rawBytes.write(to: url, options: .atomic)) != nil { return url }
    }

    guard let cgImage else { return nil }

    let url = directory.appending(path: "\(name).png")

    guard let destination = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil)
    else { return nil }

    CGImageDestinationAddImage(destination, cgImage, nil)

    return CGImageDestinationFinalize(destination) ? url : nil
  }
}
