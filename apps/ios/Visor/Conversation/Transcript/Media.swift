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
  private let pictures: NSCache<NSString, UIImage> = {
    let cache = NSCache<NSString, UIImage>()

    cache.countLimit = 32
    cache.totalCostLimit = 24 * 1024 * 1024

    return cache
  }()
  private let previews: NSCache<NSString, UIImage> = {
    let cache = NSCache<NSString, UIImage>()

    cache.countLimit = 24
    cache.totalCostLimit = 8 * 1024 * 1024

    return cache
  }()
  private var sizes: [String: CGSize] = [:]

  private init() {
    NotificationCenter.default.addObserver(
      forName: UIApplication.didReceiveMemoryWarningNotification, object: nil, queue: .main
    ) { [weak self] _ in
      MainActor.assumeIsolated {
        self?.pictures.removeAllObjects()
        self?.previews.removeAllObjects()
      }
    }
  }

  private static func byteCost(_ image: UIImage) -> Int {
    if let cg = image.cgImage { return max(1, cg.bytesPerRow * cg.height) }

    let scale = image.scale

    return max(1, Int(image.size.width * scale * image.size.height * scale * 4))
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

  func cached(_ picture: Picture, _ client: VisorClient?, box: PictureBox?) -> UIImage? {
    pictures.object(forKey: key(picture, client, box: box))
  }

  func size(_ picture: Picture, _ client: VisorClient?) -> CGSize? {
    sizes[name(picture, client)]
  }

  func preview(_ picture: Picture, _ client: VisorClient?) -> UIImage? {
    previews.object(forKey: name(picture, client) as NSString)
  }

  func load(_ picture: Picture, _ client: VisorClient?, box: PictureBox?) async throws -> UIImage {
    if let image = cached(picture, client, box: box) { return image }

    let image: UIImage

    if case .attached(let attachment) = picture, attachment.url == nil {
      image = try await Self.decoded(box: box) { attachment.bytes }
    } else {
      guard let client, let source = picture.source else { throw CocoaError(.fileReadCorruptFile) }

      let data = try await client.download(source)

      image = try await Self.decoded(box: box) { data }
    }

    let cost = Self.byteCost(image)

    pictures.setObject(image, forKey: key(picture, client, box: box), cost: cost)
    sizes[name(picture, client)] = image.size

    if box != nil { previews.setObject(image, forKey: name(picture, client) as NSString, cost: cost) }

    return image
  }

  // oxlint-disable-next-line visor/comments
  // UIImage(data:) decodes in the frame that first draws it, on the main thread, which stalls a scrolling transcript
  // for a full screenshot, so a picture is decoded here first.
  @concurrent private static func decoded(box: PictureBox?, _ bytes: @Sendable () -> Data?) async throws -> UIImage {
    guard let data = bytes(), let source = CGImageSourceCreateWithData(data as CFData, nil) else {
      throw CocoaError(.fileReadCorruptFile)
    }

    if let box, let side = side(source, drawn: box), let shrunk = ImageAttachment.thumbnail(source, side: side) {
      return UIImage(cgImage: shrunk)
    }

    guard let image = UIImage(data: data) else { throw CocoaError(.fileReadCorruptFile) }

    return image.preparingForDisplay() ?? image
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

    if FileManager.default.fileExists(atPath: url.path()) { return url }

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
  @State private var image = Resource<UIImage>()

  private var client: VisorClient? { mediaClient.client(or: app.client) }
  private var drawn: PictureBox {
    PictureBox(size: CGSize(width: box.width * scale, height: box.height * scale), fill: fill)
  }

  var body: some View {
    let shown = image.value ?? MediaStore.shared.cached(picture, client, box: drawn)
    let size = fill ? box : picture.pixelSize ?? MediaStore.shared.size(picture, client)

    PictureFrame(aspect: size.map { $0.width / $0.height } ?? 4 / 3, largest: box) {
      Color.clear.overlay {
        if let shown {
          Image(uiImage: shown).resizable().scaledToFill()
        } else if image.problem != nil {
          Label("Picture unavailable", systemImage: "photo.badge.exclamationmark")
            .font(.footnote)
            .foregroundStyle(Palette.muted)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Palette.panelLight)
        } else {
          Palette.panelLight.ghost(label: "Loading the picture")
        }
      }
      .clipShape(.rect(cornerRadius: fill ? 0 : radius))
    }
    .task(id: "\(client?.server.origin.absoluteString ?? ""):\(picture.id)") {
      await image.load(picture, client, box: drawn)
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

extension Resource where Value == UIImage {
  func load(_ picture: Picture, _ client: VisorClient?, box: PictureBox?) async {
    if let cached = MediaStore.shared.cached(picture, client, box: box) { return set(cached) }

    if picture.source == nil, let image = try? await MediaStore.shared.load(picture, client, box: box) {
      return set(image)
    }

    await load(client) { try await MediaStore.shared.load(picture, $0, box: box) }
  }
}

struct Pictures: View {
  private static let single = CGSize(width: 360, height: 480)
  private static let tile = CGSize(width: 140, height: 140)
  @Environment(\.mediaClient) private var mediaClient
  let pictures: [Picture]
  @State private var opened: Opened?

  struct Opened: Identifiable {
    let index: Int
    var id: Int { index }
  }

  var body: some View {
    Group {
      if pictures.count == 1, let picture = pictures.first {
        Button {
          opened = Opened(index: 0)
        } label: {
          PictureView(picture: picture, box: Self.single)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Open the picture")
      } else if !pictures.isEmpty {
        ScrollView(.horizontal, showsIndicators: false) {
          HStack(spacing: 8) {
            ForEach(Array(pictures.enumerated()), id: \.offset) { index, picture in
              Button {
                opened = Opened(index: index)
              } label: {
                PictureView(picture: picture, box: Self.tile, fill: true)
                  .frame(width: Self.tile.width, height: Self.tile.height)
                  .clipShape(.rect(cornerRadius: 12))
              }
              .buttonStyle(.plain)
              .accessibilityLabel("Open picture \(index + 1)")
            }
          }
        }
      }
    }
    .fullScreenCover(item: $opened) {
      PictureViewer(pictures: pictures, selection: $0.index).environment(\.mediaClient, mediaClient)
    }
  }
}

struct PictureViewer: View {
  @Environment(\.dismiss) private var dismiss
  let pictures: [Picture]
  @State var selection: Int
  @State private var loaded: [Int: UIImage] = [:]

  var body: some View {
    NavigationStack {
      TabView(selection: $selection) {
        ForEach(Array(pictures.enumerated()), id: \.offset) { index, picture in
          ZoomablePicture(picture: picture) { loaded[index] = $0 }.tag(index)
        }
      }
      .tabViewStyle(.page(indexDisplayMode: pictures.count > 1 ? .always : .never))
      .screenBackground()
      .toolbarBackground(Palette.bg, for: .navigationBar)
      .ignoresSafeArea(edges: .bottom)
      .navigationTitle(pictures.count > 1 ? "\(selection + 1) of \(pictures.count)" : "")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) {
          Button("Close", systemImage: "xmark") { dismiss() }
        }

        if let image = loaded[selection] {
          ToolbarItem(placement: .topBarTrailing) {
            Button("Copy", systemImage: "doc.on.doc") { UIPasteboard.general.image = image }
          }
          ToolbarItem(placement: .topBarTrailing) {
            ShareLink(item: Image(uiImage: image), preview: SharePreview("Picture", image: Image(uiImage: image)))
          }
        }
      }
    }
  }
}

private struct ZoomablePicture: View {
  @Environment(AppModel.self) private var app
  @Environment(\.mediaClient) private var mediaClient
  let picture: Picture
  let loaded: (UIImage) -> Void
  @State private var image = Resource<UIImage>()

  private var client: VisorClient? { mediaClient.client(or: app.client) }

  var body: some View {
    Group {
      if let image = image.value {
        ZoomingImage(image: image)
      } else if let preview = MediaStore.shared.preview(picture, client) {
        Image(uiImage: preview).resizable().aspectRatio(contentMode: .fit)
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

private struct ZoomingImage: UIViewRepresentable {
  let image: UIImage

  func makeUIView(context: Context) -> UIScrollView {
    let scroll = UIScrollView()
    let view = UIImageView(image: image)

    view.contentMode = .scaleAspectFit
    view.translatesAutoresizingMaskIntoConstraints = false
    scroll.addSubview(view)
    NSLayoutConstraint.activate([
      view.widthAnchor.constraint(equalTo: scroll.frameLayoutGuide.widthAnchor),
      view.heightAnchor.constraint(equalTo: scroll.frameLayoutGuide.heightAnchor),
      view.leadingAnchor.constraint(equalTo: scroll.contentLayoutGuide.leadingAnchor),
      view.trailingAnchor.constraint(equalTo: scroll.contentLayoutGuide.trailingAnchor),
      view.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor),
      view.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor),
    ])
    scroll.delegate = context.coordinator
    scroll.minimumZoomScale = 1
    scroll.maximumZoomScale = 5
    scroll.showsHorizontalScrollIndicator = false
    scroll.showsVerticalScrollIndicator = false

    let twice = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.zoom(_:)))

    twice.numberOfTapsRequired = 2
    scroll.addGestureRecognizer(twice)
    context.coordinator.view = view

    return scroll
  }

  func updateUIView(_ scroll: UIScrollView, context: Context) {}

  func makeCoordinator() -> Coordinator { Coordinator() }

  final class Coordinator: NSObject, UIScrollViewDelegate {
    weak var view: UIView?

    func viewForZooming(in scrollView: UIScrollView) -> UIView? { view }

    @objc func zoom(_ tap: UITapGestureRecognizer) {
      guard let scroll = tap.view as? UIScrollView else { return }

      if scroll.zoomScale > 1 {
        scroll.setZoomScale(1, animated: true)
      } else {
        let point = tap.location(in: view)
        let size = CGSize(width: scroll.bounds.width / 3, height: scroll.bounds.height / 3)

        scroll.zoom(
          to: CGRect(x: point.x - size.width / 2, y: point.y - size.height / 2, width: size.width, height: size.height),
          animated: true)
      }
    }
  }
}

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
                ProgressView().controlSize(.small)
              } else {
                Image(systemName: Self.symbol(file.kind))
              }
            }
            .foregroundStyle(Palette.accent)
            .frame(width: 20)

            Text(file.name).foregroundStyle(Palette.text).lineLimit(1)
            Text(file.size).foregroundStyle(Palette.dim)
          }
          .font(.subheadline)
          .padding(.horizontal, 12)
          .padding(.vertical, 9)
          .background(Palette.panelDark, in: .capsule)
          .overlay(Capsule().stroke(Palette.borderSubtle))
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Open \(file.name)")
      }
    }
    .fullScreenCover(item: $opened) {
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
}
