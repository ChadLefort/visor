import ImageIO
import SwiftUI
import VisorKit

enum MediaClient: Equatable {
  case home
  case resolved(VisorClient?)

  static func == (lhs: Self, rhs: Self) -> Bool {
    switch (lhs, rhs) {
    case (.home, .home): true
    case (.resolved(let a), .resolved(let b)): a?.server == b?.server
    default: false
    }
  }

  func client(or fallback: VisorClient?) -> VisorClient? {
    switch self {
    case .home: fallback
    case .resolved(let client): client
    }
  }
}

extension EnvironmentValues {
  @Entry var mediaClient: MediaClient = .home
  @Entry var pictureMessageID: String?
}

extension TimelineItem {
  var pictureMessageID: String? {
    switch self {
    case .message(let message): message.id
    case .tool(let call): call.result?.id ?? call.message.id
    case .batch: nil
    }
  }
}

enum Picture: Hashable, Identifiable {
  case attached(ImageAttachment)
  case served(String)

  var id: String {
    if let source { return source }

    guard case .attached(let image) = self, let data = image.data else { return "" }

    return "attached:\(data.utf8.count):\(data.suffix(48))"
  }

  var source: String? {
    switch self {
    case .attached(let image): image.url
    case .served(let source): source
    }
  }

  var pixelSize: CGSize? {
    guard case .attached(let image) = self else { return nil }

    return image.pixelSize
  }
}

nonisolated struct PictureBox: Sendable {
  let size: CGSize
  let fill: Bool
}

@MainActor
final class MediaStore {
  static let shared = MediaStore()
  private let pictures: NSCache<NSString, PlatformImage> = {
    let cache = NSCache<NSString, PlatformImage>()

    #if os(macOS)
      cache.countLimit = 128
      cache.totalCostLimit = 128 * 1024 * 1024
    #else
      cache.countLimit = 32
      cache.totalCostLimit = 24 * 1024 * 1024
    #endif

    return cache
  }()
  private let previews: NSCache<NSString, PlatformImage> = {
    let cache = NSCache<NSString, PlatformImage>()

    #if os(macOS)
      cache.countLimit = 64
      cache.totalCostLimit = 32 * 1024 * 1024
    #else
      cache.countLimit = 24
      cache.totalCostLimit = 8 * 1024 * 1024
    #endif

    return cache
  }()
  private var sizes: [String: CGSize] = [:]

  private init() {
    LowMemory.clears { [weak self] in
      self?.pictures.removeAllObjects()
      self?.previews.removeAllObjects()
    }
  }

  private func name(_ picture: Picture, _ client: VisorClient?) -> String {
    picture.source.map { "\(client?.server.origin.absoluteString ?? "")|\($0)" } ?? picture.id
  }

  private func key(_ picture: Picture, _ client: VisorClient?, box: PictureBox?) -> NSString {
    let drawn = box.map { "\(Int($0.size.width))x\(Int($0.size.height))\($0.fill ? " fill" : "")" } ?? "whole"

    return "\(name(picture, client))|\(drawn)" as NSString
  }

  private static func serverSlug(_ server: Server) -> String {
    let raw = server.origin.host() ?? server.origin.absoluteString
    let safe = raw.unicodeScalars.map { CharacterSet.alphanumerics.contains($0) ? Character($0) : "-" }

    return String(safe)
  }

  func cached(_ picture: Picture, _ client: VisorClient?, box: PictureBox?) -> PlatformImage? {
    pictures.object(forKey: key(picture, client, box: box))
  }

  func size(_ picture: Picture, _ client: VisorClient?) -> CGSize? {
    sizes[name(picture, client)]
  }

  func preview(_ picture: Picture, _ client: VisorClient?) -> PlatformImage? {
    previews.object(forKey: name(picture, client) as NSString)
  }

  func load(_ picture: Picture, _ client: VisorClient?, box: PictureBox?) async throws -> PlatformImage {
    if let image = cached(picture, client, box: box) { return image }

    let image: PlatformImage

    if case .attached(let attachment) = picture, attachment.url == nil {
      try Task.checkCancellation()
      image = try await Self.decoded(box: box) { attachment.bytes }
    } else {
      guard let client, let source = picture.source else { throw CocoaError(.fileReadCorruptFile) }

      let data = try await client.download(source)

      try Task.checkCancellation()
      image = try await Self.decoded(box: box) { data }
    }

    let cost = image.byteCost

    pictures.setObject(image, forKey: key(picture, client, box: box), cost: cost)
    sizes[name(picture, client)] = image.size

    if box != nil { previews.setObject(image, forKey: name(picture, client) as NSString, cost: cost) }

    return image
  }

  // oxlint-disable-next-line visor/comments
  // UIImage(data:) decodes in the frame that first draws it, on the main thread, which stalls a scrolling transcript
  // for a full screenshot, so a picture is decoded here first.
  @concurrent private static func decoded(
    box: PictureBox?, _ bytes: @Sendable () -> Data?
  ) async throws -> PlatformImage {
    guard let data = bytes(), let source = CGImageSourceCreateWithData(data as CFData, nil) else {
      throw CocoaError(.fileReadCorruptFile)
    }

    if let box, let side = side(source, drawn: box), let shrunk = ImageAttachment.thumbnail(source, side: side) {
      return TranscriptPlatform.image(shrunk)
    }

    guard let image = TranscriptPlatform.decoded(data, source) else { throw CocoaError(.fileReadCorruptFile) }

    return image
  }

  nonisolated private static func side(_ source: CGImageSource, drawn box: PictureBox) -> Int? {
    guard let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      var width = properties[kCGImagePropertyPixelWidth] as? CGFloat,
      var height = properties[kCGImagePropertyPixelHeight] as? CGFloat, width > 0, height > 0
    else { return nil }

    // oxlint-disable-next-line visor/comments
    // EXIF orientations 5 to 8 turn the picture a quarter, so it shows its stored height across.
    if let orientation = properties[kCGImagePropertyOrientation] as? Int, (5...8).contains(orientation) {
      swap(&width, &height)
    }

    let across = box.size.width / width
    let down = box.size.height / height
    let scale = box.fill ? max(across, down) : min(across, down)

    return scale < 1 ? Int((max(width, height) * scale).rounded(.up)) : nil
  }

  func file(_ file: UploadedFile.Listed, _ client: VisorClient) async throws -> URL {
    let directory = FileManager.default.temporaryDirectory.appending(
      path: "uploads/\(Self.serverSlug(client.server))/\(file.id)", directoryHint: .isDirectory)
    let url = directory.appending(path: file.name)

    if FileManager.default.fileExists(atPath: url.path(percentEncoded: false)) { return url }

    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    try await client.download(file.source).write(to: url)

    return url
  }
}

struct PictureView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.mediaClient) private var mediaClient
  let picture: Picture
  let box: CGSize
  var fill = false
  var radius: CGFloat = 14
  @Environment(\.displayScale) private var scale
  @State private var loaded: (key: String, image: PlatformImage)?
  @State private var failedKey: String?

  private var client: VisorClient? { mediaClient.client(or: app.client) }
  private var drawn: PictureBox {
    PictureBox(size: CGSize(width: box.width * scale, height: box.height * scale), fill: fill)
  }

  var body: some View {
    let taskKey = "\(client?.server.origin.absoluteString ?? ""):\(picture.id)"
    let shown = (loaded?.key == taskKey ? loaded?.image : nil) ?? MediaStore.shared.cached(picture, client, box: drawn)
    let size = fill ? box : picture.pixelSize ?? MediaStore.shared.size(picture, client)

    PictureFrame(aspect: size.map { $0.width / $0.height } ?? 4 / 3, largest: box) {
      Color.clear.overlay {
        if let shown {
          Image(platform: shown).resizable().scaledToFill()
        } else if failedKey == taskKey {
          Label("Picture unavailable", systemImage: "photo.badge.exclamationmark")
            .font(ChatFont.footnote)
            .foregroundStyle(Palette.muted)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Palette.panelLight)
        } else {
          Palette.panelLight.ghost(label: "Loading the picture")
        }
      }
      .clipShape(.rect(cornerRadius: fill ? 0 : radius))
    }
    .task(id: taskKey) {
      if let cached = MediaStore.shared.cached(picture, client, box: drawn) {
        loaded = (taskKey, cached)
        failedKey = nil

        return
      }

      do {
        let fetched = try await MediaStore.shared.load(picture, client, box: drawn)

        if !Task.isCancelled {
          loaded = (taskKey, fetched)
          failedKey = nil
        }
      } catch is CancellationError {
        return
      } catch {
        if !Task.isCancelled { failedKey = taskKey }
      }
    }
  }
}

private struct PictureFrame: Layout {
  let aspect: CGFloat
  let largest: CGSize

  private var shape: CGFloat { aspect.isFinite && aspect > 0 ? aspect : 4 / 3 }

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let width = max(0, min(proposal.width ?? largest.width, largest.width, largest.height * shape))

    return CGSize(width: width, height: width / shape)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    for subview in subviews { subview.place(at: bounds.origin, proposal: ProposedViewSize(bounds.size)) }
  }
}

extension Resource where Value == PlatformImage {
  func load(_ picture: Picture, _ client: VisorClient?, box: PictureBox?) async {
    if let cached = MediaStore.shared.cached(picture, client, box: box) { return set(cached) }

    if picture.source == nil, let image = try? await MediaStore.shared.load(picture, client, box: box) {
      return set(image)
    }

    await load(client) { try await MediaStore.shared.load(picture, $0, box: box) }
  }
}

struct Pictures: View {
  #if os(macOS)
    private static let single = CGSize(width: 720, height: 600)
    private static let tile = CGSize(width: 200, height: 200)
  #else
    private static let single = CGSize(width: 360, height: 480)
    private static let tile = CGSize(width: 140, height: 140)
  #endif
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var conversation: ConversationModel?
  @Environment(\.mediaClient) private var mediaClient
  @Environment(\.pictureMessageID) private var messageID
  let pictures: [Picture]
  #if canImport(UIKit)
    @State private var opened: Opened?

    struct Opened: Identifiable {
      let index: Int
      var id: Int { index }
    }
  #endif

  var body: some View {
    #if canImport(UIKit)
      content
        .coversScreen(item: $opened) {
          PictureViewer(pictures: pictures, selection: $0.index).environment(\.mediaClient, mediaClient)
        }
    #else
      content
    #endif
  }

  @ViewBuilder
  private var content: some View {
    if pictures.count == 1, let picture = pictures.first {
      thumbnailButton(picture: picture, index: 0, box: Self.single, fill: false, radius: 14, label: "Open the picture")
    } else if !pictures.isEmpty {
      ScrollView(.horizontal, showsIndicators: false) {
        HStack(spacing: 8) {
          ForEach(Array(pictures.enumerated()), id: \.offset) { index, picture in
            thumbnailButton(
              picture: picture, index: index, box: Self.tile, fill: true, radius: 12,
              label: "Open picture \(index + 1)")
          }
        }
      }
      .horizontalTranscriptFade()
    }
  }

  @ViewBuilder
  private func thumbnailButton(
    picture: Picture, index: Int, box: CGSize, fill: Bool, radius: CGFloat, label: String
  ) -> some View {
    #if canImport(UIKit)
      Button {
        opened = Opened(index: index)
      } label: {
        thumbnailImage(picture: picture, box: box, fill: fill, radius: radius)
      }
      .buttonStyle(.plain)
      .accessibilityLabel(label)
    #else
      PictureThumbButton(
        picture: picture, pictures: pictures, index: index, box: box, fill: fill, radius: radius, label: label,
        conversation: conversation, messageID: messageID, client: mediaClient.client(or: app.client))
    #endif
  }

  #if canImport(UIKit)
    @ViewBuilder
    private func thumbnailImage(picture: Picture, box: CGSize, fill: Bool, radius: CGFloat) -> some View {
      if fill {
        PictureView(picture: picture, box: box, fill: true)
          .frame(width: box.width, height: box.height)
          .clipShape(.rect(cornerRadius: radius))
      } else {
        PictureView(picture: picture, box: box, radius: radius)
      }
    }
  #endif
}

#if !canImport(UIKit)
  private struct PictureThumbButton: View {
    let picture: Picture
    let pictures: [Picture]
    let index: Int
    let box: CGSize
    let fill: Bool
    let radius: CGFloat
    let label: String
    let conversation: ConversationModel?
    let messageID: String?
    let client: VisorClient?
    @State private var anchor = PictureAnchorBox()

    var body: some View {
      Button {
        PictureLightbox.shared.open(
          pictures: pictures, selection: index, conversation: conversation, messageID: messageID, client: client,
          sourceView: anchor.view, cornerRadius: radius)
      } label: {
        Group {
          if fill {
            PictureView(picture: picture, box: box, fill: true)
              .frame(width: box.width, height: box.height)
              .clipShape(.rect(cornerRadius: radius))
          } else {
            PictureView(picture: picture, box: box, radius: radius)
          }
        }
        .pictureThumbnailAnchor(messageID: messageID, picture: picture, cornerRadius: radius, box: anchor)
      }
      .buttonStyle(.plain)
      .pointerStyle(.zoomIn)
      .accessibilityLabel(label)
    }
  }
#endif

#if canImport(UIKit)
  struct ZoomablePicture: View {
    @Environment(AppModel.self) private var app
    @Environment(\.mediaClient) private var mediaClient
    let picture: Picture
    let loaded: (PlatformImage) -> Void
    @State private var image = Resource<PlatformImage>()

    private var client: VisorClient? { mediaClient.client(or: app.client) }

    var body: some View {
      Group {
        if let image = image.value {
          ZoomingImage(image: image)
        } else if let preview = MediaStore.shared.preview(picture, client) {
          Image(platform: preview).resizable().aspectRatio(contentMode: .fit)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else if image.problem != nil {
          Label("Picture unavailable", systemImage: "photo.badge.exclamationmark").foregroundStyle(Palette.muted)
        } else {
          MascotLoading()
        }
      }
      .task(id: "\(client?.server.origin.absoluteString ?? ""):\(picture.id)") {
        await image.load(picture, client, box: nil)

        if let loaded = image.value { self.loaded(loaded) }
      }
    }
  }
#endif

struct AttachedFiles: View {
  @Environment(AppModel.self) private var app
  @Environment(\.mediaClient) private var mediaClient
  let files: [UploadedFile.Listed]
  @State private var opened: OpenedFile?
  @State private var opening: String?

  private var client: VisorClient? { mediaClient.client(or: app.client) }

  var body: some View {
    let photos = files.filter { $0.kind == .image }

    VStack(alignment: .leading, spacing: 8) {
      if !photos.isEmpty { Pictures(pictures: photos.map { .served($0.source) }) }

      ForEach(files.filter { $0.kind != .image }) { file in
        Button {
          open(file)
        } label: {
          HStack(spacing: 10) {
            Group {
              if opening == file.id {
                LoadingRing(size: .small)
              } else {
                Image(systemName: Self.symbol(file.kind))
              }
            }
            .foregroundStyle(Palette.accent)
            .frame(width: 20)

            Text(file.name).foregroundStyle(Palette.text).lineLimit(1)
            Text(file.size).foregroundStyle(Palette.dim)
          }
          .font(ChatFont.subheadline)
          .padding(.horizontal, 12)
          .padding(.vertical, 9)
          .background(Palette.panelDark, in: .capsule)
          .overlay(Capsule().stroke(Palette.borderSubtle))
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Open \(file.name)")
        #if os(macOS)
          .onKeyPress(.space) {
            quickLook(file)
            return .handled
          }
          .contextMenu {
            Button("Quick Look", systemImage: "eye") { quickLook(file) }
            Button("Open", systemImage: "doc") { open(file) }
          }
        #endif
      }
    }
    .coversScreen(item: $opened) {
      FileViewer(opened: $0).environment(\.mediaClient, mediaClient)
    }
  }

  private static func symbol(_ kind: MediaKind) -> String {
    switch kind {
    case .video: "play.rectangle"
    case .audio: "waveform"
    case .image: "photo"
    case .document: "doc"
    }
  }

  private func open(_ file: UploadedFile.Listed) {
    guard let client else { return }

    opening = file.id

    Task {
      defer { opening = nil }

      do {
        opened = OpenedFile(file: file, url: try await MediaStore.shared.file(file, client))
      } catch {
        app.failure = "\(file.name) didn't open. \(error.localizedDescription)"
      }
    }
  }

  #if os(macOS)
    private func quickLook(_ file: UploadedFile.Listed) {
      guard let client else { return }

      QuickLookPreview.shared.toggleAttachment(file, client: client, app: app)
    }
  #endif
}
